package io.yourname.androidproject.plugins.internal.contacts

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.yourname.androidproject.plugins.CatalystPlugin
import io.yourname.androidproject.plugins.PluginBridgeContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import kotlin.concurrent.thread

class ContactsPlugin : CatalystPlugin {
    companion object {
        private const val TAG = "ContactsPlugin"

        /** Keeps each bridge message to some tens of kilobytes. */
        private const val PAGE_SIZE = 100

        // ContactsPickerSessionContract, added in API 37. Spelled out because the app compiles against 36.
        private const val API_CONTACT_PICKER = 37
        private const val ACTION_PICK_CONTACTS = "android.provider.action.PICK_CONTACTS"
        private const val EXTRA_REQUESTED_DATA_FIELDS = "android.provider.extra.PICK_CONTACTS_REQUESTED_DATA_FIELDS"
        private const val EXTRA_SELECTION_LIMIT = "android.provider.extra.PICK_CONTACTS_SELECTION_LIMIT"

        /** The highest value the system picker accepts. */
        private const val SELECTION_LIMIT = 100
    }

    override fun handle(command: String, data: JSONObject?, bridge: PluginBridgeContext) {
        // PluginBridge calls this on the WebView's JavaScript thread.
        when (command) {
            "pick" -> bridge.activity.runOnUiThread { pick(bridge) }
            "readAll" -> bridge.activity.runOnUiThread { readAll(bridge) }
            else -> sendError(bridge, "UNSUPPORTED_COMMAND", "Unsupported command: $command")
        }
    }

    private fun pick(bridge: PluginBridgeContext) {
        val hasSystemPicker = Build.VERSION.SDK_INT >= API_CONTACT_PICKER
        val intent = if (hasSystemPicker) {
            Intent(ACTION_PICK_CONTACTS).apply {
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                putExtra(EXTRA_SELECTION_LIMIT, SELECTION_LIMIT)
                putStringArrayListExtra(EXTRA_REQUESTED_DATA_FIELDS, arrayListOf(*ContactMapper.MIME_TYPES))
            }
        } else {
            // One contact only: the older picker has no multiple selection.
            Intent(Intent.ACTION_PICK).setType(ContactsContract.Contacts.CONTENT_TYPE)
        }

        try {
            launchForResult(bridge, ActivityResultContracts.StartActivityForResult(), intent) { result ->
                val uri = result.data?.data
                if (result.resultCode != Activity.RESULT_OK || uri == null) {
                    bridge.callback("onCancel", null)
                } else {
                    // Both results come with a temporary grant for just the picked contacts. The older one is
                    // the contact itself, whose data rows sit under its "entities" path.
                    val rows = if (hasSystemPicker) {
                        uri
                    } else {
                        Uri.withAppendedPath(uri, ContactsContract.Contacts.Entity.CONTENT_DIRECTORY)
                    }
                    sendContacts(bridge, rows, permission = null)
                }
            }
        } catch (error: ActivityNotFoundException) {
            sendError(bridge, "PICKER_UNAVAILABLE", "This device has no contact picker")
        }
    }

    private fun readAll(bridge: PluginBridgeContext) {
        val permission = Manifest.permission.READ_CONTACTS
        if (ContextCompat.checkSelfPermission(bridge.context, permission) == PackageManager.PERMISSION_GRANTED) {
            sendAllContacts(bridge)
            return
        }

        launchForResult(bridge, ActivityResultContracts.RequestPermission(), permission) { granted ->
            if (granted) {
                sendAllContacts(bridge)
            } else {
                // After a refusal Android offers a rationale only while it is still willing to ask again.
                val canAskAgain = ActivityCompat.shouldShowRequestPermissionRationale(bridge.activity, permission)
                sendError(
                    bridge,
                    "PERMISSION_DENIED",
                    "Contacts permission denied",
                    permission = if (canAskAgain) "denied" else "blocked"
                )
            }
        }
    }

    /** Registers for one result. registerForActivityResult() is only allowed before the activity starts. */
    private fun <I, O> launchForResult(
        bridge: PluginBridgeContext,
        contract: ActivityResultContract<I, O>,
        input: I,
        onResult: (O) -> Unit
    ) {
        val registry = (bridge.activity as ComponentActivity).activityResultRegistry
        var launcher: ActivityResultLauncher<I>? = null
        launcher = registry.register("contacts_${UUID.randomUUID()}", contract) { result ->
            launcher?.unregister()
            onResult(result)
        }
        try {
            launcher.launch(input)
        } catch (error: ActivityNotFoundException) {
            launcher.unregister()
            throw error
        }
    }

    private fun sendAllContacts(bridge: PluginBridgeContext) {
        val mimeTypes = ContactMapper.MIME_TYPES
        sendContacts(
            bridge,
            ContactsContract.Data.CONTENT_URI,
            permission = "granted",
            selection = "${ContactsContract.Data.MIMETYPE} IN (${mimeTypes.joinToString { "?" }})",
            selectionArgs = mimeTypes
        )
    }

    /** `onPage` for each page, then `onSuccess` with the total. */
    private fun sendContacts(
        bridge: PluginBridgeContext,
        uri: Uri,
        permission: String?,
        selection: String? = null,
        selectionArgs: Array<String>? = null
    ) {
        thread(name = "catalyst-contacts") {
            try {
                val cursor = bridge.context.contentResolver
                    .query(uri, ContactMapper.PROJECTION, selection, selectionArgs, null)
                    ?: throw IllegalStateException("The contacts provider returned nothing")
                val contacts = cursor.use(ContactMapper::contacts)
                contacts.chunked(PAGE_SIZE).forEach { page ->
                    bridge.callback("onPage", JSONObject().put("contacts", JSONArray(page)))
                }
                bridge.callback(
                    "onSuccess",
                    JSONObject().put("total", contacts.size).put("permission", permission ?: JSONObject.NULL)
                )
            } catch (error: Exception) {
                Log.e(TAG, "Failed to read contacts", error)
                sendError(bridge, "CONTACTS_READ_FAILED", error.message ?: "Failed to read contacts")
            }
        }
    }

    private fun sendError(
        bridge: PluginBridgeContext,
        code: String,
        message: String,
        permission: String? = null
    ) {
        bridge.callback(
            "onError",
            JSONObject().apply {
                put("code", code)
                put("message", message)
                put("permission", permission ?: JSONObject.NULL)
            }
        )
    }
}

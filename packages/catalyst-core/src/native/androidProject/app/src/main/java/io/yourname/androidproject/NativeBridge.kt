package io.yourname.androidproject

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.util.Log
import android.view.HapticFeedbackConstants
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.NotificationCompat
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
// LiteRT imports removed — AI logic lives in catalyst-ai (CatalystAIBridge plugin)
import io.yourname.androidproject.MainActivity
import io.yourname.androidproject.utils.*
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Properties
import java.util.ServiceLoader
import java.util.concurrent.atomic.AtomicBoolean

internal data class FilePickerOptions(
    val mimeType: String = "*/*",
    val multiple: Boolean = false,
    val minFiles: Int? = null,
    val maxFiles: Int? = null,
    val minFileSize: Long? = null,
    val maxFileSize: Long? = null
) {
    companion object {
        fun fromRaw(optionsRaw: String?): FilePickerOptions {
            if (optionsRaw.isNullOrBlank()) {
                return FilePickerOptions()
            }

            val trimmed = optionsRaw.trim()

            // Backward compatibility: plain MIME type strings
            if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
                return FilePickerOptions(mimeType = trimmed.ifBlank { "*/*" })
            }

            return try {
                val json = JSONObject(trimmed)

                val mimeType = json.optString("mimeType").ifBlank { "*/*" }
                val explicitMultiple = json.optBoolean("multiple", false)
                val minFiles = json.optIntNullable("minFiles")
                val maxFiles = json.optIntNullable("maxFiles")
                val minFileSize = json.optLongNullable("minFileSize")
                val maxFileSize = json.optLongNullable("maxFileSize")

                // Auto-enable multiple select when constraints demand more than one file
                val shouldAllowMultiple = explicitMultiple ||
                    (minFiles != null && minFiles > 1) ||
                    (maxFiles != null && maxFiles > 1)

                FilePickerOptions(
                    mimeType = mimeType,
                    multiple = shouldAllowMultiple,
                    minFiles = minFiles,
                    maxFiles = maxFiles,
                    minFileSize = minFileSize,
                    maxFileSize = maxFileSize
                )
            } catch (e: Exception) {
                Log.e("FilePickerOptions", "Failed to parse options JSON", e)
                FilePickerOptions(mimeType = trimmed.ifBlank { "*/*" })
            }
        }
    }

    fun toJson(): JSONObject {
        val json = JSONObject()
        json.put("mimeType", mimeType)
        json.put("multiple", multiple)
        minFiles?.let { json.put("minFiles", it) }
        maxFiles?.let { json.put("maxFiles", it) }
        minFileSize?.let { json.put("minFileSize", it) }
        maxFileSize?.let { json.put("maxFileSize", it) }
        return json
    }
}

private fun JSONObject.optIntNullable(key: String): Int? =
    if (has(key) && !isNull(key)) getInt(key) else null

private fun JSONObject.optLongNullable(key: String): Long? =
    if (has(key) && !isNull(key)) getLong(key) else null

internal data class GoogleSignInOptions(
    val clientId: String,
    val nonce: String? = null,
    val autoSelect: Boolean = false,
    val filterByAuthorizedAccounts: Boolean = false
) {
    companion object {
        fun fromRaw(raw: String?): GoogleSignInOptions {
            if (raw.isNullOrBlank()) {
                // Allow fallback to config-supplied clientId
                return GoogleSignInOptions(clientId = "")
            }

            return try {
                val json = JSONObject(raw)
                val resolvedClientId = json.optString("clientId")
                    .ifBlank { json.optString("webClientId") }

                GoogleSignInOptions(
                    clientId = resolvedClientId,
                    nonce = json.optString("nonce").takeIf { it.isNotBlank() },
                    autoSelect = json.optBoolean("autoSelect", false),
                    filterByAuthorizedAccounts = json.optBoolean("filterByAuthorizedAccounts", false)
                )
            } catch (e: Exception) {
                BridgeUtils.logDebug("NativeBridge", "Failed to parse options JSON: ${e.message}")
                GoogleSignInOptions(clientId = raw.trim())
            }
        }
    }
}

class NativeBridge(
    private val mainActivity: MainActivity,
    private val webView: WebView,
    private val properties: Properties
) : CoroutineScope {
    private var currentPhotoUri: Uri? = null
    private var shouldLaunchCameraAfterPermission = false
    private var allowedUrls: List<String> = emptyList()
    private var accessControlEnabled: Boolean = false
    private var trustedAppUrl: String? = null

    fun setTrustedAppUrl(url: String) {
        if (url.startsWith("http://") || url.startsWith("https://")) trustedAppUrl = url
    }

    internal fun isCurrentPageTrustedOrigin(): Boolean =
        WebPermissionPolicy.isTrustedOrigin(origin = webView.url, appUrl = trustedAppUrl, allowedUrlRules = allowedUrls)

    // Coroutine scope for async operations
    private val supervisorJob = SupervisorJob()
    override val coroutineContext = Dispatchers.Main + supervisorJob

    private lateinit var cameraLauncher: ActivityResultLauncher<Uri>
    private lateinit var permissionLauncher: ActivityResultLauncher<String>
    private lateinit var microphonePermissionLauncher: ActivityResultLauncher<String>
    private var speechRecognitionManager: SpeechRecognitionManager? = null
    private lateinit var filePickerLauncher: ActivityResultLauncher<Intent>
    private var currentFilePickerOptions: FilePickerOptions = FilePickerOptions()
    private val isGoogleSignInInProgress = AtomicBoolean(false)
    private val credentialManager: CredentialManager by lazy { CredentialManager.create(mainActivity) }
    private val isGoogleSignInEnabled: Boolean by lazy {
        properties.getProperty("googleSignIn.enabled", "false").toBoolean()
    }
    
    private var networkMonitor: NetworkMonitor? = null

    // AI plugin — loaded via reflection so NativeBridge.kt compiles with no compile-time dep on
    // :catalyst-ai. When the module is absent the try block returns null gracefully.
    private val aiBridge: Any? = try {
        @Suppress("UNCHECKED_CAST")
        run {
            val bridgeClass = Class.forName("io.catalyst.nativeai.AIBridge")
            val callbacksClass = Class.forName("io.catalyst.nativeai.AIBridgeCallbacks")
            @Suppress("UNCHECKED_CAST")
            val loader = ServiceLoader.load(bridgeClass as Class<Any>)
            val bridge = loader.iterator().takeIf { it.hasNext() }?.next() ?: return@run null

            val callbacksProxy = java.lang.reflect.Proxy.newProxyInstance(
                bridgeClass.classLoader,
                arrayOf(callbacksClass)
            ) { _, method, args ->
                val a = args ?: emptyArray()
                when (method.name) {
                    "onReady" -> {
                        val payload = org.json.JSONObject().apply {
                            put("url", a[0]); put("port", a[1]); put("sessionId", a[2])
                        }
                        BridgeUtils.notifyWebJson(webView, BridgeUtils.WebEvents.ON_AI_READY, payload)
                    }
                    "onProgress" -> {
                        val payload = org.json.JSONObject().apply {
                            put("phase", a[0]); put("percent", a[1])
                            put("bytesLoaded", a[2]); put("bytesTotal", a[3]); put("detail", a[4])
                        }
                        BridgeUtils.notifyWebJson(webView, BridgeUtils.WebEvents.ON_AI_PROGRESS, payload)
                    }
                    "onLog" -> {
                        val payload = org.json.JSONObject().apply { put("message", a[0]) }
                        BridgeUtils.notifyWebJson(webView, BridgeUtils.WebEvents.ON_AI_LOG, payload)
                    }
                    "onError" -> BridgeUtils.notifyWebError(webView, BridgeUtils.WebEvents.ON_AI_ERROR, a[0] as String)
                    "isFrameworkServerRunning" -> FrameworkServerUtils.isRunning()
                    "getFrameworkServerPort" -> FrameworkServerUtils.getServerPort()
                    "getFrameworkServerSessionId" -> FrameworkServerUtils.getSessionId()
                    "setNativeAiSupplier" -> {
                        @Suppress("UNCHECKED_CAST")
                        FrameworkServerUtils.setNativeAiSupplier(
                            a[0] as suspend (String, org.json.JSONObject, String?) -> Pair<String, kotlinx.coroutines.flow.Flow<String>>
                        )
                    }
                    "setNativeSystemPrompt" -> FrameworkServerUtils.setNativeSystemPrompt(a[0] as String)
                    else -> null
                }
            }

            bridge.javaClass.getMethod("attach", android.app.Activity::class.java, android.webkit.WebView::class.java, callbacksClass)
                .invoke(bridge, mainActivity, webView, callbacksProxy)
            bridge
        }
    } catch (_: Throwable) { null }

    // Video stream manager
    private var nativeCameraManager: NativeCameraManager? = null
    private var webViewOriginalBackground: Int = android.graphics.Color.WHITE

    // Unified notification manager
    private val notificationManager = AppNotificationManager(mainActivity, mainActivity.properties)

    // Transition manager — snapshot overlay pattern for native page transitions
    private val transitionManager = TransitionManager(mainActivity, webView)

    companion object {
        private const val TAG = "NativeBridge"
        private const val GOOGLE_SIGN_IN_SAFE_EXECUTE_ACTION = "start Google Sign-In"

        /**
         * Parse and validate bridge message
         * @param messageJson JSON string containing bridge message
         * @return BridgeValidationResult with validation status
         */
        fun parseAndValidateMessage(messageJson: String): BridgeValidationResult {
            return try {
                val jsonObject = org.json.JSONObject(messageJson)
                BridgeMessageValidator.validate(jsonObject)
            } catch (e: org.json.JSONException) {
                BridgeUtils.logError(TAG, "Failed to parse message JSON", e)
                BridgeValidationResult(
                    isValid = false,
                    command = null,
                    params = null,
                    body = null,
                    error = BridgeValidationError(
                        message = "Invalid JSON format: ${e.message}",
                        code = "INVALID_JSON",
                        eventName = "BRIDGE_ERROR"
                    )
                )
            } catch (e: Exception) {
                BridgeUtils.logError(TAG, "Unexpected error during validation", e)
                BridgeValidationResult(
                    isValid = false,
                    command = null,
                    params = null,
                    body = null,
                    error = BridgeValidationError(
                        message = "Validation error: ${e.message}",
                        code = "VALIDATION_ERROR",
                        eventName = "BRIDGE_ERROR"
                    )
                )
            }
        }
    }

    init {
        try {
            // Load allowed URLs from properties for whitelisting
            allowedUrls = properties.getProperty("accessControl.allowedUrls", "")
                .split(",")
                .map { it.trim() }
                .filter { it.isNotEmpty() }

            accessControlEnabled = properties
                .getProperty("accessControl.enabled", "false")
                .equals("true", ignoreCase = true)

            if (accessControlEnabled && allowedUrls.isNotEmpty()) {
                BridgeUtils.logDebug(TAG, "Whitelisting enabled with ${allowedUrls.size} allowed URLs")
            } else if (!accessControlEnabled) {
                BridgeUtils.logDebug(TAG, "Access control disabled; whitelist checks will be skipped")
            }

            initializeCameraLauncher()
            initializePermissionLauncher()
            initializeMicrophonePermissionLauncher()
            initializeFilePickerLauncher()

            // Initialize FrameworkServer for large file handling
            initializeFrameworkServer()

            // Initialize NotificationManager and set WebView reference
            notificationManager.initialize()
            notificationManager.setWebViewReference(webView)
        } catch (e: Exception) {
            BridgeUtils.logError(TAG, "Error initializing NativeBridge", e)
        }
    }

    @JavascriptInterface
    fun logger() {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_CAMERA_ERROR, "logger") {
            mainActivity.runOnUiThread {
                BridgeUtils.logDebug(TAG, "Message from native")
            }
        }
    }

    fun setCameraManager(manager: NativeCameraManager) {
        nativeCameraManager = manager
    }

    fun getCameraManager(): NativeCameraManager? = nativeCameraManager

    @JavascriptInterface
    fun startVideoStream(optionsRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_CAMERA_ERROR, "start video stream") {
            android.util.Log.d("NativeBridge", "startVideoStream raw options: $optionsRaw")
            val options = try { JSONObject(optionsRaw ?: "{}") } catch (e: Exception) { JSONObject() }
            val facing = options.optString("facing", "back")
            val viewfinderRect = options.optJSONObject("viewfinderRect")
            val zoomOptions = options.optJSONObject("zoom")
            val scanFormat = options.optString("format", "all")
            val showQrDetected = options.optBoolean("showQrDetected", false)
            android.util.Log.d("NativeBridge", "startVideoStream parsed: facing=$facing zoom=$zoomOptions scanFormat=$scanFormat viewfinderRect=$viewfinderRect showQrDetected=$showQrDetected")
            mainActivity.runOnUiThread {
                webViewOriginalBackground = webView.solidColor.takeIf { it != 0 } ?: android.graphics.Color.WHITE
                webView.setBackgroundColor(android.graphics.Color.TRANSPARENT)
                nativeCameraManager?.start(facing, viewfinderRect, zoomOptions, scanFormat, showQrDetected = showQrDetected)
            }
        }
    }

    @JavascriptInterface
    fun stopVideoStream(optionsRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_CAMERA_ERROR, "stop video stream") {
            mainActivity.runOnUiThread {
                webView.setBackgroundColor(webViewOriginalBackground)
                nativeCameraManager?.stop()
            }
        }
    }

    @JavascriptInterface
    fun setVideoStreamZoom(multiplierRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_CAMERA_ERROR, "set video stream zoom") {
            val multiplier = multiplierRaw?.trim()?.toFloatOrNull() ?: run {
                android.util.Log.w("NativeBridge", "setVideoStreamZoom — invalid value: $multiplierRaw, ignoring")
                return@safeExecute
            }
            android.util.Log.d("NativeBridge", "setVideoStreamZoom — multiplier=${multiplier}x")
            mainActivity.runOnUiThread {
                nativeCameraManager?.setZoom(multiplier)
            }
        }
    }

    @JavascriptInterface
    fun setVideoStreamTorch(optionsRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_CAMERA_ERROR, "set video stream torch") {
            val options = try { JSONObject(optionsRaw ?: "{}") } catch (e: Exception) { JSONObject() }
            val on = options.optBoolean("on", false)
            android.util.Log.d("NativeBridge", "setVideoStreamTorch — on=$on")
            mainActivity.runOnUiThread {
                nativeCameraManager?.setTorch(on)
            }
        }
    }

    @JavascriptInterface
    fun setVideoStreamFps(optionsRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_CAMERA_ERROR, "set video stream fps") {
            val options = try { JSONObject(optionsRaw ?: "{}") } catch (e: Exception) { JSONObject() }
            val min = if (options.isNull("min")) null else options.optInt("min")
            val max = if (options.isNull("max")) null else options.optInt("max")
            android.util.Log.d("NativeBridge", "setVideoStreamFps — min=$min max=$max")
            mainActivity.runOnUiThread {
                nativeCameraManager?.setFps(min, max)
            }
        }
    }

    @JavascriptInterface
    fun flipVideoStream(optionsRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_CAMERA_ERROR, "flip video stream") {
            android.util.Log.d("NativeBridge", "flipVideoStream called")
            mainActivity.runOnUiThread {
                nativeCameraManager?.flip()
            }
        }
    }

    @JavascriptInterface
    fun openCamera(options: String?) {
        val callId = "openCamera:${android.os.SystemClock.elapsedRealtime()}"
        BridgeUtils.bridgeCallReceived(callId, "openCamera")
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_CAMERA_ERROR, "open camera") {
            mainActivity.runOnUiThread {
                if (!isCurrentPageTrustedOrigin()) {
                    BridgeUtils.logDebug(TAG, "Ignored openCamera from untrusted origin: ${webView.url}")
                    return@runOnUiThread
                }
                BridgeUtils.bridgeCallDispatched(callId)
                if (CameraUtils.hasCameraPermission(mainActivity)) {
                    launchCamera()
                } else {
                    requestCameraPermissionAndLaunch(true)
                }
            }
        }
    }

    @JavascriptInterface
    fun requestCameraPermission(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.CAMERA_PERMISSION_STATUS, "request camera permission") {
            mainActivity.runOnUiThread {
                if (!isCurrentPageTrustedOrigin()) {
                    BridgeUtils.logDebug(TAG, "Ignored requestCameraPermission from untrusted origin: ${webView.url}")
                    return@runOnUiThread
                }
                requestCameraPermissionAndLaunch(false)
            }
        }
    }

    /**
     * Asks for RECORD_AUDIO so the page can record with getUserMedia({ audio }). Answers through
     * MICROPHONE_PERMISSION_STATUS ("GRANTED" / "DENIED"), at once when the permission is already held.
     */
    @JavascriptInterface
    fun requestMicrophonePermission(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.MICROPHONE_PERMISSION_STATUS, "request microphone permission") {
            mainActivity.runOnUiThread {
                if (!isCurrentPageTrustedOrigin()) {
                    BridgeUtils.logDebug(TAG, "Ignored requestMicrophonePermission from untrusted origin: ${webView.url}")
                    return@runOnUiThread
                }
                if (MicrophoneUtils.hasMicrophonePermission(mainActivity)) {
                    MicrophoneUtils.handlePermissionResult(webView, true)
                } else {
                    microphonePermissionLauncher.launch(MicrophoneUtils.MICROPHONE_PERMISSION)
                }
            }
        }
    }

    private fun speechManager(): SpeechRecognitionManager =
        speechRecognitionManager ?: SpeechRecognitionManager(
            mainActivity,
            webView,
            isPageTrusted = { isCurrentPageTrustedOrigin() }
        ).also { speechRecognitionManager = it }

    /** Is on-device speech recognition possible here, and is the language installed? Answers SPEECH_RECOGNITION_SUPPORT. */
    @JavascriptInterface
    fun getSpeechRecognitionSupport(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.SPEECH_RECOGNITION_ERROR, "get speech recognition support") {
            mainActivity.runOnUiThread {
                if (!isCurrentPageTrustedOrigin()) {
                    BridgeUtils.logDebug(TAG, "Ignored getSpeechRecognitionSupport from untrusted origin: ${webView.url}")
                    return@runOnUiThread
                }
                speechManager().getSupport(SpeechRecognitionUtils.parseLanguage(config))
            }
        }
    }

    /** Starts listening with the on-device recognizer; partial and final text arrive as SPEECH_RECOGNITION_* events. */
    @JavascriptInterface
    fun startSpeechRecognition(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.SPEECH_RECOGNITION_ERROR, "start speech recognition") {
            mainActivity.runOnUiThread {
                if (!isCurrentPageTrustedOrigin()) {
                    BridgeUtils.logDebug(TAG, "Ignored startSpeechRecognition from untrusted origin: ${webView.url}")
                    return@runOnUiThread
                }
                speechManager().start(SpeechRecognitionUtils.parseLanguage(config))
            }
        }
    }

    @JavascriptInterface
    fun stopSpeechRecognition(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.SPEECH_RECOGNITION_ERROR, "stop speech recognition") {
            mainActivity.runOnUiThread {
                if (!isCurrentPageTrustedOrigin()) {
                    BridgeUtils.logDebug(TAG, "Ignored stopSpeechRecognition from untrusted origin: ${webView.url}")
                    return@runOnUiThread
                }
                speechRecognitionManager?.stop()
            }
        }
    }

    @JavascriptInterface
    fun requestHapticFeedback(feedbackType: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.HAPTIC_FEEDBACK, "trigger haptic feedback") {
            mainActivity.runOnUiThread {
                val type = feedbackType?.uppercase() ?: "VIRTUAL_KEY"
                val constant = when (type) {
                    "VIRTUAL_KEY" -> HapticFeedbackConstants.VIRTUAL_KEY
                    "LONG_PRESS" -> HapticFeedbackConstants.LONG_PRESS
                    "DEFAULT" -> HapticFeedbackConstants.VIRTUAL_KEY
                    else -> HapticFeedbackConstants.VIRTUAL_KEY
                }

                if (webView.performHapticFeedback(constant)) {
                    BridgeUtils.logDebug(TAG, "Haptic feedback performed: $type")
                    BridgeUtils.notifyWebSuccess(webView, BridgeUtils.WebEvents.HAPTIC_FEEDBACK)
                } else {
                    throw Exception("Haptic feedback failed for type: $type")
                }
            }
        }
    }

    @JavascriptInterface
    fun googleSignIn(optionsRaw: String?) {
        BridgeUtils.safeExecute(
            webView,
            BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_ERROR,
            GOOGLE_SIGN_IN_SAFE_EXECUTE_ACTION
        ) {
            if (!isGoogleSignInEnabled) {
                BridgeUtils.notifyWebError(
                    webView,
                    BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_ERROR,
                    "Google Sign-In is disabled in config"
                )
                return@safeExecute
            }

            val options = GoogleSignInOptions.fromRaw(optionsRaw)

            val resolvedClientId = when {
                options.clientId.isNotBlank() -> options.clientId
                !properties.getProperty("googleSignIn.clientId", "").isNullOrBlank() ->
                    properties.getProperty("googleSignIn.clientId", "")
                else -> ""
            }

            if (resolvedClientId.isBlank()) {
                BridgeUtils.notifyWebError(
                    webView,
                    BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_ERROR,
                    "clientId is required for Google Sign-In"
                )
                return@safeExecute
            }

            if (!isGoogleSignInInProgress.compareAndSet(false, true)) {
                BridgeUtils.notifyWebError(
                    webView,
                    BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_ERROR,
                    "A Google Sign-In request is already in progress"
                )
                return@safeExecute
            }

            BridgeUtils.logDebug(TAG, "Google Sign-In using clientId prefix: ${resolvedClientId.take(12)}...")

            launchGoogleSignIn(options.copy(clientId = resolvedClientId))
        }
    }

    @JavascriptInterface
    fun openInBrowser(url: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_INTENT_ERROR, "open in browser") {
            mainActivity.runOnUiThread {
                if (url.isNullOrBlank()) {
                    BridgeUtils.notifyWebError(webView, BridgeUtils.WebEvents.ON_INTENT_ERROR, "URL is required")
                    return@runOnUiThread
                }
                // normalizeScheme() lowercases HTTPS://, which intent resolution would not match
                val uri = android.net.Uri.parse(url).normalizeScheme()
                // Web links only: other schemes would open other apps (tel:, file:, deep links)
                if (uri.scheme !in setOf("http", "https")) {
                    BridgeUtils.notifyWebError(webView, BridgeUtils.WebEvents.ON_INTENT_ERROR, "Only http and https URLs can be opened in the browser")
                    return@runOnUiThread
                }
                try {
                    val intent = android.content.Intent(android.content.Intent.ACTION_VIEW, uri)
                    intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                    mainActivity.startActivity(intent)
                    BridgeUtils.notifyWebSuccess(webView, BridgeUtils.WebEvents.ON_INTENT_SUCCESS)
                } catch (e: Exception) {
                    BridgeUtils.notifyWebError(webView, BridgeUtils.WebEvents.ON_INTENT_ERROR, "Failed to open URL: ${e.message}")
                }
            }
        }
    }

    @JavascriptInterface
    fun openFileWithIntent(params: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_INTENT_ERROR, "open file with intent") {
            mainActivity.runOnUiThread {
                BridgeUtils.logDebug(TAG, "openFileWithIntent called with params: $params")

                // Parse and validate parameters
                val (fileUrl, mimeType) = IntentUtils.parseIntentParams(params)
                IntentUtils.validateFileUrl(fileUrl)

                BridgeUtils.logDebug(TAG, "File URL: $fileUrl, MIME Type: ${mimeType ?: "auto-detect"}")

                // Download and open file
                downloadAndOpenFile(fileUrl, mimeType)
            }
        }
    }

    @JavascriptInterface
    fun pickFile(optionsJson: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_FILE_PICK_ERROR, "pick file") {
            mainActivity.runOnUiThread {
                currentFilePickerOptions = FilePickerOptions.fromRaw(optionsJson)

                BridgeUtils.logDebug(TAG, "pickFile called from JavaScript")
                BridgeUtils.logDebug(TAG, "Options: $currentFilePickerOptions")

                // Send initial state to web layer
                FileUtils.sendFilePickStateUpdate(webView, "opening")

                // Launch file picker with resolved configuration
                launchFilePicker(currentFilePickerOptions)
            }
        }
    }

    @JavascriptInterface
    fun getNetworkStatus(param: String? = null) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.NETWORK_STATUS_CHANGED, "get network status") {
            // Lazily start monitor on first request
            if (networkMonitor == null) {
                networkMonitor = NetworkMonitor(mainActivity) { status ->
                    mainActivity.runOnUiThread {
                        try {
                            val payload = JSONObject().apply {
                                put("online", status.isOnline)
                                status.transport?.let { put("type", it) }
                            }
                            BridgeUtils.notifyWebJson(webView, BridgeUtils.WebEvents.NETWORK_STATUS_CHANGED, payload)
                        } catch (e: Exception) {
                            BridgeUtils.logError(TAG, "Failed to send network status to web: ${e.message}")
                        }
                    }
                }.also { it.start() }
            } else {
                val status = NetworkUtils.getCurrentStatus(mainActivity)
                val payload = JSONObject().apply {
                    put("online", status.isOnline)
                    status.transport?.let { put("type", it) }
                }
                mainActivity.runOnUiThread {
                    BridgeUtils.notifyWebJson(webView, BridgeUtils.WebEvents.NETWORK_STATUS_CHANGED, payload)
                }
            }
        }
    }

    @JavascriptInterface
    fun getDeviceInfo(options: String?) {
        val callId = "getDeviceInfo:${android.os.SystemClock.elapsedRealtime()}"
        BridgeUtils.bridgeCallReceived(callId, "getDeviceInfo")
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_DEVICE_INFO_ERROR, "get device info") {
            mainActivity.runOnUiThread {
                val deviceInfo = DeviceInfoUtils.getDeviceInfo(mainActivity, properties)
                BridgeUtils.logDebug(TAG, "Device info retrieved: $deviceInfo")
                BridgeUtils.bridgeCallDispatched(callId)
                BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.ON_DEVICE_INFO_SUCCESS, deviceInfo.toString())
            }
        }
    }
    
    @JavascriptInterface
    fun scheduleLocalNotification(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.LOCAL_NOTIFICATION_SCHEDULED, "schedule local notification") {
            mainActivity.runOnUiThread {
                try {
                    // Parse config with full NotificationConfig support
                    val notificationConfig = if (config.isNullOrBlank()) {
                        NotificationConfig(title = NotificationConstants.DEFAULT_NOTIFICATION_TITLE, body = NotificationConstants.DEFAULT_NOTIFICATION_BODY)
                    } else {
                        val json = org.json.JSONObject(config)

                        // Parse actions array with title and actionId
                        val actions = if (json.has("actions")) {
                            val actionsArray = json.getJSONArray("actions")
                            val actionsList = mutableListOf<NotificationAction>()
                            for (i in 0 until actionsArray.length()) {
                                val actionObj = actionsArray.getJSONObject(i)
                                actionsList.add(
                                    NotificationAction(
                                        title = actionObj.getString("title"),
                                        actionId = actionObj.getString("action")
                                    )
                                )
                            }
                            actionsList
                        } else null

                        // Parse data map if present - support Any type
                        val data = if (json.has("data")) {
                            val dataObj = json.getJSONObject("data")
                            val dataMap = mutableMapOf<String, Any>()
                            dataObj.keys().forEach { key ->
                                dataMap[key] = dataObj.get(key)
                            }
                            dataMap
                        } else null

                        // Parse style enum if present
                        val style = if (json.has("style")) {
                            try {
                                NotificationStyle.valueOf(json.getString("style"))
                            } catch (e: IllegalArgumentException) {
                                NotificationStyle.BASIC
                            }
                        } else NotificationStyle.BASIC

                        NotificationConfig(
                            title = json.optString("title", NotificationConstants.DEFAULT_NOTIFICATION_TITLE),
                            body = json.optString("body", NotificationConstants.DEFAULT_NOTIFICATION_BODY),
                            channel = json.optString("channel", NotificationConstants.DEFAULT_CHANNEL_ID),
                            badge = if (json.has("badge")) json.getInt("badge") else null,
                            actions = actions,
                            largeImage = json.optString("largeImage", null),
                            style = style,
                            priority = json.optInt("priority", NotificationCompat.PRIORITY_DEFAULT),
                            vibrate = json.optBoolean("vibrate", true),
                            autoCancel = json.optBoolean("autoCancel", true),
                            ongoing = json.optBoolean("ongoing", false),
                            data = data
                        )
                    }

                    val notificationId = notificationManager.scheduleLocal(notificationConfig)
                    BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.LOCAL_NOTIFICATION_SCHEDULED,
                        """{"notificationId": "$notificationId", "scheduled": true, "success": true}""")

                    // Emit received event
                    val payload = org.json.JSONObject().apply {
                        put("title", notificationConfig.title)
                        put("body", notificationConfig.body)
                        notificationConfig.data?.let { dataMap ->
                            put("data", org.json.JSONObject(dataMap))
                        }
                        put("foreground", false)
                        put("notificationId", notificationId)
                    }
                    BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.NOTIFICATION_RECEIVED, payload.toString())
                } catch (e: Exception) {
                    BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.LOCAL_NOTIFICATION_SCHEDULED,
                        """{"notificationId": "", "scheduled": false, "success": false, "error": "Failed to schedule notification: ${e.message}"}""")
                }
            }
        }
    }

    @JavascriptInterface
    fun cancelLocalNotification(notificationId: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.LOCAL_NOTIFICATION_CANCELLED, "cancel local notification") {
            mainActivity.runOnUiThread {
                try {
                    val success = notificationManager.cancelLocal(notificationId)
                    BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.LOCAL_NOTIFICATION_CANCELLED,
                        """{"notificationId": "${notificationId ?: ""}", "success": $success}""")
                } catch (e: Exception) {
                    BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.LOCAL_NOTIFICATION_CANCELLED,
                        """{"notificationId": "${notificationId ?: ""}", "success": false, "error": "Failed to cancel notification: ${e.message}"}""")
                }
            }
        }
    }

    @JavascriptInterface
    fun requestNotificationPermission(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.NOTIFICATION_PERMISSION_STATUS, "request notification permission") {
            mainActivity.runOnUiThread {
                notificationManager.requestPermission(mainActivity) { granted ->
                    val status = if (granted) "GRANTED" else "DENIED"
                    BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.NOTIFICATION_PERMISSION_STATUS, status)
                }
            }
        }
    }

    @JavascriptInterface
    fun checkNotificationPermissionStatus(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.NOTIFICATION_PERMISSION_STATUS, "check notification permission status") {
            val status = notificationManager.checkPermissionStatus()
            BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.NOTIFICATION_PERMISSION_STATUS, status)
        }
    }

    @JavascriptInterface
    fun registerForPushNotifications(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.PUSH_NOTIFICATION_TOKEN, "register for push notifications") {
            mainActivity.runOnUiThread {
                launch {
                    try {
                        val token = notificationManager.initializePush()
                        if (token.isBlank()) {
                            BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.PUSH_NOTIFICATION_TOKEN,
                                """{"success": false, "error": "Push registration returned empty token"}""")
                        } else {
                            BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.PUSH_NOTIFICATION_TOKEN,
                                """{"token": "$token", "success": true}""")
                        }
                    } catch (e: Exception) {
                        BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.PUSH_NOTIFICATION_TOKEN,
                            """{"success": false, "error": "Push registration failed: ${e.message}"}""")
                    }
                }
            }
        }
    }


    @JavascriptInterface
    fun subscribeToTopic(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.TOPIC_SUBSCRIPTION_RESULT, "subscribe to topic") {
            mainActivity.runOnUiThread {
                launch {
                    try {
                        val json = org.json.JSONObject(config ?: "{}")
                        val topic = json.optString("topic", "")

                        if (topic.isBlank()) {
                            BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.TOPIC_SUBSCRIPTION_RESULT,
                                """{"topic": "$topic", "success": false, "error": "Topic name cannot be empty", "action": "subscribe"}""")
                            return@launch
                        }

                        val success = notificationManager.subscribeToTopic(topic)
                        BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.TOPIC_SUBSCRIPTION_RESULT,
                            """{"topic": "$topic", "success": $success, "action": "subscribe"}""")

                    } catch (e: Exception) {
                        BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.TOPIC_SUBSCRIPTION_RESULT,
                            """{"topic": "", "success": false, "error": "Topic subscription failed: ${e.message}", "action": "subscribe"}""")
                    }
                }
            }
        }
    }

    @JavascriptInterface
    fun unsubscribeFromTopic(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.TOPIC_SUBSCRIPTION_RESULT, "unsubscribe from topic") {
            mainActivity.runOnUiThread {
                launch {
                    try {
                        val json = org.json.JSONObject(config ?: "{}")
                        val topic = json.optString("topic", "")

                        if (topic.isBlank()) {
                            BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.TOPIC_SUBSCRIPTION_RESULT,
                                """{"topic": "$topic", "success": false, "error": "Topic name cannot be empty", "action": "unsubscribe"}""")
                            return@launch
                        }

                        val success = notificationManager.unsubscribeFromTopic(topic)
                        BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.TOPIC_SUBSCRIPTION_RESULT,
                            """{"topic": "$topic", "success": $success, "action": "unsubscribe"}""")

                    } catch (e: Exception) {
                        BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.TOPIC_SUBSCRIPTION_RESULT,
                            """{"topic": "", "success": false, "error": "Topic unsubscription failed: ${e.message}", "action": "unsubscribe"}""")
                    }
                }
            }
        }
    }

    @JavascriptInterface
    fun getSubscribedTopics(config: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.SUBSCRIBED_TOPICS_RESULT, "get subscribed topics") {
            mainActivity.runOnUiThread {
                try {
                    val topics = notificationManager.getSubscribedTopics()
                    val topicsArray = org.json.JSONArray(topics.toList())
                    BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.SUBSCRIBED_TOPICS_RESULT,
                        """{"topics": $topicsArray, "success": true}""")

                } catch (e: Exception) {
                    BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.SUBSCRIBED_TOPICS_RESULT,
                        """{"topics": [], "success": false, "error": "Failed to get subscribed topics: ${e.message}"}""")
                }
            }
        }
    }

    private fun initializeCameraLauncher() {
        cameraLauncher = mainActivity.registerForActivityResult(ActivityResultContracts.TakePicture()) { success ->
            CameraUtils.processCameraResult(mainActivity, webView, currentPhotoUri, success)
        }
    }

    private fun initializePermissionLauncher() {
        permissionLauncher = mainActivity.registerForActivityResult(
            ActivityResultContracts.RequestPermission()
        ) { isGranted ->
            val onPermissionGranted = if (shouldLaunchCameraAfterPermission) {
                { launchCamera() }
            } else null
            
            CameraUtils.handlePermissionResult(webView, isGranted, onPermissionGranted)
        }
    }

    private fun initializeMicrophonePermissionLauncher() {
        microphonePermissionLauncher = mainActivity.registerForActivityResult(
            ActivityResultContracts.RequestPermission()
        ) { isGranted ->
            MicrophoneUtils.handlePermissionResult(webView, isGranted)
        }
    }

    private fun initializeFilePickerLauncher() {
        filePickerLauncher = mainActivity.registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { result ->
            when (result.resultCode) {
                Activity.RESULT_OK -> {
                    val data = result.data
                    val options = currentFilePickerOptions
                    val selectedUris = mutableListOf<Uri>()

                    val clipData = data?.clipData
                    if (clipData != null) {
                        for (index in 0 until clipData.itemCount) {
                            clipData.getItemAt(index)?.uri?.let { selectedUris.add(it) }
                        }
                    } else {
                        data?.data?.let { selectedUris.add(it) }
                    }

                    if (selectedUris.isEmpty()) {
                        notifyFilePickError("No file selected")
                        return@registerForActivityResult
                    }

                    BridgeUtils.logDebug(
                        TAG,
                        "Files selected (${selectedUris.size}): ${selectedUris.joinToString { it.toString() }}"
                    )

                    if (!validateFileSelectionCount(selectedUris.size, options)) {
                        return@registerForActivityResult
                    }

                    val urisToProcess = sanitizeSelectionForSingleSelect(selectedUris, options)

                    FileUtils.sendFilePickStateUpdate(webView, "processing")

                    BridgeUtils.safeExecute(
                        webView,
                        BridgeUtils.WebEvents.ON_FILE_PICK_ERROR,
                        "process selected files"
                    ) {
                        processSelectedFiles(urisToProcess, options)
                    }
                }
                Activity.RESULT_CANCELED -> {
                    BridgeUtils.logDebug(TAG, "File picker cancelled")
                    BridgeUtils.notifyWeb(webView, BridgeUtils.WebEvents.ON_FILE_PICK_CANCELLED, "File selection cancelled")
                }
                else -> {
                    BridgeUtils.logError(TAG, "File picker failed with result code: ${result.resultCode}")
                    BridgeUtils.notifyWebError(webView, BridgeUtils.WebEvents.ON_FILE_PICK_ERROR, "File selection failed")
                }
            }
        }
    }
    
    private fun initializeFrameworkServer() {
        BridgeUtils.logDebug(TAG, "Initializing FrameworkServer for large file handling")
        
        // Start framework server in background
        launch {
            try {
                val serverStarted = FrameworkServerUtils.startServer(mainActivity, webView)
                if (serverStarted) {
                    BridgeUtils.logInfo(TAG, "FrameworkServer initialized successfully")
                } else {
                    BridgeUtils.logWarning(TAG, "FrameworkServer failed to start - large files will use fallback methods")
                }
            } catch (e: Exception) {
                BridgeUtils.logError(TAG, "Error starting FrameworkServer", e)
            }
        }
    }

    private fun launchGoogleSignIn(options: GoogleSignInOptions) {
        launch {
            try {
                val googleOptionBuilder = GetSignInWithGoogleOption.Builder(options.clientId)
                options.nonce?.let { googleOptionBuilder.setNonce(it) }
                val googleOption = googleOptionBuilder.build()

                val request = GetCredentialRequest.Builder()
                    .addCredentialOption(googleOption)
                    .build()

                BridgeUtils.logDebug(
                    TAG,
                    "Starting Google Sign-In via CredentialManager (hasNonce=${options.nonce != null})"
                )

                val response = credentialManager.getCredential(mainActivity, request)
                handleCredentialResponse(response)
            } catch (e: GetCredentialCancellationException) {
                isGoogleSignInInProgress.set(false)
                BridgeUtils.logDebug(
                    TAG,
                    "Google Sign-In cancelled: ${e.message} :: ${e.javaClass.simpleName}"
                )
                BridgeUtils.notifyWeb(
                    webView,
                    BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_CANCELLED,
                    "User cancelled Google sign-in"
                )
            } catch (e: GetCredentialException) {
                isGoogleSignInInProgress.set(false)
                val message = e.errorMessage?.toString() ?: e.message ?: "Credential request failed"
                BridgeUtils.logError(
                    TAG,
                    "Google Sign-In credential error: $message :: ${e.javaClass.simpleName}",
                    e
                )
                BridgeUtils.notifyWebError(
                    webView,
                    BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_ERROR,
                    message
                )
            } catch (e: Exception) {
                isGoogleSignInInProgress.set(false)
                BridgeUtils.logError(
                    TAG,
                    "Google Sign-In unexpected error: ${e.message} :: ${e.javaClass.simpleName}",
                    e
                )
                BridgeUtils.notifyWebError(
                    webView,
                    BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_ERROR,
                    "Error preparing Google sign-in: ${e.message}"
                )
            }
        }
    }

    private fun handleCredentialResponse(response: androidx.credentials.GetCredentialResponse) {
        try {
            val credential = response.credential
            if (credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                BridgeUtils.logError(TAG, "Unexpected credential type: ${credential.type}")
                isGoogleSignInInProgress.set(false)
                BridgeUtils.notifyWebError(
                    webView,
                    BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_ERROR,
                    "Unsupported credential type returned"
                )
                return
            }

            val googleCredential = GoogleIdTokenCredential.createFrom(credential.data)
            val idToken = googleCredential.idToken

            if (idToken.isNullOrBlank()) {
                isGoogleSignInInProgress.set(false)
                BridgeUtils.notifyWebError(
                    webView,
                    BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_ERROR,
                    "No ID token returned from Google sign-in"
                )
                return
            }

            val payload = JSONObject().apply {
                put("idToken", idToken)
                googleCredential.id?.let { put("email", it) }
                googleCredential.displayName?.let { put("name", it) }
                googleCredential.profilePictureUri?.toString()?.let { put("photoUrl", it) }
                put("provider", "google")
            }

            isGoogleSignInInProgress.set(false)
            BridgeUtils.notifyWebJson(
                webView,
                BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_SUCCESS,
                payload
            )
        } catch (e: Exception) {
            isGoogleSignInInProgress.set(false)
            BridgeUtils.notifyWebError(
                webView,
                BridgeUtils.WebEvents.ON_GOOGLE_SIGN_IN_ERROR,
                "Error handling Google credential: ${e.message}"
            )
        }
    }
    
    private fun processSelectedFiles(uris: List<Uri>, options: FilePickerOptions) {
        launch {
            try {
                val filesArray = JSONArray()
                var totalSize = 0L
                var firstFile: JSONObject? = null

                uris.forEachIndexed { index, uri ->
                    val processed = processFile(index, uri, options) ?: return@launch
                    filesArray.put(processed)
                    totalSize += processed.optLong("size")
                    if (firstFile == null) {
                        firstFile = processed
                    }
                }

                if (filesArray.length() == 0) {
                    notifyFilePickError("No files processed")
                    return@launch
                }

                val payload = JSONObject().apply {
                    put("multiple", filesArray.length() > 1)
                    put("count", filesArray.length())
                    put("totalSize", totalSize)
                    put("files", filesArray)
                    put("options", options.toJson())
                    firstFile?.let { first ->
                        put("fileName", first.optString("fileName", null))
                        put("fileSrc", first.optString("fileSrc", null))
                        put("filePath", first.optString("filePath", null))
                        put("size", first.optLong("size"))
                        put("mimeType", first.optString("mimeType", null))
                        put("transport", first.optString("transport", null))
                    }
                }

                BridgeUtils.notifyWeb(
                    webView,
                    BridgeUtils.WebEvents.ON_FILE_PICKED,
                    payload.toString()
                )
            } catch (e: Exception) {
                BridgeUtils.logError(TAG, "Error processing selected files", e)
                notifyFilePickError("File processing error: ${e.message}")
            }
        }
    }

    private fun processFile(index: Int, uri: Uri, options: FilePickerOptions): JSONObject? {
        val declaredSize = FileUtils.getFileSize(mainActivity, uri)
        if (!passesSizeBounds(index, declaredSize, options)) {
            return null
        }

        val file = FileUtils.uriToFile(mainActivity, uri) ?: run {
            val message = "Unable to access selected file at index ${index + 1}"
            BridgeUtils.logError(TAG, message)
            notifyFilePickError(message)
            return null
        }

        val actualSize = if (file.length() > 0) file.length() else declaredSize
        if (!passesSizeBounds(index, actualSize, options)) {
            return null
        }

        BridgeUtils.logDebug(
            TAG,
            "Processing file with tri-transport: ${file.name} (${FileSizeRouterUtils.formatFileSize(actualSize)})"
        )

        val routingDecision = FileSizeRouterUtils.determineTransport(file)
        FileUtils.sendFilePickStateUpdate(webView, "routing")

        val processingResult = FileSizeRouterUtils.processFile(mainActivity, webView, routingDecision)
        if (!processingResult.success || processingResult.fileSrc == null) {
            val errorMsg = processingResult.error ?: "Unknown error processing file"
            BridgeUtils.logError(TAG, "File processing failed: $errorMsg")
            notifyFilePickError(errorMsg)
            return null
        }

        return JSONObject().apply {
            put("index", index)
            put("uri", uri.toString())
            put("fileName", processingResult.fileName)
            put("fileSrc", processingResult.fileSrc)
            put("filePath", processingResult.filePath)
            put("size", processingResult.fileSize)
            put("mimeType", processingResult.mimeType)
            put("transport", processingResult.transportUsed.name)
        }
    }

    private fun passesSizeBounds(index: Int, size: Long, options: FilePickerOptions): Boolean {
        if (size <= 0) return true

        options.minFileSize?.let { minSize ->
            if (size < minSize) {
                val formattedSize = FileSizeRouterUtils.formatFileSize(size)
                val minFormatted = FileSizeRouterUtils.formatFileSize(minSize)
                val message = "File ${index + 1} is too small ($formattedSize). Minimum size is $minFormatted."
                BridgeUtils.logWarning(TAG, message)
                notifyFilePickError(message)
                return false
            }
        }

        options.maxFileSize?.let { maxSize ->
            if (size > maxSize) {
                val formattedSize = FileSizeRouterUtils.formatFileSize(size)
                val maxFormatted = FileSizeRouterUtils.formatFileSize(maxSize)
                val message = "File ${index + 1} exceeds maximum size ($formattedSize > $maxFormatted)."
                BridgeUtils.logWarning(TAG, message)
                notifyFilePickError(message)
                return false
            }
        }

        return true
    }

    private fun validateFileSelectionCount(count: Int, options: FilePickerOptions): Boolean {
        options.minFiles?.let { min ->
            if (count < min) {
                val errorMessage = "Select at least $min file(s). You selected $count."
                BridgeUtils.logWarning(TAG, errorMessage)
                notifyFilePickError(errorMessage)
                return false
            }
        }

        options.maxFiles?.let { max ->
            if (count > max) {
                val errorMessage = "You can select up to $max file(s). You selected $count."
                BridgeUtils.logWarning(TAG, errorMessage)
                notifyFilePickError(errorMessage)
                return false
            }
        }

        return true
    }

    private fun sanitizeSelectionForSingleSelect(
        uris: List<Uri>,
        options: FilePickerOptions
    ): List<Uri> {
        if (options.multiple || uris.size <= 1) {
            return uris
        }

        BridgeUtils.logWarning(
            TAG,
            "Multiple files selected but picker configured for single selection. Only the first file will be processed."
        )
        return listOf(uris.first())
    }

    private fun notifyFilePickError(message: String) {
        BridgeUtils.notifyWebError(
            webView,
            BridgeUtils.WebEvents.ON_FILE_PICK_ERROR,
            message
        )
    }

    private fun launchFilePicker(options: FilePickerOptions) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_FILE_PICK_ERROR, "launch file picker") {
            val allowMultiple = options.multiple
            val intent = IntentUtils.createFilePickerIntent(options.mimeType, allowMultiple)
            BridgeUtils.logDebug(
                TAG,
                "Launching file picker with MIME type: ${options.mimeType}, allowMultiple: $allowMultiple"
            )
            filePickerLauncher.launch(intent)
        }
    }

    // Removed processSelectedFile - now handled by FileUtils.processSelectedFile

    // Removed createAccessibleFileUrl - now handled by FileUtils.createAccessibleFileUrl

    // Removed cleanupTempFiles - now handled by FileUtils.cleanupTempFiles

    // Removed getFileSize - now handled by FileUtils.getFileSize
    
    /**
     * Handle permission request results
     */
    fun handlePermissionResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        if (requestCode == NativeCameraManager.PERMISSION_REQUEST_CODE) {
            val granted = grantResults.isNotEmpty() &&
                grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED
            val cam = nativeCameraManager
            if (cam == null) {
                Log.w(TAG, "handlePermissionResult — nativeCameraManager is null, ignoring camera permission result")
                return
            }
            cam.onPermissionResult(granted)
            return
        }
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.NOTIFICATION_PERMISSION_STATUS, "handle permission result") {
            // Delegate to notification manager which handles notification permissions
            notificationManager.getNotificationUtils().handlePermissionResult(requestCode, permissions, grantResults)
        }
    }

    @JavascriptInterface
    fun setScreenSecure(params: String?) {
        mainActivity.runOnUiThread {
            try {
                val enable = try {
                    org.json.JSONObject(params ?: "{}").optBoolean("enable", true)
                } catch (e: Exception) {
                    true
                }
                mainActivity.setScreenSecure(enable)
                BridgeUtils.notifyWeb(
                    webView,
                    BridgeUtils.WebEvents.ON_SCREEN_SECURE_SET,
                    """{"secure": $enable, "success": true}"""
                )
            } catch (e: Exception) {
                // Use notifyWebJson to prevent JSON injection from e.message
                BridgeUtils.notifyWebJson(
                    webView,
                    BridgeUtils.WebEvents.ON_SCREEN_SECURE_ERROR,
                    org.json.JSONObject().apply {
                        put("success", false)
                        put("error", e.message ?: "setScreenSecure failed")
                    }
                )
            }
        }
    }

    @JavascriptInterface
    fun getScreenSecure(params: String?) {
        mainActivity.runOnUiThread {
            try {
                val isSecure = mainActivity.isScreenSecure()
                BridgeUtils.notifyWebJson(
                    webView,
                    BridgeUtils.WebEvents.ON_SCREEN_SECURE_STATUS,
                    org.json.JSONObject().apply {
                        put("secure", isSecure)
                        put("success", true)
                    }
                )
            } catch (e: Exception) {
                BridgeUtils.notifyWebJson(
                    webView,
                    BridgeUtils.WebEvents.ON_SCREEN_SECURE_ERROR,
                    org.json.JSONObject().apply {
                        put("success", false)
                        put("error", e.message ?: "getScreenSecure failed")
                    }
                )
            }
        }
    }

    @JavascriptInterface
    fun clearWebData(params: String?) {
        mainActivity.runOnUiThread {
            try {
                webView.clearCache(true)
                webView.clearHistory()
                android.webkit.WebStorage.getInstance().deleteAllData()
                mainActivity.clearWebCache()
                // CookieManager.removeAllCookies is async — fire success only from its callback
                android.webkit.CookieManager.getInstance().removeAllCookies { cookiesRemoved ->
                    android.webkit.CookieManager.getInstance().flush()
                    mainActivity.runOnUiThread {
                        try {
                            // Use notifyWebJson to prevent JSON injection; cookiesRemoved is a
                            // Boolean so string interpolation is safe, but keep consistent pattern
                            BridgeUtils.notifyWebJson(
                                webView,
                                BridgeUtils.WebEvents.ON_WEB_DATA_CLEARED,
                                org.json.JSONObject().apply {
                                    put("success", true)
                                    put("cookiesRemoved", cookiesRemoved)
                                }
                            )
                        } catch (e: Exception) {
                            BridgeUtils.notifyWebJson(
                                webView,
                                BridgeUtils.WebEvents.ON_WEB_DATA_CLEAR_ERROR,
                                org.json.JSONObject().apply {
                                    put("success", false)
                                    put("error", e.message ?: "clearWebData cookie flush failed")
                                }
                            )
                        }
                    }
                }
            } catch (e: Exception) {
                // Use notifyWebJson to prevent JSON injection from e.message
                BridgeUtils.notifyWebJson(
                    webView,
                    BridgeUtils.WebEvents.ON_WEB_DATA_CLEAR_ERROR,
                    org.json.JSONObject().apply {
                        put("success", false)
                        put("error", e.message ?: "clearWebData failed")
                    }
                )
            }
        }
    }

    @JavascriptInterface
    fun startTransition(optionsRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_TRANSITION_CANCELLED, "start transition") {
            val options = try {
                JSONObject(optionsRaw ?: "{}")
            } catch (e: Exception) {
                Log.w(TAG, "startTransition — malformed JSON, using defaults: $optionsRaw")
                JSONObject()
            }

            val type = options.optString("type", "slide")
            val direction = options.optString("direction", "left")
            val duration = options.optInt("duration", 300).coerceIn(0, 2000)
            val timeout = options.optInt("timeout", maxOf(duration * 3, 800))

            mainActivity.runOnUiThread {
                transitionManager.startTransition(type, direction, duration, timeout)
            }
        }
    }

    @JavascriptInterface
    fun commitTransition(optionsRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_TRANSITION_CANCELLED, "commit transition") {
            mainActivity.runOnUiThread {
                transitionManager.commitTransition()
            }
        }
    }

    @JavascriptInterface
    fun cancelTransition(optionsRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_TRANSITION_CANCELLED, "cancel transition") {
            mainActivity.runOnUiThread {
                transitionManager.cancelTransition()
            }
        }
    }

    @JavascriptInterface
    fun getSafeArea(data: String? = null) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_SAFE_AREA_INSETS_UPDATED, "get safe area") {
            mainActivity.runOnUiThread {
                val insets = mainActivity.getCurrentSafeAreaInsets()
                val insetsJson = org.json.JSONObject().apply {
                    put("top", insets.top)
                    put("right", insets.right)
                    put("bottom", insets.bottom)
                    put("left", insets.left)
                }

                BridgeUtils.notifyWebJson(
                    webView,
                    BridgeUtils.WebEvents.ON_SAFE_AREA_INSETS_UPDATED,
                    insetsJson
                )
            }
        }
    }

    // -------------------------------------------------------------------------
    // Native AI bridge methods — delegated to AIBridge plugin (ServiceLoader)
    // -------------------------------------------------------------------------

    @JavascriptInterface
    fun isAIAvailable(): Boolean = aiBridge != null

    @JavascriptInterface
    fun initAI(optionsRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_AI_ERROR, "initialize AI") {
            aiBridge?.javaClass?.getMethod("initAI", String::class.java)?.invoke(aiBridge, optionsRaw)
        }
    }

    @JavascriptInterface
    fun generateNative(optionsRaw: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_AI_ERROR, "generate with native AI") {
            aiBridge?.javaClass?.getMethod("generateNative", String::class.java)?.invoke(aiBridge, optionsRaw)
        }
    }

    @JavascriptInterface
    fun clearNativeConversation() {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_AI_ERROR, "clear native conversation") {
            aiBridge?.javaClass?.getMethod("clearConversation")?.invoke(aiBridge)
        }
    }

    @JavascriptInterface
    fun pauseAIDownload(reason: String?) {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_AI_ERROR, "pause AI model download") {
            aiBridge?.javaClass?.getMethod("pauseDownload", String::class.java)?.invoke(aiBridge, reason)
        }
    }

    @JavascriptInterface
    fun resumeAIDownload() {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_AI_ERROR, "resume AI model download") {
            aiBridge?.javaClass?.getMethod("resumeDownload")?.invoke(aiBridge)
        }
    }

    fun onAppBackgrounded() {
        speechRecognitionManager?.onAppBackgrounded()
    }

    /**
     * Cleanup method to be called when the bridge is being destroyed
     */
    fun cleanup() {
        BridgeUtils.logDebug(TAG, "Cleaning up NativeBridge resources")

        try {
            // Cleanup NotificationManager
            notificationManager.cleanup()

            // Cancel any in-flight transition and release overlay
            transitionManager.cleanup()

            // Stop video stream
            nativeCameraManager?.cleanup()
            nativeCameraManager = null

            // Stop speech recognition
            speechRecognitionManager?.cleanup()
            speechRecognitionManager = null

            // Stop network monitoring
            networkMonitor?.stop()
            networkMonitor = null

            // Stop FrameworkServer
            FrameworkServerUtils.stopServer()

            // Cancel any pending coroutines
            supervisorJob.cancel()

            BridgeUtils.logInfo(TAG, "NativeBridge cleanup completed")
        } catch (e: Exception) {
            BridgeUtils.logError(TAG, "Error during NativeBridge cleanup", e)
        }
    }

    // Removed getFileName - now handled by FileUtils.getFileName

    // Removed getDisplayName - now handled by FileUtils.getDisplayName

    // Removed getMimeType - now handled by FileUtils.getMimeType

    // Removed hasCameraPermission - now handled by CameraUtils.hasCameraPermission

    private fun requestCameraPermissionAndLaunch(shouldLaunch: Boolean) {
        BridgeUtils.logDebug(TAG, "Requesting camera permission")
        shouldLaunchCameraAfterPermission = shouldLaunch
        permissionLauncher.launch(android.Manifest.permission.CAMERA)
    }

    private fun launchCamera() {
        BridgeUtils.safeExecute(webView, BridgeUtils.WebEvents.ON_CAMERA_ERROR, "launch camera") {
            currentPhotoUri = CameraUtils.createCameraUri(mainActivity)
            currentPhotoUri?.let { uri ->
                cameraLauncher.launch(uri)
            } ?: throw Exception("Failed to create photo URI")
        }
    }

    // Removed createImageFile - now handled by CameraUtils.createCameraUri

    // Removed convertUriToBase64 - now handled by FileUtils.convertUriToBase64

    private fun downloadAndOpenFile(fileUrl: String, mimeType: String?) {
        launch(Dispatchers.IO) {
            DownloadUtils.downloadFileWithCallback(
                mainActivity,
                webView,
                fileUrl,
                mimeType,
                allowedUrls,
                accessControlEnabled,
                onSuccess = { downloadedFile, detectedMimeType ->
                    IntentUtils.openFileWithSystemIntent(mainActivity, webView, downloadedFile, detectedMimeType)
                }
            )
        }
    }

    // Removed openFileWithSystemIntent - now handled by IntentUtils.openFileWithSystemIntent

    // Removed extractFileNameFromUrl - now handled by DownloadUtils.extractFileNameFromUrl

    // Removed createTempFile - now handled by FileUtils.createTempFile

    // Removed detectMimeType - now handled by FileUtils.detectMimeType

    // Removed sendFilePickStateUpdate - now handled by FileUtils.sendFilePickStateUpdate

    fun destroy() {
        supervisorJob.cancel()
    }
}

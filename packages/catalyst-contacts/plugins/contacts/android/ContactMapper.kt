package io.yourname.androidproject.plugins.internal.contacts

import android.database.Cursor
import android.provider.ContactsContract.CommonDataKinds.Email
import android.provider.ContactsContract.CommonDataKinds.Event
import android.provider.ContactsContract.CommonDataKinds.Nickname
import android.provider.ContactsContract.CommonDataKinds.Organization
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract.CommonDataKinds.Relation
import android.provider.ContactsContract.CommonDataKinds.StructuredName
import android.provider.ContactsContract.CommonDataKinds.StructuredPostal
import android.provider.ContactsContract.Data
import org.json.JSONArray
import org.json.JSONObject

/**
 * Turns rows of ContactsContract.Data into the package's JSON contact shape (see src/index.d.ts).
 * Swift equivalent: ContactMapper.swift.
 */
internal object ContactMapper {
    /** Everything the shape needs. Notes and photos are not read. */
    val MIME_TYPES = arrayOf(
        StructuredName.CONTENT_ITEM_TYPE,
        Nickname.CONTENT_ITEM_TYPE,
        Organization.CONTENT_ITEM_TYPE,
        Event.CONTENT_ITEM_TYPE,
        Email.CONTENT_ITEM_TYPE,
        Phone.CONTENT_ITEM_TYPE,
        Relation.CONTENT_ITEM_TYPE,
        StructuredPostal.CONTENT_ITEM_TYPE,
    )

    val PROJECTION = arrayOf(
        Data.LOOKUP_KEY,
        Data.DISPLAY_NAME_PRIMARY,
        Data.MIMETYPE,
        Data.DATA1,
        Data.DATA2,
        Data.DATA3,
        Data.DATA4,
        Data.DATA5,
        Data.DATA6,
        Data.DATA7,
        Data.DATA8,
        Data.DATA9,
        Data.DATA10,
    )

    private val BIRTHDAY = Regex("""^(?:(\d{4})-?|--)(\d{2})-?(\d{2})(?:T.*)?$""")

    private val EMAIL_LABELS = mapOf(
        Email.TYPE_HOME to "home",
        Email.TYPE_WORK to "work",
        Email.TYPE_OTHER to "other",
        Email.TYPE_MOBILE to "mobile",
    )

    private val PHONE_LABELS = mapOf(
        Phone.TYPE_HOME to "home",
        Phone.TYPE_MOBILE to "mobile",
        Phone.TYPE_WORK to "work",
        Phone.TYPE_FAX_WORK to "work fax",
        Phone.TYPE_FAX_HOME to "home fax",
        Phone.TYPE_PAGER to "pager",
        Phone.TYPE_OTHER to "other",
        Phone.TYPE_CALLBACK to "callback",
        Phone.TYPE_CAR to "car",
        Phone.TYPE_COMPANY_MAIN to "company main",
        Phone.TYPE_ISDN to "isdn",
        Phone.TYPE_MAIN to "main",
        Phone.TYPE_OTHER_FAX to "other fax",
        Phone.TYPE_RADIO to "radio",
        Phone.TYPE_TELEX to "telex",
        Phone.TYPE_TTY_TDD to "tty tdd",
        Phone.TYPE_WORK_MOBILE to "work mobile",
        Phone.TYPE_WORK_PAGER to "work pager",
        Phone.TYPE_ASSISTANT to "assistant",
        Phone.TYPE_MMS to "mms",
    )

    private val RELATION_LABELS = mapOf(
        Relation.TYPE_ASSISTANT to "assistant",
        Relation.TYPE_BROTHER to "brother",
        Relation.TYPE_CHILD to "child",
        Relation.TYPE_DOMESTIC_PARTNER to "domestic partner",
        Relation.TYPE_FATHER to "father",
        Relation.TYPE_FRIEND to "friend",
        Relation.TYPE_MANAGER to "manager",
        Relation.TYPE_MOTHER to "mother",
        Relation.TYPE_PARENT to "parent",
        Relation.TYPE_PARTNER to "partner",
        Relation.TYPE_REFERRED_BY to "referred by",
        Relation.TYPE_RELATIVE to "relative",
        Relation.TYPE_SISTER to "sister",
        Relation.TYPE_SPOUSE to "spouse",
    )

    private val ADDRESS_LABELS = mapOf(
        StructuredPostal.TYPE_HOME to "home",
        StructuredPostal.TYPE_WORK to "work",
        StructuredPostal.TYPE_OTHER to "other",
    )

    /** One contact per lookup key, in the order the cursor first mentions it. */
    fun contacts(cursor: Cursor): List<JSONObject> {
        val columns = PROJECTION.associateWith { cursor.getColumnIndex(it) }
        val contacts = LinkedHashMap<String, Contact>()
        while (cursor.moveToNext()) {
            val row = Row(cursor, columns)
            val id = row[Data.LOOKUP_KEY] ?: continue
            contacts.getOrPut(id) { Contact(id, row[Data.DISPLAY_NAME_PRIMARY]) }.add(row)
        }
        return contacts.values.map { it.toJson() }
    }

    private class Row(private val cursor: Cursor, private val columns: Map<String, Int>) {
        operator fun get(column: String): String? {
            val index = columns.getValue(column)
            return if (index < 0) null else cursor.getString(index)?.takeIf { it.isNotBlank() }
        }

        /** Every kind with a label keeps its type in DATA2 and a label the person typed in DATA3. */
        fun label(names: Map<Int, String>): String? = names[this[Data.DATA2]?.toIntOrNull()] ?: this[Data.DATA3]
    }

    private class Contact(private val id: String, private val displayName: String?) {
        private val fields = HashMap<String, String?>()
        private var birthday: JSONObject? = null

        // Keyed by value: a contact joined from several accounts repeats the same number or address.
        private val emails = LinkedHashMap<String, JSONObject>()
        private val phones = LinkedHashMap<String, JSONObject>()
        private val relations = LinkedHashMap<String, JSONObject>()
        private val addresses = LinkedHashMap<String, JSONObject>()

        fun add(row: Row) {
            val value = row[Data.DATA1]
            when (row[Data.MIMETYPE]) {
                StructuredName.CONTENT_ITEM_TYPE -> addName(row)
                Nickname.CONTENT_ITEM_TYPE -> fields.putIfAbsent("nickname", value)
                Organization.CONTENT_ITEM_TYPE -> if ("organization" !in fields) {
                    fields["organization"] = value
                    fields["jobTitle"] = row[Organization.TITLE]
                }
                Event.CONTENT_ITEM_TYPE -> if (row[Event.TYPE] == Event.TYPE_BIRTHDAY.toString()) {
                    birthday = birthday ?: parseBirthday(value)
                }
                Email.CONTENT_ITEM_TYPE -> value?.let {
                    emails.getOrPut(it.lowercase()) { labelled(row.label(EMAIL_LABELS), "value", it) }
                }
                Phone.CONTENT_ITEM_TYPE -> value?.let {
                    phones.getOrPut(row[Phone.NORMALIZED_NUMBER] ?: it) {
                        labelled(row.label(PHONE_LABELS), "value", it)
                    }
                }
                Relation.CONTENT_ITEM_TYPE -> value?.let {
                    val label = row.label(RELATION_LABELS)
                    relations.getOrPut("$label $it") { labelled(label, "name", it) }
                }
                StructuredPostal.CONTENT_ITEM_TYPE -> value?.let {
                    addresses.getOrPut(it) { address(row) }
                }
            }
        }

        /** A joined contact has one name per account: the one Android displays wins over the first. */
        private fun addName(row: Row) {
            if ("givenName" in fields && row[StructuredName.DISPLAY_NAME] != displayName) return
            fields["namePrefix"] = row[StructuredName.PREFIX]
            fields["givenName"] = row[StructuredName.GIVEN_NAME]
            fields["middleName"] = row[StructuredName.MIDDLE_NAME]
            fields["familyName"] = row[StructuredName.FAMILY_NAME]
            fields["nameSuffix"] = row[StructuredName.SUFFIX]
        }

        fun toJson(): JSONObject = JSONObject().apply {
            put("id", id)
            put("displayName", orNull(displayName))
            for (name in TEXT_FIELDS) put(name, orNull(fields[name]))
            put("birthday", orNull(birthday))
            put("emails", JSONArray(emails.values))
            put("phones", JSONArray(phones.values))
            put("relations", JSONArray(relations.values))
            put("addresses", JSONArray(addresses.values))
        }
    }

    private val TEXT_FIELDS = listOf(
        "namePrefix",
        "givenName",
        "middleName",
        "familyName",
        "nameSuffix",
        "nickname",
        "organization",
        "jobTitle",
    )

    /** Android stores ISO dates, with `--` in place of an unknown year. Sync adapters may write anything else. */
    fun parseBirthday(value: String?): JSONObject? {
        val (year, month, day) = BIRTHDAY.find(value.orEmpty())?.destructured ?: return null
        return JSONObject().apply {
            put("year", orNull(year.toIntOrNull()))
            put("month", month.toInt())
            put("day", day.toInt())
        }
    }

    private fun address(row: Row) = JSONObject().apply {
        put("label", orNull(row.label(ADDRESS_LABELS)))
        put("street", orNull(row[StructuredPostal.STREET]))
        put("city", orNull(row[StructuredPostal.CITY]))
        put("region", orNull(row[StructuredPostal.REGION]))
        put("postalCode", orNull(row[StructuredPostal.POSTCODE]))
        put("country", orNull(row[StructuredPostal.COUNTRY]))
    }

    private fun labelled(label: String?, key: String, value: String) = JSONObject().apply {
        put("label", orNull(label))
        put(key, value)
    }

    /** JSONObject drops a key whose value is a plain null. */
    private fun orNull(value: Any?): Any = value ?: JSONObject.NULL
}

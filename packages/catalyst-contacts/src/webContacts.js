import { ERROR_CODES, createError } from "catalyst-core/errors"

const PROPERTIES = ["name", "email", "tel", "address"]

/** The Contact Picker API: Chrome on Android has it, Safari does not. */
export function hasWebPicker() {
    return typeof navigator !== "undefined" && typeof navigator.contacts?.select === "function"
}

const text = (value) => (typeof value === "string" && value.trim() ? value : null)

const values = (list) => (list || []).filter(text).map((value) => ({ label: null, value }))

function toContact({ name, email, tel, address }) {
    return {
        id: null,
        displayName: text(name?.[0]),
        namePrefix: null,
        givenName: null,
        middleName: null,
        familyName: null,
        nameSuffix: null,
        nickname: null,
        organization: null,
        jobTitle: null,
        birthday: null,
        emails: values(email),
        phones: values(tel),
        relations: [],
        addresses: (address || []).map((entry) => ({
            label: null,
            street: text(entry.addressLine?.join("\n")),
            city: text(entry.city),
            region: text(entry.region),
            postalCode: text(entry.postalCode),
            country: text(entry.country),
        })),
    }
}

/** Resolves with { contacts, permission }. Closing the picker gives no contacts. */
export async function pickWebContacts() {
    try {
        // Asking for a property the browser does not know is a TypeError.
        const supported = await navigator.contacts.getProperties()
        const picked = await navigator.contacts.select(
            PROPERTIES.filter((property) => supported.includes(property)),
            { multiple: true }
        )
        return { contacts: picked.map(toContact), permission: null }
    } catch (error) {
        throw createError(ERROR_CODES.RUNTIME_NATIVE_INTERNAL_ERROR, { message: error.message, cause: error })
    }
}

/**
 * What a phone number, email, address or relation is called. The built-in names are lower-case English
 * on both platforms ("mobile", "home", "work fax", "mother"). A label the person typed is kept as it is.
 * Null when there is none.
 */
export type ContactLabel = string | null

export interface ContactValue {
    label: ContactLabel
    /** As stored on the phone, not reformatted. */
    value: string
}

export interface ContactRelation {
    label: ContactLabel
    /** The related person's name, as typed. It does not point to another contact. */
    name: string
}

export interface ContactAddress {
    label: ContactLabel
    street: string | null
    city: string | null
    region: string | null
    postalCode: string | null
    country: string | null
}

export interface ContactBirthday {
    /** Null when the contact has no birth year. */
    year: number | null
    /** 1 to 12. */
    month: number
    day: number
}

/** Every key is always present: a missing text is null and a missing list is empty. */
export interface Contact {
    /**
     * The phone's own id for this contact. Use it to match contacts between reads on one phone. It can
     * change when contacts are merged or synced again. Null in a browser.
     */
    id: string | null
    /** The name to show. Falls back to the nickname, organization, phone number or email. */
    displayName: string | null
    namePrefix: string | null
    givenName: string | null
    middleName: string | null
    familyName: string | null
    nameSuffix: string | null
    nickname: string | null
    organization: string | null
    jobTitle: string | null
    birthday: ContactBirthday | null
    emails: ContactValue[]
    phones: ContactValue[]
    relations: ContactRelation[]
    addresses: ContactAddress[]
}

/**
 * - `granted`: every contact can be read.
 * - `limited`: only the contacts the person chose to share (iOS 18 and later).
 * - `denied`: refused, and the phone will ask again on the next `readAll` (Android only).
 * - `blocked`: refused, and only the phone's settings can change it.
 */
export type ContactsPermission = "granted" | "limited" | "denied" | "blocked"

/** A CatalystError: see the Error API page of the catalyst-core docs. */
export interface ContactsError extends Error {
    code: string
    details?: string
    suggestedAction?: string
}

export interface UseContactsResult {
    /** The contacts of the last `pick` or `readAll` that finished, or null before one has. */
    data: Contact[] | null
    /** True while the picker is open or contacts are being read. */
    loading: boolean
    /** The last failure, or null. Closing the picker is not a failure. */
    error: ContactsError | null
    /** What the last `readAll` found, or null before one has finished. `pick` needs no permission. */
    permission: ContactsPermission | null
    isNative: boolean
    /** Always `!isNative`. */
    isWeb: boolean
    /** Whether `pick` works here. */
    canPick: boolean
    /** Whether `readAll` works here. Always false in a browser. */
    canReadAll: boolean
    /** Opens the system contact picker and puts the chosen contacts in `data`. */
    pick: () => void
    /** Asks for the contacts permission if needed and puts every contact in `data`. */
    readAll: () => void
    /** Drops the contacts and the error. */
    clear: () => void
    clearError: () => void
}

/** Reads the phone's contacts. One `pick` or `readAll` runs at a time: a call during another is ignored. */
export function useContacts(): UseContactsResult

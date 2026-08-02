import { getInitialsFromName } from './initials';
import { digitsOf, toE164 } from './phoneNumbers';

/**
 * Pure rules for the device address book — shaping what `react-native-contacts`
 * returns, searching it, and turning a picked number into a selection.
 *
 * **Device contacts are third-party PII** (docs/decisions/
 * 0006-contact-group-search-and-split-tag.md §1): they are read for display and
 * selection only, held in memory, never logged, never persisted and never sent
 * anywhere. The one exception is a number the user actually picks and then
 * saves a split or group with — that becomes a backend contact at save time
 * (`hooks/useDeviceContactResolver.js`), never at selection time.
 *
 * **Added people** (Project Owner, 2026-11-22): a search that names nobody
 * offers `Add "xyz"` — a person kept only in MyExpense, for the user's own
 * reference. Nothing is ever written to the phone's address book. Like a
 * picked number, it becomes a backend contact only when the split or group is
 * saved.
 */

/** Prefixes of a selection's local id, so it can never collide with a server UUID. */
const DEVICE_SELECTION_PREFIX = 'device:';
const NAME_SELECTION_PREFIX = 'name:';

/** `POST /contacts`' `@Size(max = 100)` on `name` (§6.2). */
export const MAX_CONTACT_NAME_LENGTH = 100;

const NUMBER_QUERY_PATTERN = /^[\d\s+\-()]+$/;

/**
 * @param {string | null | undefined} name
 * @returns {string} Trimmed, single-spaced, lower-cased — what "the same name" means.
 */
export function toNameKey(name) {
  return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

/**
 * @param {object} raw A `react-native-contacts` `Contact`.
 * @returns {string}
 */
function displayNameOf(raw) {
  if (typeof raw.displayName === 'string' && raw.displayName.trim()) {
    return raw.displayName.trim();
  }
  const parts = [raw.givenName, raw.middleName, raw.familyName]
    .filter((part) => typeof part === 'string' && part.trim())
    .map((part) => part.trim());
  if (parts.length > 0) {
    return parts.join(' ');
  }
  return typeof raw.company === 'string' ? raw.company.trim() : '';
}

/**
 * One device contact in the shape the pickers render.
 *
 * Numbers are normalized to E.164 and **de-duplicated per contact**: the same
 * number stored twice (`98765 43210` as Mobile and `+919876543210` as Home) is
 * one entry. Numbers that cannot be normalized are dropped from `phones` and
 * counted in `unusablePhoneCount`, so the row can say why it is not selectable.
 *
 * @param {object} raw A `react-native-contacts` `Contact`.
 * @returns {{ recordID: string, name: string, initials: string,
 *   thumbnailUri: string | null,
 *   phones: Array<{ e164: string, display: string, label: string }>,
 *   unusablePhoneCount: number } | null} null for an entry with neither a name
 *   nor a number — there is nothing to show for it.
 */
export function normalizeDeviceContact(raw) {
  if (!raw || typeof raw.recordID !== 'string') {
    return null;
  }

  const phones = [];
  const seen = new Set();
  let unusablePhoneCount = 0;
  (Array.isArray(raw.phoneNumbers) ? raw.phoneNumbers : []).forEach((entry) => {
    const display = typeof entry?.number === 'string' ? entry.number.trim() : '';
    if (!display) {
      return;
    }
    const e164 = toE164(display);
    if (!e164) {
      unusablePhoneCount += 1;
      return;
    }
    if (seen.has(e164)) {
      return;
    }
    seen.add(e164);
    phones.push({ e164, display, label: typeof entry.label === 'string' ? entry.label : '' });
  });

  const name = displayNameOf(raw) || phones[0]?.display || '';
  if (!name) {
    return null;
  }

  return {
    recordID: raw.recordID,
    name,
    initials: getInitialsFromName(name),
    thumbnailUri: raw.hasThumbnail && raw.thumbnailPath ? raw.thumbnailPath : null,
    phones,
    unusablePhoneCount,
  };
}

/**
 * @param {object[]} rawContacts
 * @returns {object[]} Normalized, sorted by name.
 */
export function normalizeDeviceContacts(rawContacts) {
  return (Array.isArray(rawContacts) ? rawContacts : [])
    .map(normalizeDeviceContact)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Live search by name (case-insensitive substring) or by phone number.
 *
 * A query made only of digits and phone punctuation (`+`, spaces, `-`, `()`)
 * also matches by number, digits against digits, so `98765`, `+91 98765` and
 * `098765` all find `+919876543210`.
 *
 * @param {object[]} contacts Normalized device contacts.
 * @param {string} query
 * @returns {object[]} Every contact when the trimmed query is empty.
 */
export function filterDeviceContacts(contacts, query) {
  const list = contacts ?? [];
  const trimmed = (query ?? '').trim();
  if (!trimmed) {
    return list;
  }
  const lowered = trimmed.toLowerCase();
  const isNumberQuery = NUMBER_QUERY_PATTERN.test(trimmed);
  // A typed trunk '0' is not part of the stored E.164 digits.
  const queryDigits = digitsOf(trimmed).replace(/^0+/, '');

  return list.filter((contact) => {
    if (contact.name.toLowerCase().includes(lowered)) {
      return true;
    }
    if (!isNumberQuery || !queryDigits) {
      return false;
    }
    return contact.phones.some(
      (phone) => digitsOf(phone.e164).includes(queryDigits) || digitsOf(phone.display).includes(queryDigits),
    );
  });
}

/**
 * The local id of the selection for one number. Keyed by the number, not the
 * device record, so the same person stored twice on the device is still one
 * selection.
 *
 * @param {string} e164
 * @returns {string}
 */
export function getDeviceSelectionId(e164) {
  return `${DEVICE_SELECTION_PREFIX}${e164}`;
}

/**
 * @param {{ id?: string } | null | undefined} contact
 * @returns {boolean} whether this selection is still local — a picked device
 *   number or an added person — awaiting a backend contact id at save.
 */
export function isUnsavedSelection(contact) {
  return (
    typeof contact?.id === 'string' &&
    (contact.id.startsWith(DEVICE_SELECTION_PREFIX) || contact.id.startsWith(NAME_SELECTION_PREFIX))
  );
}

/**
 * Split participants with every device selection id swapped for its resolved
 * backend contact id. `participantId` is left alone on purpose: the split
 * configuration (amounts, payers) is keyed by it, and the request builder reads
 * the contact id only through `participantContactId`.
 *
 * @param {object[] | null} participants
 * @param {Map<string, string>} contactIdBySelectionId
 * @returns {object[] | null}
 */
export function withResolvedContactIds(participants, contactIdBySelectionId) {
  if (!Array.isArray(participants)) {
    return participants;
  }
  return participants.map((participant) =>
    contactIdBySelectionId.has(participant.participantContactId)
      ? { ...participant, participantContactId: contactIdBySelectionId.get(participant.participantContactId) }
      : participant,
  );
}

/**
 * A picked device number, in the contact shape the split and group forms
 * already consume (`id`, `name`, `initials`, `phone`, `linkedUserId`).
 *
 * `id` is local (`device:+91…`). It never reaches the server: the form swaps it
 * for a backend contact id at save time.
 *
 * @param {object} contact Normalized device contact.
 * @param {{ e164: string }} phone One of `contact.phones`.
 * @returns {object}
 */
export function toDeviceSelection(contact, phone) {
  return {
    id: getDeviceSelectionId(phone.e164),
    name: contact.name,
    initials: contact.initials,
    phone: phone.e164,
    thumbnailUri: contact.thumbnailUri,
    linkedUserId: null,
  };
}

/**
 * `contacts` without the numbers already selected; a contact whose every
 * number is selected disappears, so the picker never offers someone who is
 * already a chip. Contacts with no usable number are kept (they render as
 * unselectable, which is the honest answer to "where is X?").
 *
 * @param {object[]} contacts Normalized device contacts.
 * @param {Array<{ id: string }>} selections
 * @returns {object[]}
 */
export function excludeSelectedNumbers(contacts, selections) {
  const selectedIds = new Set((selections ?? []).map((selection) => selection.id));
  if (selectedIds.size === 0) {
    return contacts ?? [];
  }
  return (contacts ?? []).reduce((kept, contact) => {
    if (contact.phones.length === 0) {
      kept.push(contact);
      return kept;
    }
    const phones = contact.phones.filter((phone) => !selectedIds.has(getDeviceSelectionId(phone.e164)));
    if (phones.length > 0) {
      kept.push(phones.length === contact.phones.length ? contact : { ...contact, phones });
    }
    return kept;
  }, []);
}

/**
 * Saved MyExpense contacts that are NOT in the phone's address book, whose
 * name (or, for a number search, phone) matches a non-empty search, minus the
 * selected ones. They are not on the phone, so this is the only place a later
 * search can find them:
 *
 * - people added earlier with `Add "xyz"` and no number;
 * - people added with a number (`Add "98765…"`) that the phone does not hold.
 *   Until 2026-11-29 these were skipped here while still blocking the Add
 *   option for their number (`getAddPersonOption`), so searching that number
 *   showed nothing at all (Project Owner device report).
 *
 * @param {object[]} backendContacts `ContactResponse[]` (§6.1).
 * @param {string} query
 * @param {Array<{ id: string }>} [selections]
 * @param {object[]} [deviceContacts] The whole normalized address book; a
 *   saved contact whose number is on the phone is shown as that device row.
 * @returns {object[]}
 */
export function filterAddedPeople(backendContacts, query, selections, deviceContacts = []) {
  const key = toNameKey(query);
  if (!key) {
    return [];
  }
  const isNumberQuery = NUMBER_QUERY_PATTERN.test(key);
  const queryDigits = isNumberQuery ? digitsOf(key) : '';
  const queryE164 = isNumberQuery ? toE164(key) : null;
  const onDevice = new Set();
  (deviceContacts ?? []).forEach((contact) => contact.phones.forEach((entry) => onDevice.add(entry.e164)));
  const selectedIds = new Set((selections ?? []).map((selection) => selection.id));

  return (backendContacts ?? []).filter((contact) => {
    if (selectedIds.has(contact.id) || selectedIds.has(`${NAME_SELECTION_PREFIX}${toNameKey(contact.name)}`)) {
      return false;
    }
    const phone = contact.phone ? toE164(contact.phone) : null;
    if (phone && (onDevice.has(phone) || selectedIds.has(getDeviceSelectionId(phone)))) {
      return false;
    }
    if (toNameKey(contact.name).includes(key)) {
      return true;
    }
    return Boolean(
      phone && isNumberQuery && (phone === queryE164 || (queryDigits.length >= 3 && digitsOf(phone).includes(queryDigits))),
    );
  });
}

/**
 * The `Add "xyz"` option for a search, or null when it should not be offered.
 *
 * - A number query (`98765 43210`) adds a person with that number as both
 *   name and phone; it needs to normalize to E.164 (`utils/phoneNumbers.js`).
 * - Any other query adds a name-only person (at most 100 characters).
 *
 * Not offered when somebody already has exactly that name (device contact or
 * added person) or that number (device contact or saved contact) — the user
 * should pick them, not create a second them.
 *
 * @param {{ query: string, deviceContacts: object[], backendContacts: object[] }} args
 *   `deviceContacts` is the whole normalized address book, not a filtered view.
 * @returns {{ name: string, phone: string | null } | null}
 */
export function getAddPersonOption({ query, deviceContacts, backendContacts }) {
  const name = (query ?? '').trim().replace(/\s+/g, ' ');
  if (!name) {
    return null;
  }

  if (NUMBER_QUERY_PATTERN.test(name)) {
    const phone = toE164(name);
    if (!phone) {
      return null;
    }
    const taken =
      (deviceContacts ?? []).some((contact) => contact.phones.some((entry) => entry.e164 === phone)) ||
      (backendContacts ?? []).some((contact) => toE164(contact.phone) === phone);
    return taken ? null : { name: phone, phone };
  }

  if (name.length > MAX_CONTACT_NAME_LENGTH) {
    return null;
  }
  const key = toNameKey(name);
  const taken =
    (deviceContacts ?? []).some((contact) => toNameKey(contact.name) === key) ||
    (backendContacts ?? []).some((contact) => !contact.phone && toNameKey(contact.name) === key);
  return taken ? null : { name, phone: null };
}

/**
 * An added person as a selection. With a number it is keyed like a picked
 * device number (so the two can never both be selected); without one, by the
 * name (so adding "xyz" twice is "already in this split").
 *
 * @param {{ name: string, phone: string | null }} option From `getAddPersonOption`.
 * @returns {object}
 */
export function toAddedPersonSelection(option) {
  return {
    id: option.phone
      ? getDeviceSelectionId(option.phone)
      : `${NAME_SELECTION_PREFIX}${toNameKey(option.name)}`,
    name: option.name,
    initials: getInitialsFromName(option.name),
    phone: option.phone,
    thumbnailUri: null,
    linkedUserId: null,
  };
}

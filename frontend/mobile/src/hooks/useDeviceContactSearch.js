import { useMemo } from 'react';
import { useDeviceContacts } from './useDeviceContacts';
import { useContacts } from './useContacts';
import {
  excludeSelectedNumbers,
  filterAddedPeople,
  filterDeviceContacts,
  getAddPersonOption,
} from '../utils/deviceContacts';

/**
 * Most rows a picker renders at once. An address book can hold thousands of
 * entries and both pickers live inside a form's ScrollView, so the rest is
 * reached by searching ("Search to see N more"), the hint the CONTACT dropdown
 * already used.
 */
const MAX_VISIBLE_CONTACTS = 30;

/**
 * Everything a contact picker lists for a search:
 * - the device address book, searched (name or number) and capped;
 * - people added earlier with `Add "xyz"` (saved contacts with no phone), which
 *   are not on the phone, matched by name while searching;
 * - the `Add "xyz"` option itself, when nobody has exactly that name/number.
 *
 * The added-people list and the Add option work without contacts permission
 * too, so a user who refuses access can still split with someone.
 *
 * @param {{ enabled: boolean, query: string, excludeSelections?: object[] }} args
 *   `excludeSelections` drops already-selected people (the CONTACT field's
 *   rule); New Group passes nothing and shows checkboxes instead.
 * @returns {ReturnType<typeof useDeviceContacts> & {
 *   visibleContacts: object[],
 *   hiddenCount: number,
 *   matchCount: number,
 *   addedPeople: object[],
 *   addPersonOption: { name: string, phone: string | null } | null,
 * }}
 */
export function useDeviceContactSearch({ enabled, query, excludeSelections }) {
  const deviceContacts = useDeviceContacts(enabled);
  const { contacts } = deviceContacts;
  // Cache-first; the same list Save resolves against.
  const { contacts: backendContacts } = useContacts();

  const matches = useMemo(() => {
    const available = excludeSelections ? excludeSelectedNumbers(contacts, excludeSelections) : contacts;
    return filterDeviceContacts(available, query);
  }, [contacts, excludeSelections, query]);

  const addedPeople = useMemo(
    () => filterAddedPeople(backendContacts, query, excludeSelections, contacts),
    [backendContacts, query, excludeSelections, contacts],
  );

  const addPersonOption = useMemo(
    () => getAddPersonOption({ query, deviceContacts: contacts, backendContacts }),
    [query, contacts, backendContacts],
  );

  return {
    ...deviceContacts,
    visibleContacts: matches.slice(0, MAX_VISIBLE_CONTACTS),
    hiddenCount: Math.max(0, matches.length - MAX_VISIBLE_CONTACTS),
    matchCount: matches.length,
    addedPeople,
    addPersonOption,
  };
}

import React from 'react';
import Avatar from './Avatar';
import ListItem from './ListItem';
import Checkbox from './Checkbox';

/**
 * The picker rows for people who live only in MyExpense, not in the phone's
 * address book (Project Owner, 2026-11-22):
 * - people added earlier, found by a search (`addedPeople`);
 * - the `Add "xyz"` row for the current search (`addPersonOption`). Picking it
 *   writes nothing to the phone, and nothing to the server until Save.
 *
 * @param {{
 *   addedPeople: object[],
 *   addPersonOption: { name: string, phone: string | null } | null,
 *   onSelectAddedPerson: (contact: object) => void,
 *   onAddPerson: (option: { name: string, phone: string | null }) => void,
 *   isSelected?: (id: string) => boolean,
 *   addPersonSelectionId?: string | null,
 *   showCheckbox?: boolean,
 * }} props With `showCheckbox`, `isSelected` decides each checkbox;
 *   `addPersonSelectionId` is the id the Add row's selection would have.
 */
function AddedPersonRows({
  addedPeople,
  addPersonOption,
  onSelectAddedPerson,
  onAddPerson,
  isSelected,
  addPersonSelectionId = null,
  showCheckbox = false,
}) {
  return (
    <>
      {addedPeople.map((contact) => (
        <ListItem
          key={contact.id}
          leading={<Avatar initials={contact.initials} size="small" />}
          title={contact.name}
          subtitle={contact.phone ? `${contact.phone} · Saved in MyExpense` : 'Saved in MyExpense'}
          onPress={() => onSelectAddedPerson(contact)}
          trailing={showCheckbox ? <Checkbox checked={Boolean(isSelected?.(contact.id))} /> : undefined}
        />
      ))}
      {addPersonOption ? (
        <ListItem
          leading={<Avatar initials="+" size="small" />}
          title={`Add "${addPersonOption.name}"`}
          subtitle="Saved in MyExpense only, not to your phone"
          onPress={() => onAddPerson(addPersonOption)}
          trailing={
            showCheckbox ? (
              <Checkbox checked={Boolean(addPersonSelectionId && isSelected?.(addPersonSelectionId))} />
            ) : undefined
          }
        />
      ) : null}
    </>
  );
}

export default AddedPersonRows;

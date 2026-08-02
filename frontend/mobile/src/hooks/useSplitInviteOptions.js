import { useCallback, useEffect, useMemo, useState } from 'react';
import * as contactsApi from '../api/contactsApi';
import { useIsOnline } from './useSyncStatus';
import { toE164 } from '../utils/phoneNumbers';

/** `GET /contacts/invite-eligibility` accepts at most this many numbers. */
const MAX_PHONES_PER_REQUEST = 20;

/**
 * The split screen's "Invite to MyExpense" option (ruling 2026-12-01,
 * docs/decisions/0033-email-and-phone-otp-verification.md amendment 1).
 *
 * A selected person who is not on MyExpense gets an invite option, ticked by
 * default. It is NOT shown when the number belongs to a verified account, or
 * when an invite went to that number in the last 30 days (from anyone) — the
 * server answers both through `GET /contacts/invite-eligibility`. Offline or
 * before that answer arrives, nothing is shown: an option that may be wrong is
 * worse than none.
 *
 * The invites go out only after the split is saved (`sendChosenInvites`), one
 * `POST /contacts/{id}/invite` each, best-effort: a failed invite never fails
 * the split. The server re-checks the 30-day window, so a stale answer here
 * cannot send a second invite.
 *
 * @param {object[]} selectedContacts the split's selected people
 */
export function useSplitInviteOptions(selectedContacts) {
  const isOnline = useIsOnline();
  const [statusByPhone, setStatusByPhone] = useState({});
  const [declinedIds, setDeclinedIds] = useState(() => new Set());

  // People with a number who are not already linked to an account.
  const candidates = useMemo(
    () =>
      (selectedContacts ?? [])
        .filter((contact) => !contact.linkedUserId)
        .map((contact) => ({ id: contact.id, name: contact.name, phone: toE164(contact.phone) }))
        .filter((contact) => contact.phone),
    [selectedContacts],
  );

  const unknownPhones = useMemo(
    () =>
      [...new Set(candidates.map((contact) => contact.phone))]
        .filter((phone) => !(phone in statusByPhone))
        .slice(0, MAX_PHONES_PER_REQUEST),
    [candidates, statusByPhone],
  );
  const unknownKey = unknownPhones.join(',');

  useEffect(() => {
    if (!isOnline || unknownPhones.length === 0) {
      return undefined;
    }
    let isCurrent = true;
    contactsApi
      .getInviteEligibility(unknownPhones)
      .then((answers) => {
        if (!isCurrent || !Array.isArray(answers)) {
          return;
        }
        setStatusByPhone((previous) => {
          const next = { ...previous };
          answers.forEach((answer) => {
            next[answer.phone] = answer.status;
          });
          return next;
        });
      })
      .catch(() => {
        // No answer, no option. The split itself is unaffected.
      });
    return () => {
      isCurrent = false;
    };
    // unknownKey stands for unknownPhones' contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, unknownKey]);

  const invitable = useMemo(
    () => candidates.filter((contact) => statusByPhone[contact.phone] === 'eligible'),
    [candidates, statusByPhone],
  );

  const isInviteChosen = useCallback((selectionId) => !declinedIds.has(selectionId), [declinedIds]);

  const toggleInvite = useCallback((selectionId) => {
    setDeclinedIds((previous) => {
      const next = new Set(previous);
      if (next.has(selectionId)) {
        next.delete(selectionId);
      } else {
        next.add(selectionId);
      }
      return next;
    });
  }, []);

  /**
   * After a successful save: invite every chosen person. Never throws.
   *
   * @param {Map<string, string>} contactIdBySelectionId device selection -> contact id
   */
  const sendChosenInvites = useCallback(
    async (contactIdBySelectionId) => {
      if (!isOnline) {
        return;
      }
      const chosen = invitable.filter((contact) => !declinedIds.has(contact.id));
      for (const contact of chosen) {
        const contactId = contactIdBySelectionId.get(contact.id) ?? contact.id;
        try {
          await contactsApi.sendContactInvite(contactId);
        } catch (error) {
          // Best-effort: the split is already saved.
        }
      }
    },
    [isOnline, invitable, declinedIds],
  );

  return { invitable, isInviteChosen, toggleInvite, sendChosenInvites };
}

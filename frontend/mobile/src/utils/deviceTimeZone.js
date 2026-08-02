/**
 * The device's IANA time zone (e.g. 'Asia/Kolkata'), or `null` when the
 * runtime cannot say — every server endpoint that takes a zone then uses UTC.
 *
 * Used for the split feed's `timeZone` query parameter (a settlement's date
 * is the user's calendar day, ADR 0028 §7.1) and for reporting the zone on the
 * profile (`PATCH /users/me` `timeZone`, V26), so the server stamps
 * server-written wall-clock values such as split share transactions in the
 * user's own zone.
 *
 * @returns {string | null}
 */
export function getDeviceTimeZone() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone.length > 0 ? zone : null;
  } catch {
    return null;
  }
}

// Pin the device timezone so the UTC -> local conversion is asserted with real
// values rather than re-derived from the same Date getters under test.
process.env.TZ = 'Asia/Kolkata';

const {
  getLocalDateTimeParts,
  getEventTimestampLabel,
  formatDateTimeLabel,
} = require('../dateDisplay');

describe('getLocalDateTimeParts', () => {
  it('converts a UTC instant to the device timezone, crossing midnight', () => {
    // 19:30 UTC on 30 Nov is 01:00 IST on 1 Dec.
    expect(getLocalDateTimeParts('2026-11-30T19:30:00Z')).toEqual({ date: '2026-12-01', time: '01:00' });
  });

  it('honours an explicit offset on the instant', () => {
    expect(getLocalDateTimeParts('2026-11-30T10:00:00+00:00')).toEqual({ date: '2026-11-30', time: '15:30' });
  });

  it('returns null for missing or unparseable input', () => {
    expect(getLocalDateTimeParts(null)).toBeNull();
    expect(getLocalDateTimeParts(undefined)).toBeNull();
    expect(getLocalDateTimeParts('not-a-date')).toBeNull();
  });
});

describe('getEventTimestampLabel', () => {
  it('renders createdAt in local time, ignoring the UTC date/time pair', () => {
    const label = getEventTimestampLabel('2026-01-05T09:15:00Z', '2026-01-05', '09:15');
    expect(label).toBe('5 Jan 2026 • 2:45 PM');
  });

  it('falls back to the pair when createdAt is absent (device-minted entry)', () => {
    expect(getEventTimestampLabel(null, '2026-01-05', '09:15')).toBe('5 Jan 2026 • 9:15 AM');
  });
});

describe('formatDateTimeLabel', () => {
  it('still formats an instant in local time', () => {
    expect(formatDateTimeLabel('2026-08-13T09:15:00Z')).toBe('13 Aug 2026, 2:45 PM');
  });
});

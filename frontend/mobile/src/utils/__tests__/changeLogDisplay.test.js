import { describeChangeHeadline, describeChangeLines } from '../changeLogDisplay';

describe('restore entries (ADR 0031)', () => {
  const restored = {
    entityType: 'transaction',
    operation: 'restore',
    outcome: 'applied',
    changes: [
      { field: 'deletedAt', before: '2026-11-28T10:00:00Z', after: null },
      { field: 'title', before: null, after: 'Lunch' },
    ],
  };

  it('reads "Restored"', () => {
    expect(describeChangeHeadline(restored)).toBe('Restored');
  });

  it('lists the restored values like a create and hides deletedAt', () => {
    const lines = describeChangeLines(restored, '₹');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Lunch');
    expect(lines[0]).not.toContain('→');
  });
});

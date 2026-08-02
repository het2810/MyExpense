/**
 * Device-contact picking — phone normalization (+91 default, Project Owner
 * 2026-11-12), address-book shaping, search, selection and the save-time id
 * swap.
 */
import { toE164 } from '../phoneNumbers';
import {
  excludeSelectedNumbers,
  filterDeviceContacts,
  getDeviceSelectionId,
  isUnsavedSelection,
  filterAddedPeople,
  getAddPersonOption,
  toAddedPersonSelection,
  normalizeDeviceContact,
  normalizeDeviceContacts,
  toDeviceSelection,
  withResolvedContactIds,
} from '../deviceContacts';
import { getContactAddRejection } from '../contactSelection';

function raw(overrides) {
  return {
    recordID: 'r1',
    displayName: 'Raj Mehta',
    givenName: 'Raj',
    familyName: 'Mehta',
    phoneNumbers: [],
    hasThumbnail: false,
    thumbnailPath: '',
    ...overrides,
  };
}

describe('toE164', () => {
  it.each([
    ['+91 98765 43210', '+919876543210'],
    ['98765-43210', '+919876543210'],
    ['098765 43210', '+919876543210'],
    ['0091 9876543210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['(+1) 415-555-0100', '+14155550100'],
  ])('%s -> %s', (input, expected) => {
    expect(toE164(input)).toBe(expected);
  });

  it.each([[''], ['   '], ['123'], ['*121#'], [null], ['+0123456789']])(
    'rejects %p',
    (input) => {
      expect(toE164(input)).toBeNull();
    },
  );
});

describe('normalizeDeviceContact', () => {
  it('collapses the same number stored twice into one entry', () => {
    const contact = normalizeDeviceContact(
      raw({
        phoneNumbers: [
          { label: 'mobile', number: '98765 43210' },
          { label: 'home', number: '+919876543210' },
          { label: 'work', number: '022 2345 6789' },
        ],
      }),
    );
    expect(contact.phones.map((phone) => phone.e164)).toEqual(['+919876543210', '+912223456789']);
    expect(contact.phones[0]).toEqual({ e164: '+919876543210', display: '98765 43210', label: 'mobile' });
    expect(contact.initials).toBe('RM');
  });

  it('keeps a contact without numbers, unselectable, and counts unusable ones', () => {
    expect(normalizeDeviceContact(raw({})).phones).toEqual([]);
    const odd = normalizeDeviceContact(raw({ phoneNumbers: [{ label: 'x', number: '*121#' }] }));
    expect(odd.phones).toEqual([]);
    expect(odd.unusablePhoneCount).toBe(1);
  });

  it('falls back to name parts, then the number, and drops an empty entry', () => {
    expect(normalizeDeviceContact(raw({ displayName: null })).name).toBe('Raj Mehta');
    const numberOnly = normalizeDeviceContact(
      raw({ displayName: '', givenName: '', familyName: '', phoneNumbers: [{ label: '', number: '9876543210' }] }),
    );
    expect(numberOnly.name).toBe('9876543210');
    expect(normalizeDeviceContact(raw({ displayName: '', givenName: '', familyName: '' }))).toBeNull();
  });

  it('uses the photo only when the device has one', () => {
    expect(normalizeDeviceContact(raw({})).thumbnailUri).toBeNull();
    expect(
      normalizeDeviceContact(raw({ hasThumbnail: true, thumbnailPath: 'content://photo/1' })).thumbnailUri,
    ).toBe('content://photo/1');
  });

  it('sorts the address book by name', () => {
    const list = normalizeDeviceContacts([
      raw({ recordID: 'b', displayName: 'Zoya' }),
      raw({ recordID: 'a', displayName: 'Amit' }),
      null,
    ]);
    expect(list.map((contact) => contact.name)).toEqual(['Amit', 'Zoya']);
  });
});

describe('filterDeviceContacts', () => {
  const contacts = normalizeDeviceContacts([
    raw({ recordID: 'raj', displayName: 'Raj Mehta', phoneNumbers: [{ label: '', number: '98765 43210' }] }),
    raw({ recordID: 'amit', displayName: 'Amit 2', phoneNumbers: [{ label: '', number: '+91 91234 56789' }] }),
  ]);

  it('matches name substrings, case-insensitively', () => {
    expect(filterDeviceContacts(contacts, ' MEH ').map((c) => c.recordID)).toEqual(['raj']);
  });

  it('matches numbers in any typed format', () => {
    for (const query of ['98765', '+91 98765', '098765', '4321']) {
      expect(filterDeviceContacts(contacts, query).map((c) => c.recordID)).toEqual(['raj']);
    }
  });

  it('returns everything for an empty query', () => {
    expect(filterDeviceContacts(contacts, '  ')).toHaveLength(2);
  });

  it('matches digits in a name as name text only', () => {
    expect(filterDeviceContacts(contacts, 'Amit 2').map((c) => c.recordID)).toEqual(['amit']);
  });
});

describe('selection', () => {
  const contact = normalizeDeviceContact(
    raw({
      phoneNumbers: [
        { label: 'mobile', number: '9876543210' },
        { label: 'work', number: '9123456789' },
      ],
    }),
  );
  const [mobile, work] = contact.phones;

  it('keys a selection by number, so it is local and never a server id', () => {
    const selection = toDeviceSelection(contact, mobile);
    expect(selection).toEqual({
      id: 'device:+919876543210',
      name: 'Raj Mehta',
      initials: 'RM',
      phone: '+919876543210',
      thumbnailUri: null,
      linkedUserId: null,
    });
    expect(isUnsavedSelection(selection)).toBe(true);
    expect(isUnsavedSelection({ id: '8f1c-uuid' })).toBe(false);
  });

  it('refuses the same number twice, even from another device entry', () => {
    const duplicate = normalizeDeviceContact(
      raw({ recordID: 'r2', displayName: 'Raj (old)', phoneNumbers: [{ label: '', number: '+919876543210' }] }),
    );
    const first = toDeviceSelection(contact, mobile);
    expect(getContactAddRejection(toDeviceSelection(duplicate, duplicate.phones[0]), [first])).toBe(
      'Raj (old) is already in this split.',
    );
  });

  it('hides selected numbers, and the contact once all are selected', () => {
    const one = [toDeviceSelection(contact, mobile)];
    expect(excludeSelectedNumbers([contact], one)[0].phones).toEqual([work]);
    const both = [...one, toDeviceSelection(contact, work)];
    expect(excludeSelectedNumbers([contact], both)).toEqual([]);
  });

  it('swaps resolved contact ids into participants, keeping participantId', () => {
    const participants = [
      { participantId: 'self', participantUserId: 'me', participantContactId: null },
      { participantId: `contact:${getDeviceSelectionId('+919876543210')}`, participantContactId: 'device:+919876543210' },
    ];
    const resolved = withResolvedContactIds(participants, new Map([['device:+919876543210', 'uuid-raj']]));
    expect(resolved[0]).toBe(participants[0]);
    expect(resolved[1]).toEqual({
      participantId: 'contact:device:+919876543210',
      participantContactId: 'uuid-raj',
    });
  });
});

describe('Add "xyz" — people kept only in MyExpense', () => {
  const deviceContacts = normalizeDeviceContacts([
    raw({ recordID: 'raj', displayName: 'Raj Mehta', phoneNumbers: [{ label: '', number: '98765 43210' }] }),
  ]);
  const backendContacts = [
    { id: 'uuid-xyz', name: 'Xyz', initials: 'X', phone: null },
    { id: 'uuid-raj', name: 'Raj Mehta', initials: 'RM', phone: '+919876543210' },
  ];

  it('offers a name-only person when nobody has that exact name', () => {
    expect(getAddPersonOption({ query: '  Raj  ', deviceContacts, backendContacts })).toEqual({
      name: 'Raj',
      phone: null,
    });
    expect(getAddPersonOption({ query: 'raj mehta', deviceContacts, backendContacts })).toBeNull();
    expect(getAddPersonOption({ query: 'XYZ', deviceContacts, backendContacts })).toBeNull();
    expect(getAddPersonOption({ query: '   ', deviceContacts, backendContacts })).toBeNull();
    expect(getAddPersonOption({ query: 'a'.repeat(101), deviceContacts, backendContacts })).toBeNull();
  });

  it('offers a typed number as a person with that phone, unless someone has it', () => {
    expect(getAddPersonOption({ query: '91234 56789', deviceContacts, backendContacts })).toEqual({
      name: '+919123456789',
      phone: '+919123456789',
    });
    expect(getAddPersonOption({ query: '098765 43210', deviceContacts, backendContacts })).toBeNull();
    expect(getAddPersonOption({ query: '123', deviceContacts, backendContacts })).toBeNull();
  });

  it('finds a saved contact whose number is NOT on the phone, by number or name (device report 2026-11-29)', () => {
    const saved = [...backendContacts, { id: 'uuid-new', name: '+91987654654', initials: '+', phone: '+91987654654' }];
    // Its number blocks the Add option...
    expect(getAddPersonOption({ query: '987654654', deviceContacts, backendContacts: saved })).toBeNull();
    // ...so the search must show the saved contact itself.
    expect(filterAddedPeople(saved, '987654654', [], deviceContacts).map((c) => c.id)).toEqual(['uuid-new']);
    expect(filterAddedPeople(saved, '98765', [], deviceContacts).map((c) => c.id)).toEqual(['uuid-new']);
    expect(filterAddedPeople(saved, '987654654', [{ id: 'device:+91987654654' }], deviceContacts)).toEqual([]);
  });

  it('keys added people so the same one cannot be picked twice', () => {
    const named = toAddedPersonSelection({ name: 'Xyz  Abc', phone: null });
    expect(named).toMatchObject({ id: 'name:xyz abc', initials: 'XA', phone: null });
    expect(isUnsavedSelection(named)).toBe(true);
    expect(toAddedPersonSelection({ name: '+919123456789', phone: '+919123456789' }).id).toBe(
      'device:+919123456789',
    );
    expect(getContactAddRejection(toAddedPersonSelection({ name: 'xyz abc', phone: null }), [named])).toBe(
      'xyz abc is already in this split.',
    );
  });

  it('finds earlier added people by name while searching, minus selected ones', () => {
    expect(filterAddedPeople(backendContacts, 'xy', []).map((c) => c.id)).toEqual(['uuid-xyz']);
    expect(filterAddedPeople(backendContacts, '', [])).toEqual([]);
    // Raj's saved number is on the phone, so the device row shows him instead.
    expect(filterAddedPeople(backendContacts, 'raj', [], deviceContacts)).toEqual([]);
    expect(filterAddedPeople(backendContacts, 'xy', [{ id: 'uuid-xyz' }])).toEqual([]);
    expect(filterAddedPeople(backendContacts, 'xy', [{ id: 'name:xyz' }])).toEqual([]);
  });
});

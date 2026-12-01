import { createdByOf, MAX_PEOPLE, parsePeople } from './view';

describe('parsePeople', () => {
  it('takes team members by id and anyone else by name', () => {
    expect(
      parsePeople({ people: [{ memberId: 'ada' }, { name: '  Jo at\n Example Solar ' }] })
    ).toEqual([{ memberId: 'ada' }, { name: 'Jo at Example Solar' }]);
  });

  it(`takes 1 to ${MAX_PEOPLE} people`, () => {
    const many = Array.from({ length: MAX_PEOPLE }, (_, i) => ({ name: `Person ${i}` }));
    expect(parsePeople({ people: many })).toHaveLength(MAX_PEOPLE);
    expect(parsePeople({ people: [...many, { name: 'One more' }] })).toBeNull();
    expect(parsePeople({ people: [] })).toBeNull();
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a list', [{ name: 'Jo' }]],
    ['no people', {}],
    ['people that is not a list', { people: { name: 'Jo' } }],
    ['an extra field', { people: [{ name: 'Jo' }], ask: 'please' }],
    ['a person that is a string', { people: ['Jo'] }],
    ['a person with both', { people: [{ memberId: 'ada', name: 'Ada' }] }],
    ['a person with neither', { people: [{}] }],
    ['a person with an extra field', { people: [{ name: 'Jo', due: '2026-12-25' }] }],
    ['a name that is not a string', { people: [{ name: 42 }] }],
    ['an empty name', { people: [{ name: ' \n ' }] }],
    ['a name over 80 characters', { people: [{ name: 'x'.repeat(81) }] }],
    ['a member id that is not a string', { people: [{ memberId: 7 }] }],
    ['an empty member id', { people: [{ memberId: '' }] }],
    ['a member id that is too long', { people: [{ memberId: 'a'.repeat(65) }] }],
  ])('refuses %s', (_, body) => {
    expect(parsePeople(body)).toBeNull();
  });
});

describe('createdByOf', () => {
  it('is the admin email, "agent" for a service token, or "admin" when auth is off', () => {
    expect(createdByOf({ email: 'tim@example.com', serviceToken: false, sub: 's' })).toBe(
      'tim@example.com'
    );
    expect(createdByOf({ email: null, serviceToken: true, sub: 'client-id' })).toBe('agent');
    expect(createdByOf(null)).toBe('admin');
  });
});

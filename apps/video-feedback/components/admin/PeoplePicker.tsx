'use client';

import { Avatar, Combobox, Group, Pill, PillsInput, Text, useCombobox } from '@mantine/core';
import { type KeyboardEvent, useEffect, useState } from 'react';
import { cleanName, MAX_NAME_LENGTH, nameKey } from '@/lib/shares/names';
import { T } from '@/lib/testids';
import type { PeopleView } from './sharing';

/** Someone picked in the Add people box, not shared with yet. */
export type Chip = { memberId: string; name: string } | { memberId: null; name: string };

export interface PeoplePickerProps {
  people: PeopleView;
  chips: Chip[];
  onChange: (chips: Chip[]) => void;
  /** Team members who already have a link: not suggested again. */
  sharedMemberIds: ReadonlySet<string>;
  /** People outside the team who already have a link, by nameKey: not suggested again. */
  sharedNames: ReadonlySet<string>;
  disabled?: boolean;
}

/** Earlier outside names suggested at once. */
const MAX_OTHER_OPTIONS = 6;

const chipKey = (chip: Chip) =>
  chip.memberId !== null ? `member:${chip.memberId}` : `name:${nameKey(chip.name)}`;

/**
 * The team member typed in full: their id, full name, or a first name nobody else on the team
 * has. Null otherwise. The same rules as the server's matchMember, without emails, which never
 * reach the browser.
 */
export function exactMember(
  team: PeopleView['team'],
  text: string
): PeopleView['team'][number] | null {
  const q = nameKey(text);
  if (q === '') return null;
  const tests: ((m: PeopleView['team'][number]) => boolean)[] = [
    (m) => m.id === q,
    (m) => nameKey(m.name) === q,
    (m) => nameKey(m.name).split(' ')[0] === q,
  ];
  for (const test of tests) {
    const found = team.filter(test);
    if (found.length === 1) return found[0];
    if (found.length > 1) return null;
  }
  return null;
}

/**
 * "Add people", like Google's share box: type to see the team first, then people shared with
 * before; pick one, or press Enter on a name that is nobody's to add someone outside the team
 * with exactly that name. Backspace in the empty box takes the last one off.
 */
export function PeoplePicker({
  people,
  chips,
  onChange,
  sharedMemberIds,
  sharedNames,
  disabled = false,
}: PeoplePickerProps) {
  const [search, setSearch] = useState('');
  const combobox = useCombobox({
    onDropdownClose: () => combobox.resetSelectedOption(),
  });

  const chosen = new Set(chips.map(chipKey));
  const q = nameKey(search);
  const teamNames = new Set(people.team.map((m) => nameKey(m.name)));

  const teamOptions = people.team.filter(
    (m) =>
      !chosen.has(`member:${m.id}`) &&
      !sharedMemberIds.has(m.id) &&
      (q === '' || nameKey(m.name).includes(q) || m.id.includes(q))
  );
  const otherOptions = people.others
    .filter((name) => {
      const key = nameKey(name);
      return (
        key !== '' &&
        !teamNames.has(key) &&
        !chosen.has(`name:${key}`) &&
        !sharedNames.has(key) &&
        (q === '' || key.includes(q))
      );
    })
    .slice(0, MAX_OTHER_OPTIONS);

  // Typed text that names nobody yet becomes someone outside the team. A team member typed in
  // full, or a name already on the list, never does.
  const typed = cleanName(search).slice(0, MAX_NAME_LENGTH);
  const namesSomeone =
    exactMember(people.team, typed) !== null ||
    people.others.some((name) => nameKey(name) === q) ||
    chosen.has(`name:${q}`) ||
    sharedNames.has(q);
  const addable = typed !== '' && !namesSomeone ? typed : null;
  // Typed in full, someone who has a link already: said in the list, rather than nothing
  // happening on Enter.
  const typedMember = exactMember(people.team, typed);
  const alreadyShared =
    typedMember !== null && sharedMemberIds.has(typedMember.id)
      ? typedMember.name
      : q !== '' && sharedNames.has(q)
        ? typed
        : null;

  // While typing, the first suggestion is the one Enter picks, as in Google's share box. With
  // nothing typed, Enter picks nothing: a second Enter after adding someone must not add more.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs whenever the text changes.
  useEffect(() => {
    if (search.trim() === '') combobox.resetSelectedOption();
    else combobox.selectFirstOption();
  }, [search]);

  function add(chip: Chip) {
    if (!chosen.has(chipKey(chip))) onChange([...chips, chip]);
    setSearch('');
    // Left open, the list would sit over Share, and a click meant for it would add someone
    // else. Typing opens it again.
    combobox.closeDropdown();
  }

  function onOptionSubmit(value: string) {
    const colon = value.indexOf(':');
    const kind = value.slice(0, colon);
    const rest = value.slice(colon + 1);
    if (kind === 'member') {
      const member = people.team.find((m) => m.id === rest);
      if (member) add({ memberId: member.id, name: member.name });
    } else if (kind === 'other') {
      add({ memberId: null, name: rest });
    } else if (kind === 'add' && addable !== null) {
      add({ memberId: null, name: addable });
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && search === '' && chips.length > 0) {
      event.preventDefault();
      onChange(chips.slice(0, -1));
      return;
    }
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    // A highlighted suggestion is picked by the combobox itself.
    if (combobox.dropdownOpened && combobox.getSelectedOptionIndex() !== -1) return;
    event.preventDefault();
    const member = typedMember;
    if (member !== null) {
      if (!sharedMemberIds.has(member.id)) add({ memberId: member.id, name: member.name });
      // Has a link already: the list says so, and the text stays for them to read it against.
      else combobox.openDropdown();
    } else if (addable !== null) {
      add({ memberId: null, name: addable });
    }
  }

  const hasOptions =
    teamOptions.length + otherOptions.length > 0 || addable !== null || alreadyShared !== null;

  return (
    <Combobox store={combobox} onOptionSubmit={onOptionSubmit}>
      <Combobox.DropdownTarget>
        <PillsInput label="Add people" onClick={() => combobox.openDropdown()} disabled={disabled}>
          <Pill.Group>
            {chips.map((chip) => (
              <Pill
                key={chipKey(chip)}
                withRemoveButton
                onRemove={() => onChange(chips.filter((c) => chipKey(c) !== chipKey(chip)))}
                removeButtonProps={{ 'aria-label': `Take ${chip.name} off` }}
                bg={chip.memberId !== null ? 'var(--mantine-color-blue-light)' : undefined}
                title={chip.memberId !== null ? 'On the team' : 'Outside the team'}
                data-testid={T.adminShareChip}
              >
                {chip.name}
                {chip.memberId === null && (
                  <Text span size="xs" c="dimmed">
                    {' '}
                    outside
                  </Text>
                )}
              </Pill>
            ))}
            <Combobox.EventsTarget>
              <PillsInput.Field
                value={search}
                placeholder={chips.length === 0 ? 'A name from the team, or anyone' : undefined}
                aria-label="Add people"
                onFocus={() => combobox.openDropdown()}
                onBlur={() => combobox.closeDropdown()}
                onChange={(event) => {
                  combobox.openDropdown();
                  setSearch(event.currentTarget.value);
                }}
                onKeyDown={onKeyDown}
                data-testid={T.adminShareInput}
              />
            </Combobox.EventsTarget>
          </Pill.Group>
        </PillsInput>
      </Combobox.DropdownTarget>

      <Combobox.Dropdown hidden={!hasOptions}>
        <Combobox.Options>
          {teamOptions.length > 0 && (
            <Combobox.Group label="Team">
              {teamOptions.map((m) => (
                <Combobox.Option
                  key={m.id}
                  value={`member:${m.id}`}
                  data-testid={T.adminShareOption}
                >
                  <Group gap="xs" wrap="nowrap">
                    <Avatar name={m.name} color="initials" size="sm" />
                    <Text size="sm">{m.name}</Text>
                  </Group>
                </Combobox.Option>
              ))}
            </Combobox.Group>
          )}
          {otherOptions.length > 0 && (
            <Combobox.Group label="Shared with before">
              {otherOptions.map((name) => (
                <Combobox.Option
                  key={name}
                  value={`other:${name}`}
                  data-testid={T.adminShareOption}
                >
                  <Group gap="xs" wrap="nowrap">
                    <Avatar name={name} color="initials" size="sm" />
                    <Text size="sm">{name}</Text>
                  </Group>
                </Combobox.Option>
              ))}
            </Combobox.Group>
          )}
          {alreadyShared !== null && (
            <Combobox.Empty data-testid={T.adminShareAlready}>
              {alreadyShared} has a link already, under People with access.
            </Combobox.Empty>
          )}
          {addable !== null && (
            <Combobox.Option value="add:" data-testid={T.adminShareOption}>
              <Text size="sm">
                Add &ldquo;{addable}&rdquo;{' '}
                <Text span size="sm" c="dimmed">
                  from outside the team
                </Text>
              </Text>
            </Combobox.Option>
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}

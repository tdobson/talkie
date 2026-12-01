'use client';

import { Button, Stack, Text, TextInput } from '@mantine/core';
import { type FormEvent, useEffect, useState } from 'react';
import { isPhone } from '@/lib/review/device';
import { copy } from '@/lib/review/copy';
import { firstName } from '@/lib/shares/names';
import { T } from '@/lib/testids';
import classes from '../review.module.css';
import { ScreenCard } from '../ScreenCard';

/** Longest name the server accepts. */
const MAX_NAME_LENGTH = 80;

interface WelcomeProps {
  title: string;
  /** The version a new session gets. Shown when there is more than one. */
  version?: number;
  /** Poster of the film about to be reviewed. Only a Talkie version has one. */
  posterUrl?: string;
  /** The name this browser remembers. With one, Start needs no typing; "Not you?" changes it. */
  knownName?: string;
  /**
   * `knownName` is the name a personal link was made for, not one this browser remembers: they
   * are greeted with a hello, as they may never have been here before.
   */
  personal?: boolean;
  /**
   * On a personal link back on a newer version: the last version they finished. Their notes on
   * it are beside the film once they start.
   */
  lastWatched?: number;
  onSubmit: (name: string) => void;
}

export function Welcome({
  title,
  version = 1,
  posterUrl,
  knownName = '',
  personal = false,
  lastWatched,
  onSubmit,
}: WelcomeProps) {
  const [name, setName] = useState('');
  const [changing, setChanging] = useState(false);
  // Known only in the browser, after the first render.
  const [phone, setPhone] = useState(false);
  useEffect(() => setPhone(isPhone()), []);
  const known = knownName.trim();
  // A personal link greets them by first name: "Hi Ada.", not the whole name it was shared under.
  const greet = firstName(known);
  const ask = known === '' || changing;
  const trimmed = ask ? name.trim() : known;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (trimmed !== '') onSubmit(trimmed);
  };

  return (
    <ScreenCard testId={T.welcome} heading={copy.pageTitle(title)}>
      {version > 1 && (
        <Text c="gray.7" size="sm" data-testid={T.versionLabel}>
          {copy.version(version)}
        </Text>
      )}
      {/* Decorative: the heading names the film. A plain img, as the poster is a private file. */}
      {posterUrl !== undefined && <img src={posterUrl} alt="" className={classes.poster} />}
      <Text className={classes.lead} fw={600}>
        {copy.welcome.thanks}
      </Text>
      <Text className={classes.lead}>{copy.welcome.para1}</Text>
      <Text className={classes.lead}>{copy.welcome.para2}</Text>
      {phone && (
        <Text c="gray.7" size="sm" data-testid={T.phoneHint}>
          {copy.welcome.phoneHint}
        </Text>
      )}
      {/* Not theirs to see once someone else has said who they are. */}
      {lastWatched !== undefined && !changing && (
        <Text className={classes.lead} data-testid={T.welcomeLastWatched}>
          {copy.welcome.lastWatched(lastWatched, version)}
        </Text>
      )}
      <form onSubmit={submit}>
        <Stack gap="md" mt="xs">
          {!ask && (
            <Text className={classes.lead} fw={600} data-testid={T.welcomeBack}>
              {personal ? copy.welcome.hello(greet) : copy.welcome.welcomeBack(known)}{' '}
              <Button
                variant="subtle"
                size="compact-md"
                onClick={() => setChanging(true)}
                data-testid={T.notMe}
              >
                {copy.welcome.notYou(personal ? greet : known)}
              </Button>
            </Text>
          )}
          {ask && (
            <TextInput
              label={copy.welcome.nameLabel}
              placeholder={copy.welcome.namePlaceholder}
              size="md"
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              maxLength={MAX_NAME_LENGTH}
              autoComplete="name"
              data-testid={T.nameInput}
              // Opened by "Not you?": the reviewer is about to type.
              autoFocus={changing}
            />
          )}
          <Button type="submit" size="md" disabled={trimmed === ''} data-testid={T.startButton}>
            {copy.welcome.start}
          </Button>
        </Stack>
      </form>
    </ScreenCard>
  );
}

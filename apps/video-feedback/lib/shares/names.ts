// A person's name as one line of plain text: what a reviewer types, and what a film is shared
// with ("Jo at Example Solar"). The name is printed into feedback.md, which a model reads as trusted
// structure, so it must not be able to start a line of its own.

export const MAX_NAME_LENGTH = 80;

// Control characters, line and paragraph separators, and the bidirectional overrides that can
// reorder the text around a name.
const NAME_JUNK_RE = /[\p{Cc}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]+/gu;

/** The name on one line, spaces collapsed and trimmed. '' for anything that is not a string. */
export function cleanName(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.normalize('NFC').replace(NAME_JUNK_RE, ' ').replace(/\s+/g, ' ').trim();
}

/** The form two names are compared in: cleaned, then case folded. */
export function nameKey(v: unknown): string {
  return cleanName(v).toLowerCase();
}

/** "Ada" from "Ada Example": what a person is called in a greeting or a message. */
export function firstName(name: string): string {
  return cleanName(name).split(' ')[0] || name;
}

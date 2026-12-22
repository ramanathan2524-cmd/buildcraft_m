import type { ChatPerson } from '@/lib/api';

export const EVERYONE = 'everyone';

/** The "@word" being typed at the cursor, if any. Names may contain spaces, so allow two words. */
export function activeMention(text: string, cursor: number): { start: number; query: string } | null {
  const m = /(?:^|\s)@([^\s@]*(?: [^\s@]*)?)$/.exec(text.slice(0, cursor));
  return m ? { start: cursor - m[1].length - 1, query: m[1].toLowerCase() } : null;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Split text into plain and tagged parts. Longest names win, so "@Ravi Kumar" is not read as "@Ravi". */
export function splitMentions(text: string, names: string[]): { text: string; tag: boolean }[] {
  const wanted = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (wanted.length === 0) return [{ text, tag: false }];
  return text
    .split(new RegExp(`(@(?:${wanted.map(escape).join('|')})(?![\\p{L}\\p{N}]))`, 'u'))
    .filter(Boolean)
    .map((part) => ({ text: part, tag: part.startsWith('@') && wanted.includes(part.slice(1)) }));
}

/** Which picked people are still tagged in the text (a tag may have been deleted again). */
export function taggedIn(text: string, picked: ChatPerson[]): { people: ChatPerson[]; all: boolean } {
  const names = new Set(
    splitMentions(text, [...picked.map((p) => p.name), EVERYONE]).filter((p) => p.tag).map((p) => p.text.slice(1)),
  );
  return { people: picked.filter((p) => names.has(p.name)), all: names.has(EVERYONE) };
}

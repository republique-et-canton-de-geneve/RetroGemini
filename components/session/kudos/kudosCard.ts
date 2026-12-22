import { SUPPORTED_LANGUAGES, type Language } from '../../../i18n/languages';
import { createTranslator } from '../../../i18n/translate';
import type { KudosKind } from '../../../types';
import { oneLine } from '../../../utils/agreements.js';
import { KUDOS_KIND_LOOK } from './kudosKinds';

/**
 * The words of a card that gives kudos (docs/agents/session-tools.md, *Written
 * with the card*). Pure.
 *
 * Its first line says the whole kudos in the session's language ("To Marie:
 * Thank you"), the message typed below it, after a full stop: a screen or an
 * export that writes a card on one line reads as two sentences. Every place
 * that shows a card's text says the kudos with it, one without a message
 * included, and nothing there had to learn what a kudos is: Discuss, the name
 * of a vote button, the search, the export, the assistant, a client older than
 * kudos cards. The board alone draws the kudos itself (KudosBubble) and only
 * its message as words, so it reads the line back here.
 */

const kudosLine = (language: Language, kind: KudosKind, recipient: string): string => {
  const t = createTranslator(language);
  return t('kudos.card.words', { recipient, kind: t(KUDOS_KIND_LOOK[kind].label) });
};

const underLine = (line: string, message: string): string => {
  const words = message.trim();
  return words ? `${line}.\n${words}` : line;
};

/** The card's own line, without the full stop a message puts after it, and the message under it. */
const readCard = (text: string): { line: string; message: string } => {
  const end = text.indexOf('\n');
  const line = end === -1 ? text : text.slice(0, end);
  return { line: line.replace(/\.$/, ''), message: end === -1 ? '' : text.slice(end + 1) };
};

/** The card's text, as stored: the kudos in one line, then the message typed, when there is one. */
export const kudosCardText = (language: Language, kind: KudosKind, recipient: string, message: string): string =>
  underLine(kudosLine(language, kind, oneLine(recipient)), message);

/** A kudos' card (kudosCardMessage reads one in it) with another message, or none, under its line. */
export const withKudosMessage = (text: string, message: string): string => underLine(readCard(text).line, message);

// Stands for the name in a line, to read what surrounds it: a character no
// name holds.
const NAME = '\u0000';

/**
 * The message a kudos' card carries, empty for one without; null when the
 * card's first line is not that kudos' own (a client that shows the whole text
 * let its author reword it): such a card shows its words whole. Whatever name
 * the line holds is its own, so a person renamed since is no other kudos.
 */
export const kudosCardMessage = (text: string, kind: KudosKind): string | null => {
  const { line, message } = readCard(text);
  const isOwnLine = SUPPORTED_LANGUAGES.some((language) => {
    const [before, after] = kudosLine(language, kind, NAME).split(NAME);
    return line.length > before.length + after.length && line.startsWith(before) && line.endsWith(after);
  });
  return isOwnLine ? message : null;
};

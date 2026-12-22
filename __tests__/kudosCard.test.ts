import { describe, expect, it } from 'vitest';
import { kudosCardMessage, kudosCardText, withKudosMessage } from '../components/session/kudos/kudosCard';
import { SUPPORTED_LANGUAGES } from '../i18n/languages';
import type { KudosKind } from '../types';
import { KUDOS_KINDS } from '../utils/kudos.js';

/**
 * The words of a card that gives kudos (docs/agents/session-tools.md, *Written
 * with the card*): its first line says the whole kudos, in the session's
 * language, so every place that shows a card's text (Discuss, a vote's name, a
 * search, the export, the assistant, an older client) says it too, a kudos
 * without a message included. The board draws the kudos itself, and only the
 * message as words.
 */

describe('kudosCardText', () => {
  it('says to whom and what, then the message typed, in the session’s language', () => {
    expect(kudosCardText('en', 'thanks', 'Marie', 'You saved the release.')).toBe('To Marie: Thank you.\nYou saved the release.');
    expect(kudosCardText('fr', 'thanks', 'Marie', 'Vous avez sauvé la livraison.')).toBe('Pour Marie\u00a0: Merci.\nVous avez sauvé la livraison.');
  });

  it('reads as two sentences where a screen or an export writes the card on one line', () => {
    expect(kudosCardText('en', 'happy', 'Marie', 'to work with you').replace(/\s+/g, ' ')).toBe('To Marie: Very happy. to work with you');
  });

  it('is the first line alone without a message: such a card is never empty', () => {
    expect(kudosCardText('en', 'congrats', 'Marie', '')).toBe('To Marie: Congratulations');
    expect(kudosCardText('fr', 'congrats', 'Marie', '  \n ')).toBe('Pour Marie\u00a0: Félicitations');
  });

  it('keeps the lines typed, and a name on one line', () => {
    expect(kudosCardText('en', 'proud', ' Marie\nCurie ', ' First.\nSecond. ')).toBe('To Marie Curie: Proud of you.\nFirst.\nSecond.');
  });
});

describe('kudosCardMessage', () => {
  it('reads back the message of every kind, in either language', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      for (const kind of KUDOS_KINDS as KudosKind[]) {
        expect(kudosCardMessage(kudosCardText(language, kind, 'Zoé: “A”', 'Bravo\nencore'), kind)).toBe('Bravo\nencore');
        expect(kudosCardMessage(kudosCardText(language, kind, 'Zoé', ''), kind)).toBe('');
      }
    }
  });

  it('reads a message typed under the line by a client that shows the whole text', () => {
    // It adds no full stop to a line that had no message.
    expect(kudosCardMessage('To Marie: Thank you\nYou saved the release.', 'thanks')).toBe('You saved the release.');
    expect(kudosCardMessage('To Marie: Thank you.', 'thanks')).toBe('');
  });

  it('answers null for words that are not that kudos’ own', () => {
    // Reworded by a client that shows the whole text: the card then shows it whole.
    expect(kudosCardMessage('Thanks a lot Marie\nYou saved the release.', 'thanks')).toBeNull();
    expect(kudosCardMessage('To Marie: Great job', 'thanks')).toBeNull();
    expect(kudosCardMessage('To : Thank you', 'thanks')).toBeNull();
    expect(kudosCardMessage('', 'thanks')).toBeNull();
    // The line is the first one, not any one.
    expect(kudosCardMessage('Hello\nTo Marie: Thank you', 'thanks')).toBeNull();
  });
});

describe('withKudosMessage', () => {
  it('writes another message under the card’s own line, or none', () => {
    const card = kudosCardText('fr', 'thanks', 'Marie', 'Bravo');
    expect(withKudosMessage(card, ' Pour la démo.\nEt le reste. ')).toBe(kudosCardText('fr', 'thanks', 'Marie', 'Pour la démo.\nEt le reste.'));
    expect(withKudosMessage(card, ' ')).toBe(kudosCardText('fr', 'thanks', 'Marie', ''));
    expect(withKudosMessage(kudosCardText('fr', 'thanks', 'Marie', ''), 'Bravo')).toBe(card);
  });
});

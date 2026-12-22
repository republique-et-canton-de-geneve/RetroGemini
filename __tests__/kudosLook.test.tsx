import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import KudosBubble, { KudosBadge } from '../components/session/kudos/KudosBubble';
import { KUDOS_KIND_LOOK } from '../components/session/kudos/kudosKinds';
import LanguageProvider from '../i18n/LanguageProvider';
import type { KudosKind } from '../types';
import { KUDOS_KINDS } from '../utils/kudos.js';
import { effectivePair, pairContrast, tokenContrast } from './helpers/tailwindTheme';

/**
 * The kudos a card gives, drawn (docs/agents/session-tools.md, *Written with
 * the card*): each kind has its colour, never the only thing that tells it
 * from another, and everything written is read at 4.5:1.
 */

const kinds = KUDOS_KINDS as KudosKind[];
const bubble = (kind: KudosKind) => render(<KudosBubble kudos={{ kind, recipient: 'Zoé' }}>For the demo</KudosBubble>).container;

afterEach(cleanup);

describe('a kind of kudos', () => {
  it.each(kinds)('draws %s with an icon and a word read at 4.5:1', (kind) => {
    const look = KUDOS_KIND_LOOK[kind];
    expect(pairContrast(look.badge)).toBeGreaterThanOrEqual(4.5);
    expect(tokenContrast(look.ink.replace(/^text-/, ''), 'white')).toBeGreaterThanOrEqual(4.5);
    for (const line of bubble(kind).querySelectorAll('p')) expect(effectivePair(line).ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('is told from the others by its icon and its word, not by its colour alone', () => {
    expect(new Set(kinds.map((kind) => KUDOS_KIND_LOOK[kind].icon)).size).toBe(kinds.length);
    expect(new Set(kinds.map((kind) => KUDOS_KIND_LOOK[kind].label)).size).toBe(kinds.length);
    expect(new Set(kinds.map((kind) => KUDOS_KIND_LOOK[kind].badge)).size).toBe(kinds.length);
  });

  it('keeps its icon, a decoration, from being read out', () => {
    const { container } = render(<KudosBadge kind="thanks" />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('the bubble', () => {
  it('says the kind, the message and to whom, in that order', () => {
    expect([...bubble('greatJob').querySelectorAll('[data-kudos-bubble] > div')].map((part) => part.textContent)).toEqual(['Great jobFor the demoTo Zoé']);
  });

  it('is written in the reader’s language', () => {
    localStorage.clear();
    const { container } = render(
      <LanguageProvider initialLanguage="fr"><KudosBubble kudos={{ kind: 'greatJob', recipient: 'Zoé' }} /></LanguageProvider>
    );
    expect([...container.querySelectorAll('p')].map((line) => line.textContent)).toEqual(['Bravo', 'Pour Zoé']);
  });

  it('draws nothing around the message without kudos: the field that writes it stays the same element', () => {
    const { container, rerender } = render(<KudosBubble kudos={null}><input /></KudosBubble>);
    const input = container.querySelector('input');
    expect(container.querySelector('p, [data-kudos-badge], [data-kudos-bubble]')).toBeNull();
    rerender(<KudosBubble kudos={{ kind: 'thanks', recipient: 'Zoé' }}><input /></KudosBubble>);
    expect(container.querySelector('input')).toBe(input);
  });
});

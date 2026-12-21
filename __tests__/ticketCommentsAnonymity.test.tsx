import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TicketCommentsModal from '../components/session/TicketCommentsModal';
import type { Ticket, User } from '../types';

/**
 * A card's comments in an anonymous retrospective (docs/agents/avatars.md,
 * "An anonymous session"). The dialog hid the card's author but signed every
 * comment with its author's name, initials and tone: a comment named whoever
 * wrote it, and anyone who commented on their own card named its author too.
 * Each comment is now signed "Anonymous" on a neutral disc, the viewer's own
 * "You", as a health check signs its comments.
 */

const fran: User = { id: 'fran', name: 'Fran Facil', color: 'bg-indigo-500', role: 'facilitator' };
const ines: User = { id: 'ines', name: 'Inès Durand', color: 'bg-rose-500', role: 'participant' };
const bea: User = { id: 'bea', name: 'Bea Avatar', color: 'bg-emerald-500', role: 'participant' };

const ticket: Ticket = {
  id: 't1',
  colId: 'start',
  text: 'Pair more often',
  authorId: ines.id,
  groupId: null,
  votes: [],
  comments: [
    { id: 'c1', authorId: ines.id, authorName: ines.name, text: 'I wrote this card', createdAt: new Date().toISOString() },
    { id: 'c2', authorId: bea.id, authorName: bea.name, text: 'Me too', createdAt: new Date().toISOString() },
    { id: 'c3', authorId: 'gone', authorName: 'Old Timer', text: 'From someone who left', createdAt: new Date().toISOString() }
  ]
};

const renderDialog = (isAnonymous: boolean, currentUser: User = bea) =>
  render(
    <TicketCommentsModal
      ticket={ticket}
      currentUser={currentUser}
      participants={[fran, ines, bea]}
      isFacilitator={currentUser.role === 'facilitator'}
      onAddComment={vi.fn()}
      onEditComment={vi.fn()}
      onDeleteComment={vi.fn()}
      onClose={vi.fn()}
      cardBgHex={null}
      isAnonymous={isAnonymous}
      avatarIdOf={() => null}
    />
  );

const signatures = () =>
  screen.getAllByTestId('ticket-comment').map((comment) => within(comment).getByTestId('comment-author').textContent);

describe('the comments of a card', () => {
  it('names each comment’s author in a named session', () => {
    renderDialog(false);
    expect(signatures()).toEqual(['Inès Durand', 'Bea Avatar', 'Old Timer']);
  });

  it('signs every comment "Anonymous" in an anonymous session, and the viewer’s own "You"', () => {
    renderDialog(true);
    expect(signatures()).toEqual(['Anonymous', 'You', 'Anonymous']);

    const list = screen.getAllByTestId('ticket-comment');
    for (const name of ['Inès', 'Durand', 'Bea Avatar', 'Old Timer', 'IN', 'BE', 'OL']) {
      for (const comment of list) expect(comment.textContent).not.toContain(name);
    }
  });

  it('draws every comment on the neutral disc, without initials or a tone', () => {
    renderDialog(true);
    for (const comment of screen.getAllByTestId('ticket-comment')) {
      const disc = comment.querySelector('[aria-hidden="true"].rounded-full') as HTMLElement;
      expect(disc.className).toContain('tone-neutral');
      expect(disc.textContent).toBe('');
    }
  });

  it('keeps the facilitator from the names too', () => {
    renderDialog(true, fran);
    expect(signatures()).toEqual(['Anonymous', 'Anonymous', 'Anonymous']);
    expect(screen.getByRole('dialog').textContent).not.toContain('Inès');
  });

  it('signs in French in a French interface', async () => {
    const { default: LanguageProvider } = await import('../i18n/LanguageProvider');
    render(
      <LanguageProvider initialLanguage="fr">
        <TicketCommentsModal
          ticket={ticket}
          currentUser={bea}
          participants={[fran, ines, bea]}
          isFacilitator={false}
          onAddComment={vi.fn()}
          onEditComment={vi.fn()}
          onDeleteComment={vi.fn()}
          onClose={vi.fn()}
          cardBgHex={null}
          isAnonymous
        />
      </LanguageProvider>
    );
    expect(signatures()).toEqual(['Anonyme', 'Vous', 'Anonyme']);
  });
});

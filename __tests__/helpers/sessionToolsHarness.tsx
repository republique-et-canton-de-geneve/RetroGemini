import React, { useState } from 'react';
import SessionParticipantsPanel from '../../components/session/SessionParticipantsPanel';
import CardPolls from '../../components/session/polls/CardPolls';
import CardToolsButton from '../../components/session/tools/CardToolsButton';
import SessionToolsButton from '../../components/session/tools/SessionToolsButton';
import { cardPlace, type CardContext } from '../../components/session/tools/cardTools';
import { SessionToolsContext } from '../../components/session/tools/sessionToolsContext';
import { useSessionTools, type ToolsSession } from '../../components/session/tools/useSessionTools';
import type { TeamAgreement, User } from '../../types';

/**
 * One session screen's session tools, as both screens hold them
 * (docs/agents/session-tools.md): `useSessionTools` called once, its
 * controller handed down through `SessionToolsContext` to the header's
 * button, the side panel (its rail and drawer) and the cards' tools buttons,
 * and its overlay (the dialog and the live region) drawn once. With
 * `cardPolls`, each card draws the polls asked from it under its words, as
 * the board and Discuss do (CardPolls).
 *
 * The session is held in state and written through the updater shape both
 * screens pass down; `sent` keeps every state written, and `onSession` hands
 * the test a way to deliver a state from elsewhere (another person's write).
 * A test file using it mocks `services/dataService` itself.
 */

export type HarnessSession = ToolsSession & {
  id: string;
  name: string;
  settings?: { isAnonymous?: boolean; kudosDisabled?: boolean };
};

const HARNESS_PEOPLE = [
  { id: 'fac', name: 'Fatima' },
  { id: 'ana', name: 'Ana' },
  { id: 'ben', name: 'Ben' },
  { id: 'gone', name: 'Gaston' }
];
const HARNESS_MEMBERS = [
  { id: 'fac', name: 'Fatima' },
  { id: 'ana', name: 'Ana' },
  { id: 'ben', name: 'Ben' },
  { id: 'zoe', name: 'Zoé' }
];

interface Props {
  initial: HarnessSession;
  userId: string;
  facilitator?: boolean;
  sent?: HarnessSession[];
  live?: boolean;
  ready?: boolean;
  kind?: 'retrospective' | 'healthcheck';
  teamAgreements?: TeamAgreement[];
  people?: { id: string; name: string }[];
  members?: { id: string; name: string }[];
  /** The team's former members: named, never offered. */
  formerMembers?: { id: string; name: string }[];
  /** Draws the side panel, its rail and its drawer, beside the header's button. */
  panel?: boolean;
  /** Cards whose tools button is drawn, each in an element named by its words; `ink` paints a tinted card's. */
  cards?: (CardContext & { ink?: string })[];
  /** Draws in each card the polls asked from it (CardPolls), above its tools button. */
  cardPolls?: boolean;
  onSession?: (set: (session: HarnessSession) => void) => void;
}

const asUser = (person: { id: string; name: string }, facilitatorId: string | null): User => ({
  id: person.id,
  name: person.name,
  color: 'bg-indigo-500',
  role: person.id === facilitatorId ? 'facilitator' : 'participant'
});

export const ToolsHarness: React.FC<Props> = ({
  initial,
  userId,
  facilitator = false,
  sent = [],
  live = true,
  ready = true,
  kind = 'retrospective',
  teamAgreements = [],
  people = HARNESS_PEOPLE,
  members = HARNESS_MEMBERS,
  formerMembers,
  panel = false,
  cards = [],
  cardPolls = false,
  onSession
}) => {
  const [session, setSession] = useState<HarnessSession>(initial);
  onSession?.(setSession);
  const tools = useSessionTools({
    session,
    sessionKind: kind,
    teamAgreements,
    members,
    formerMembers,
    currentUserId: userId,
    people,
    isFacilitator: facilitator,
    isLive: live,
    ready,
    updateSession: (updater) => {
      const draft = structuredClone(session);
      updater(draft);
      sent.push(draft);
      setSession(draft);
    }
  });
  const users = people.map((person) => asUser(person, facilitator ? userId : null));
  const viewer = users.find((user) => user.id === userId) ?? asUser({ id: userId, name: userId }, null);
  return (
    <SessionToolsContext.Provider value={tools.controller}>
      <header>
        <SessionToolsButton isLive={live} />
      </header>
      {cards.map(({ ink, ...card }) => {
        const place = cardPlace(card);
        return (
          <article key={card.text} aria-label={card.text}>
            {cardPolls && place && <CardPolls place={place} words={card.text} />}
            <CardToolsButton card={card} ink={ink} />
          </article>
        );
      })}
      {panel && (
        <SessionParticipantsPanel
          participants={users}
          leftUserIds={session.leftUsers}
          connectedUsers={new Set(users.map((user) => user.id))}
          currentUser={viewer}
          isFacilitator={facilitator}
          memberStatus={() => null}
          footer="footer"
          onInvite={() => undefined}
          getMemberDisplay={(member) => ({ displayName: member.name, initials: member.name.slice(0, 2) })}
        />
      )}
      {tools.overlay}
    </SessionToolsContext.Provider>
  );
};

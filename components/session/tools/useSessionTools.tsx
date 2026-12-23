import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../../i18n/I18nContext';
import { toLanguage, type Language } from '../../../i18n/languages';
import type { AgreementProposal, SessionKudos, SessionPoll, SessionToolFields, TeamAgreement } from '../../../types';
import { readAgreementProposals } from '../../../utils/agreements.js';
import { builtInHealthCheckModelLanguage } from '../../../utils/healthCheckModelLanguages.js';
import { cleanKudosMessage, kudosDisabled, readKudos } from '../../../utils/kudos.js';
import { readPolls } from '../../../utils/polls.js';
import { playEffect } from '../../common/motion/effects';
import { useAgreementsTool, type AgreementSession } from '../agreements/useAgreementsTool';
import { kudosCardText } from '../kudos/kudosCard';
import { KUDOS_KIND_LOOK } from '../kudos/kudosKinds';
import { kudosRecipientGroups } from '../kudos/kudosRecipients';
import { useKudosTool } from '../kudos/useKudosTool';
import { usePollsTool } from '../polls/usePollsTool';
import { isAnonymousSession } from '../sessionAvatars';
import { kudosByCard, withoutHiddenCards, type CardExtra } from './cardExtras';
import { cardDraftTexts, cardKudosRecipient, cardPlace, placeStillThere, type CardContext } from './cardTools';
import type { CardKudosView, PanelSection, SessionToolView, SessionToolsController } from './sessionToolsContext';
import SessionToolsDialog, { type SessionTool, type ToolDraft } from './SessionToolsDialog';
import {
  TOOL_IDS,
  changeSeenMarks,
  marksOf,
  newsOf,
  readSeenMarks,
  settledAgreementMarks,
  resultsMark,
  takenBackMarks,
  toolItems,
  type SeenChange,
  type SeenMarks,
  type ToolId
} from './sessionToolsNews';
import { useArrivals } from './useArrivals';

/**
 * The session tools of one session screen, held once (docs/agents/session-tools.md,
 * docs/agents/session-shared.md): team agreements, polls and kudos, what
 * changed in them that the viewer has not seen, the side panel's section, the
 * tools dialog and the one polite live region that says what arrived.
 * Both session types call it once and hand its controller to what draws the
 * tools through `SessionToolsContext`: the side panel's rail and drawer (from
 * lg), the header's button (below lg) and each card's tools button. The
 * screen draws `overlay` once: the dialog and the live region.
 *
 * News (*News*, sessionToolsNews.ts): a tool on screen (its drawer section
 * shown from lg, or its tab active in the dialog) sees what it holds, written
 * to this browser once the server's first state is drawn. When a tool's news
 * grows, its rail button and the header's button play a short ring; a kudos
 * the viewer receives, a poll or a proposal someone else made is said in the
 * live region. Neither for a tool on screen, nor before that first state,
 * nor for the quiet seconds after it (useArrivals): the snapshot a
 * reconnection brings back is no news. Nobody is named in an anonymous session.
 *
 * What a card hidden from the viewer carries (a poll, a kudos) is hidden with
 * it: everything here that lists, counts or says reads `listed`, the session
 * without them, and only the limits and the writes read it whole.
 */

export type ToolsSession = AgreementSession & SessionToolFields & {
  settings?: { readonly isAnonymous?: boolean; kudosDisabled?: boolean } | null;
  leftUsers?: string[];
  templateLanguage?: string;
  templateId?: string;
  /** A retrospective's cards and groups: whether the card a poll was asked from is still there. */
  tickets?: unknown;
  groups?: unknown;
};

interface Options<S extends ToolsSession> {
  /** Undefined while the screen has no session yet: no tool shows anything then. */
  session: S | undefined;
  sessionKind: 'retrospective' | 'healthcheck';
  /** The viewer's copy of the team's list, for a session that holds no copy of its own. */
  teamAgreements: TeamAgreement[] | undefined;
  /**
   * The team's members, never its former ones: kudos go to any of them, in
   * the session or not, and in an anonymous session to them only, where the
   * session's own roster is never named (a name joining it as Participant 5
   * comes online would say who Participant 5 is; kudosRecipients.ts).
   */
  members?: { id: string; name: string }[];
  /**
   * The team's former members (`team.archivedMembers`), read for a name only
   * and never offered: a kudos sent to a member who never joined, and who has
   * since been removed from the team, still names them, as the export does.
   */
  formerMembers?: { id: string; name: string }[];
  currentUserId: string;
  /** The session's participants, in the order the screen lists them, those who left included. */
  people: { id: string; name: string }[];
  isFacilitator: boolean;
  /** Connected and admitted (no join refusal): nothing is written otherwise. */
  isLive: boolean;
  /**
   * The server's first state since the session was last live is drawn: before
   * it, and for a few seconds after, nothing that arrives is news, and nothing
   * seen is written. Omit for a screen that counts as ready from its mount.
   */
  ready?: boolean;
  /**
   * Whether a card, or a Discuss topic's group, shows to the viewer
   * (cardTools.ts, `cardStillShown`): the dialog its tools opened closes once
   * it does not, and the poll and the kudos it carries are not listed, nor
   * news, until it does. Omit for a screen that has no cards.
   */
  cardShown?: (card: Partial<CardContext>) => boolean;
  updateSession: (updater: (draft: S) => void) => unknown;
}

// The side panel shows from lg (64rem, Tailwind's `lg`): below it a drawer
// section is not on screen, whatever the state says. A browser that cannot
// say (jsdom) counts as wide.
const LG_QUERY = '(min-width: 64rem)';
const useSidePanelShown = (): boolean => {
  const [shown, setShown] = useState(() => typeof window.matchMedia !== 'function' || window.matchMedia(LG_QUERY).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(LG_QUERY);
    const update = () => setShown(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);
  return shown;
};

type CardDraft = Pick<ToolDraft, 'question' | 'agreement' | 'recipientId'>;
// The tools dialog, or a card's (card mode): its words and what they prefill.
interface DialogState { toolId: ToolId; card: CardContext | null; draft: CardDraft }

const EMPTY_SESSION = { id: '', name: '' };

const newest = <T extends { createdAt: number }>(entries: T[]): T =>
  entries.reduce((latest, entry) => (entry.createdAt > latest.createdAt ? entry : latest));

const sameMarks = (marks: readonly string[], seen: ReadonlySet<string>) =>
  marks.length === seen.size && marks.every((mark) => seen.has(mark));

export function useSessionTools<S extends ToolsSession>({
  session,
  sessionKind,
  teamAgreements,
  members,
  formerMembers,
  currentUserId,
  people,
  isFacilitator,
  isLive,
  ready = true,
  cardShown,
  updateSession
}: Options<S>): { controller: SessionToolsController; overlay: React.ReactNode } {
  const { t, language, locale } = useTranslation();
  const current = (session ?? EMPTY_SESSION) as S;
  const sessionId = current.id;
  // A card that is gone hides nothing: what it carried is listed on its own.
  const listed = cardShown
    ? withoutHiddenCards(current, (place) => placeStillThere(current, place) && !cardShown(place))
    : current;

  const anonymous = isAnonymousSession(current);
  const left = useMemo(() => new Set(Array.isArray(current.leftUsers) ? current.leftUsers : []), [current.leftUsers]);
  const activeIds = useMemo(() => new Set(people.map((person) => person.id).filter((id) => !left.has(id))), [people, left]);
  // The session's people, then the team's members, then its former members:
  // the order the export names them in (utils/sessionSummary.js, knownNames).
  const personName = (userId: string) =>
    people.find((person) => person.id === userId)?.name
    ?? members?.find((member) => member.id === userId)?.name
    ?? formerMembers?.find((member) => member.id === userId)?.name;
  const nameOf = (userId: string) => personName(userId) ?? t('kudos.someone');
  // A named session thanks the team and everyone still in the room, those
  // still in it first; an anonymous one, the team only.
  const recipients = kudosRecipientGroups({ anonymous, members, people, leftIds: left, viewerId: currentUserId, locale });
  const recipientIds = new Set(recipients.flatMap((group) => group.people.map((person) => person.id)));
  const kudosOff = kudosDisabled(current);
  // A preset's options are content: written in the session's template language.
  const contentLanguage: Language = sessionKind === 'retrospective'
    ? toLanguage(current.templateLanguage, 'en')
    : builtInHealthCheckModelLanguage(current.templateId) ?? language;

  const agreements = useAgreementsTool({ session: current, sessionKind, teamAgreements, currentUserId, people, isFacilitator, isLive, updateSession });
  // Declared below, once the marks it changes are read.
  const ownPollAskedRef = useRef<(pollId: string) => void>(() => undefined);
  const polls = usePollsTool({
    session: current,
    listed: listed.polls,
    currentUserId,
    activeIds,
    askedByOf: (authorId) => {
      if (anonymous) return null;
      if (authorId === currentUserId) return t('polls.askedByYou');
      return t('polls.askedBy', { name: personName(authorId) ?? t('polls.someone') });
    },
    isFacilitator,
    isLive,
    contentLanguage,
    placeExists: (place) => placeStillThere(current, place),
    onAsked: (pollId) => ownPollAskedRef.current(pollId),
    updateSession
  });
  const kudos = useKudosTool({ session: current, listed: listed.kudos, currentUserId, recipients, nameOf, anonymous, isFacilitator, isLive, updateSession });
  const specs: Record<ToolId, SessionTool> = { agreements: agreements.tool, polls: polls.tool, kudos: kudos.tool };

  // ---- Where the tools are on screen ----

  const sidePanelShown = useSidePanelShown();
  const [section, setSection] = useState<PanelSection | null>('participants');
  const lastSectionRef = useRef<PanelSection>('participants');
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [dialogTool, setDialogTool] = useState<ToolId | null>(null);
  // A card's dialog closes once its card is hidden from the viewer, deleted,
  // or its group gone (from another tab too): it went on quoting the card
  // whole, and a poll or an agreement sent from it would say what it holds.
  // Closed as the render finds it, so the card is never drawn there again.
  if (dialog?.card && cardShown && !cardShown(dialog.card)) {
    setDialog(null);
    setDialogTool(null);
    agreements.reset();
  }
  // The tool on screen last, in the drawer or the tools dialog: where the
  // header's button opens when nothing is news.
  const [lastTool, setLastTool] = useState<ToolId>('agreements');

  const shown = new Set<ToolId>();
  if (sidePanelShown && section && section !== 'participants') shown.add(section);
  if (dialog && dialogTool) shown.add(dialogTool);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // ---- News ----

  const itemsOf = (from: S) => toolItems({ session: from, teamAgreements, viewerId: currentUserId, isFacilitator });
  const items = itemsOf(listed);
  const seenKey = `${sessionId}\n${currentUserId}`;
  const [seenState, setSeenState] = useState<{ key: string; marks: SeenMarks }>(() => ({ key: seenKey, marks: readSeenMarks(sessionId, currentUserId) }));
  // Another session or viewer on the same screen reads its own marks.
  const remembered = seenState.key === seenKey ? seenState.marks : readSeenMarks(sessionId, currentUserId);
  if (seenState.key !== seenKey) setSeenState({ key: seenKey, marks: remembered });
  // Opened for the first time here: the agreements already settled are no
  // news, and only what changes from now on is. Remembered by the effect below.
  const settled = remembered.agreementsKnown ? [] : settledAgreementMarks({ session: current, teamAgreements, viewerId: currentUserId });
  const settledRef = useRef(settled);
  settledRef.current = settled;
  const seen: SeenMarks = remembered.agreementsKnown
    ? remembered
    : { ...remembered, agreements: new Set([...remembered.agreements, ...settled]) };
  const seenRef = useRef(seen);
  seenRef.current = seen;

  // A tool on screen counts its marks as seen from the render it shows them:
  // only an open poll still waiting for the viewer stays news there.
  const newsItems = Object.fromEntries(
    TOOL_IDS.map((id) => [id, newsOf(items[id], shown.has(id) ? new Set(marksOf(items[id])) : seen[id])])
  ) as Record<ToolId, ReturnType<typeof newsOf>>;
  const tools: SessionToolView[] = TOOL_IDS.map((id) => ({ ...specs[id], id, news: newsItems[id].length }));
  const totalNews = tools.reduce((sum, tool) => sum + tool.news, 0);

  // Changes what the viewer has seen of a tool, on this screen and in this
  // browser, each from what it holds: another tab may have seen more since
  // this one read it.
  const changeSeen = useCallback((id: ToolId, change: SeenChange) => {
    changeSeenMarks(sessionId, currentUserId, id, change);
    setSeenState(({ key, marks }) => ({ key, marks: { ...marks, [id]: new Set(change([...marks[id]])), ...(id === 'agreements' ? { agreementsKnown: true } : {}) } }));
  }, [sessionId, currentUserId]);

  // What a tool on screen holds is seen: written once the server's first
  // state is drawn (a seed from the cache would prune marks it lacks). What
  // was seen of a card hidden since stays seen, for when it is shown again. A
  // mark the session takes back (a poll's results hidden) is no longer seen,
  // the tool on screen or not.
  const marksSignature = TOOL_IDS.map((id) => marksOf(items[id]).join(',')).join('|');
  const shownSignature = [...shown].sort().join(',');
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const heldItemsRef = useRef(() => items);
  heldItemsRef.current = () => itemsOf(current);
  const takenBackRef = useRef<ReadonlySet<string>>(new Set());
  takenBackRef.current = takenBackMarks(current);
  useEffect(() => {
    if (!ready || !sessionId) return;
    const takenBack = takenBackRef.current;
    const heldItems = heldItemsRef.current();
    for (const id of TOOL_IDS) {
      const onScreen = marksOf(itemsRef.current[id]);
      const held = new Set(marksOf(heldItems[id]));
      const change: SeenChange = shownRef.current.has(id)
        ? (marks) => [...new Set([...onScreen, ...marks.filter((mark) => held.has(mark))])]
        : (marks) => marks.filter((mark) => !takenBack.has(mark));
      // Written even when empty: the first agreement of a team that had none is news.
      if (id === 'agreements' && !seenRef.current.agreementsKnown) {
        const first = settledRef.current;
        changeSeen(id, (marks) => [...new Set([...change(marks), ...first])]);
        continue;
      }
      const known = seenRef.current[id];
      if (!sameMarks(change([...known]), known)) changeSeen(id, change);
    }
  }, [ready, sessionId, changeSeen, marksSignature, shownSignature]);

  // Results the viewer shows from a card, or from the start of a poll they
  // write with one, are no news to them, though no tool is on screen: seen at
  // their press, in the render that shows them.
  const seeResults = (pollId: string) => changeSeen('polls', (marks) => [...marks, resultsMark(pollId)]);
  ownPollAskedRef.current = seeResults;
  const revealOnCard = (pollId: string, revealed: boolean) => {
    polls.reveal(pollId, revealed);
    if (revealed) seeResults(pollId);
  };

  // ---- Rings and the live region ----

  const ringTargets = useRef(new Map<string, HTMLElement>());
  const ringRefs = useRef(new Map<string, (element: HTMLElement | null) => void>());
  const ringRef = useCallback((target: ToolId | 'header') => {
    let ref = ringRefs.current.get(target);
    if (!ref) {
      ref = (element: HTMLElement | null) => {
        if (element) ringTargets.current.set(target, element);
        else ringTargets.current.delete(target);
      };
      ringRefs.current.set(target, ref);
    }
    return ref;
  }, []);
  // Decoration (docs/agents/motion.md): the news is already counted on the badge.
  const ring = (id: ToolId) => {
    if (shownRef.current.has(id)) return;
    playEffect(ringTargets.current.get(id), 'fx-ring');
    playEffect(ringTargets.current.get('header'), 'fx-ring');
  };
  // An item and each of its marks not seen: one that comes rings (a poll's
  // results shown, its close, a decision on a proposal), and rings again once
  // it went and came back, as the count does. One that goes (the results
  // hidden) says nothing new, and never rings, nor does the viewer's own poll
  // as they ask it, though it waits for their answer.
  const newsKeys = (id: ToolId) => newsItems[id]
    .flatMap((item) => [...(item.own ? [] : [item.key]), ...item.marks.filter((mark) => !seen[id].has(mark))])
    .map((entry) => ({ id: entry }));
  useArrivals({ items: newsKeys('agreements'), isLive, ready, forgetGone: true, onArrive: () => ring('agreements') });
  useArrivals({ items: newsKeys('polls'), isLive, ready, forgetGone: true, onArrive: () => ring('polls') });
  useArrivals({ items: newsKeys('kudos'), isLive, ready, forgetGone: true, onArrive: () => ring('kudos') });

  // Numbered, so each line replaces the last: the same words set again
  // change nothing, and a live region speaks only when its content changes.
  const [announcement, setAnnouncement] = useState<{ id: number; text: string } | null>(null);
  // What each tool's watcher heard, said once all three have run (the effect
  // below them, on the render the count asks for): arrivals in several tools
  // at once say the newest, whichever tool it is in, not the one whose
  // watcher ran last.
  const heardRef = useRef<{ createdAt: number; text: string }[]>([]);
  const [heardCount, setHeardCount] = useState(0);
  const hear = (createdAt: number, text: string) => {
    heardRef.current.push({ createdAt, text });
    setHeardCount((count) => count + 1);
  };

  useArrivals({
    items: (readKudos(listed.kudos) as SessionKudos[]).filter((entry) => entry.toId === currentUserId),
    isLive,
    ready,
    onArrive: (arrived) => {
      if (shownRef.current.has('kudos')) return;
      const entry = newest(arrived);
      const kind = t(KUDOS_KIND_LOOK[entry.kind].label);
      hear(entry.createdAt, anonymous ? t('kudos.receivedAnonymous', { kind }) : t('kudos.received', { name: nameOf(entry.fromId), kind }));
    }
  });
  useArrivals({
    items: (readPolls(listed.polls) as SessionPoll[]).filter((entry) => entry.authorId !== currentUserId),
    isLive,
    ready,
    onArrive: (arrived) => {
      if (shownRef.current.has('polls')) return;
      const entry = newest(arrived);
      hear(entry.createdAt, anonymous
        ? t('polls.announceAnonymous', { question: entry.question })
        : t('polls.announce', { name: personName(entry.authorId) ?? t('polls.someone'), question: entry.question }));
    }
  });
  useArrivals({
    items: (readAgreementProposals(current.agreementProposals) as AgreementProposal[]).filter((entry) => entry.authorId !== currentUserId),
    isLive,
    ready,
    onArrive: (arrived) => {
      if (shownRef.current.has('agreements')) return;
      const entry = newest(arrived);
      hear(entry.createdAt, anonymous
        ? t('agreements.session.announceAnonymous', { text: entry.text })
        : t('agreements.session.announce', { name: personName(entry.authorId) ?? t('agreements.session.someone'), text: entry.text }));
    }
  });
  useEffect(() => {
    const heard = heardRef.current;
    if (heard.length === 0) return;
    heardRef.current = [];
    const { text } = newest(heard);
    setAnnouncement((previous) => ({ id: (previous?.id ?? 0) + 1, text }));
  }, [heardCount]);

  // ---- The dialog ----

  const kudosRecipientOf = (authorId: string | null | undefined) =>
    cardKudosRecipient({ authorId, viewerId: currentUserId, anonymous, kudosOff, recipientIds });

  const openTool = (toolId?: ToolId, card?: CardContext) => {
    if (card) {
      const texts = cardDraftTexts(card.text);
      const recipientId = kudosRecipientOf(card.authorId);
      const initial = toolId && (toolId !== 'kudos' || recipientId) ? toolId : 'polls';
      setDialog({ toolId: initial, card, draft: { question: texts.question, agreement: texts.agreement, ...(recipientId ? { recipientId } : {}) } });
      setDialogTool(initial);
      return;
    }
    const preferred = toolId
      ?? (items.polls.some((item) => item.pending) ? 'polls' : TOOL_IDS.find((id) => newsItems[id].length > 0) ?? lastTool);
    setDialog({ toolId: preferred, card: null, draft: {} });
    setDialogTool(preferred);
  };

  const closeDialog = () => {
    setDialog(null);
    setDialogTool(null);
    agreements.reset();
  };

  // A card's draft is offered once: gone from its tab once used or put away.
  const dropDraft = (part: keyof CardDraft) =>
    setDialog((previous) => (previous ? { ...previous, draft: { ...previous.draft, [part]: undefined } } : previous));

  let dialogElement: React.ReactNode = null;
  if (dialog && !dialog.card) {
    dialogElement = (
      <SessionToolsDialog
        initialToolId={dialog.toolId}
        onActiveChange={(id) => {
          setDialogTool(id as ToolId);
          setLastTool(id as ToolId);
        }}
        onClose={closeDialog}
        tools={tools}
      />
    );
  } else if (dialog?.card) {
    const { draft, card } = dialog;
    const recipientId = kudosRecipientOf(card.authorId);
    // Every poll its tab asks belongs to the card, or the topic's group, and
    // is drawn there (CardPolls), the words used or not.
    const pollPlace = cardPlace(card);
    const cardTabs: SessionTool[] = [
      {
        id: 'polls',
        label: t('polls.cardTab'),
        icon: polls.tool.icon,
        render: () => polls.tool.render({
          ...(draft.question === undefined ? {} : { question: draft.question, onUsed: () => dropDraft('question') }),
          ...(pollPlace ? { pollPlace } : {})
        })
      },
      ...(recipientId ? [{
        id: 'kudos',
        label: t('kudos.tab'),
        icon: kudos.tool.icon,
        render: () => kudos.tool.render(draft.recipientId === undefined ? undefined : { recipientId: draft.recipientId, onUsed: () => dropDraft('recipientId') })
      }] : []),
      {
        id: 'agreements',
        label: t('agreements.tools.cardTab'),
        icon: agreements.tool.icon,
        render: () => agreements.tool.render(draft.agreement === undefined ? undefined : { agreement: draft.agreement, onUsed: () => dropDraft('agreement') })
      }
    ];
    dialogElement = (
      <SessionToolsDialog
        title={t('agreements.tools.card')}
        initialToolId={dialog.toolId}
        onActiveChange={(id) => setDialogTool(id as ToolId)}
        onClose={closeDialog}
        tools={cardTabs}
        context={(
          // The card's words, clamped: a long card keeps the tabs in view.
          <blockquote
            className="mx-5 sm:mx-6 mb-3 rounded-r-lg border-l-4 border-indigo-300 bg-slate-50 px-3 py-2 text-sm text-slate-700 whitespace-pre-wrap wrap-break-word line-clamp-3"
            data-testid="card-tools-quote"
          >
            {card.text}
          </blockquote>
        )}
      />
    );
  }

  // ---- What a card is written with, and draws ----

  const cardKudos = useMemo(() => kudosByCard({ kudos: current.kudos }), [current.kudos]);
  const cardKudosViews = new Map<string, CardKudosView>([...cardKudos].map(([ticketId, entry]) =>
    [ticketId, { kind: entry.kind, recipient: entry.toId === currentUserId ? t('kudos.you') : nameOf(entry.toId) }]));

  const prepareCard: SessionToolsController['cardComposer']['prepare'] = (words, extra: CardExtra, ticketId) => {
    if (extra.kind === 'poll') {
      const prepared = polls.prepare(cardDraftTexts(words).question, extra.preset, extra.options, { ticketId });
      return 'refusal' in prepared ? prepared : { text: words, add: prepared.add };
    }
    const prepared = kudos.prepare(extra.kudos, extra.toId, cleanKudosMessage(words), ticketId);
    return 'refusal' in prepared
      ? prepared
      : { text: kudosCardText(contentLanguage, extra.kudos, nameOf(extra.toId), words), add: prepared.add };
  };

  const controller: SessionToolsController = {
    tools,
    totalNews,
    section,
    chooseSection: (next) => {
      const value = section === next ? null : next;
      if (value) lastSectionRef.current = value;
      if (value && value !== 'participants') setLastTool(value);
      setSection(value);
    },
    collapsePanel: () => setSection(null),
    expandPanel: () => setSection(lastSectionRef.current),
    openTool,
    cardOffersKudos: (authorId) => kudosRecipientOf(authorId) !== null,
    cardPolls: { of: polls.viewsAt, total: polls.total, isLive, answer: polls.answer, reveal: revealOnCard },
    cardKudos: cardKudosViews,
    cardComposer: {
      recipients: kudosOff ? null : recipients,
      kudosRefusal: kudos.refusalOf,
      nameOf,
      pollAnswers: polls.answersOf,
      contentLanguage,
      prepare: prepareCard
    },
    isFacilitator,
    ringRef
  };

  const overlay = (
    <>
      {/* Always drawn, empty first, so the change is what a screen reader
          reads; its line keyed, so words said before are said again. In the
          body: the header's own boxes are hidden at some widths. */}
      {createPortal(
        <div aria-live="polite" className="sr-only" data-testid="session-tools-announcer">
          {announcement && <span key={announcement.id}>{announcement.text}</span>}
        </div>,
        document.body
      )}
      {dialogElement}
    </>
  );

  return { controller, overlay };
}

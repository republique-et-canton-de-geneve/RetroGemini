import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../../i18n/I18nContext';
import { toLanguage, type Language } from '../../../i18n/languages';
import type { SessionKudos, SessionToolFields, TeamAgreement } from '../../../types';
import { pollsAwaiting } from '../../../utils/polls.js';
import { builtInHealthCheckModelLanguage } from '../../../utils/healthCheckModelLanguages.js';
import { playEffect } from '../../common/motion/effects';
import { useAgreementsTool, type AgreementSession } from '../agreements/useAgreementsTool';
import { useKudosTool } from '../kudos/useKudosTool';
import { KUDOS_KIND_LOOK } from '../kudos/kudosKinds';
import { usePollsTool } from '../polls/usePollsTool';
import { isAnonymousSession } from '../sessionAvatars';
import { useSyncHealth } from '../useSyncHealth';
import SessionToolsDialog from './SessionToolsDialog';
import { useKudosArrivals } from './useKudosArrivals';

/**
 * The session tools of a retrospective and of a health check, written once
 * (docs/agents/session-tools.md, docs/agents/session-shared.md): the button
 * that opens them, in the header or in the participants panel's footer, and
 * the dialog, one tab per tool: team agreements, polls and kudos.
 *
 * The button says what it opens, and what needs the viewer: an open poll they
 * have not answered, counted on a badge and said in words in its name. It
 * opens on that poll's tab, else on the tool viewed last.
 *
 * A kudos the viewer receives plays a short ring on the button and is said in
 * a polite live region (the header's button only, so it is said once).
 */

export type ToolsSession = AgreementSession & SessionToolFields & {
  settings?: { readonly isAnonymous?: boolean; kudosDisabled?: boolean } | null;
  leftUsers?: string[];
  templateLanguage?: string;
  templateId?: string;
};

interface Props<S extends ToolsSession> {
  session: S;
  sessionKind: 'retrospective' | 'healthcheck';
  /** The viewer's copy of the team's list, for a session that holds no copy of its own. */
  teamAgreements: TeamAgreement[] | undefined;
  /**
   * The team's members: whom kudos go to in an anonymous session, where the
   * session's own roster is never named (a name joining it as Participant 5
   * comes online would say who Participant 5 is).
   */
  members?: { id: string; name: string }[];
  currentUserId: string;
  /** The session's participants, in the order the screen lists them. */
  people: { id: string; name: string }[];
  isFacilitator: boolean;
  /** Connected and admitted (no join refusal): nothing is written otherwise. */
  isLive: boolean;
  /**
   * The server's first state since the session was last live is drawn: before
   * it, and for a few seconds after, a kudos that arrives is no news. Omit for
   * a screen that counts as ready from its mount.
   */
  ready?: boolean;
  updateSession: (updater: (draft: S) => void) => unknown;
  /**
   * Where the button is drawn. In the header (the default) at every width,
   * except from lg while the participants panel is expanded, where the
   * panel's footer draws it instead (`panel`): the phase bar needs the
   * header's width there (e2e/i18n.spec.ts).
   */
  placement?: 'header' | 'panel';
  /** Whether the participants panel is collapsed, for the header's button. */
  panelCollapsed?: boolean;
}

// The panel's footer buttons' look (the "Choose the facilitator" one).
const PANEL_BUTTON = 'relative w-full flex items-center justify-center gap-1.5 bg-white text-slate-700 border border-slate-300 py-2 rounded-lg font-semibold text-sm hover:bg-slate-50 hover:border-slate-400 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';
const BUTTON = 'relative items-center justify-center gap-1 shrink-0 h-8 sm:h-9 min-w-8 sm:min-w-9 px-1.5 sm:px-2 rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-indigo-700';
// The count of polls awaiting the viewer, on the button's corner: drawn over
// it, so the header's layout never changes with it. The primary button's pair.
const BADGE = 'absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-indigo-600 text-white text-xs font-semibold tabular-nums ring-2 ring-white flex items-center justify-center pointer-events-none';

const byName = (locale: string) => (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, locale);

function SessionTools<S extends ToolsSession>({
  session,
  sessionKind,
  teamAgreements,
  members,
  currentUserId,
  people,
  isFacilitator,
  isLive,
  ready = true,
  updateSession,
  placement = 'header',
  panelCollapsed = true
}: Props<S>) {
  const { t, tp, language, locale } = useTranslation();
  // The header's sync chip says something other than "Live" (offline, signed
  // out, not saving): it reads the same signals (SessionConnectionStatus.tsx).
  const health = useSyncHealth();
  const chipNews = !isLive || health === 'stalled';
  const [open, setOpen] = useState(false);
  const [lastTool, setLastTool] = useState('agreements');
  // Numbered, so each kudos replaces the line: the same words set again
  // change nothing, and a live region speaks only when its content changes.
  const [announcement, setAnnouncement] = useState<{ id: number; text: string } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const anonymous = isAnonymousSession(session);
  const left = useMemo(() => new Set(Array.isArray(session.leftUsers) ? session.leftUsers : []), [session.leftUsers]);
  const activeIds = useMemo(() => new Set(people.map((person) => person.id).filter((id) => !left.has(id))), [people, left]);
  const nameOf = (userId: string) =>
    people.find((person) => person.id === userId)?.name
    ?? members?.find((member) => member.id === userId)?.name
    ?? t('kudos.someone');
  // Named sessions thank the people in the room; an anonymous one, the team.
  const recipients = (anonymous ? members ?? [] : people.filter((person) => activeIds.has(person.id)))
    .filter((person) => person.id !== currentUserId)
    .slice()
    .sort(byName(locale));
  // A preset's options are content: written in the session's template language.
  const contentLanguage: Language = sessionKind === 'retrospective'
    ? toLanguage(session.templateLanguage, 'en')
    : builtInHealthCheckModelLanguage(session.templateId) ?? language;

  const agreements = useAgreementsTool({ session, sessionKind, teamAgreements, currentUserId, people, isFacilitator, isLive, updateSession });
  const polls = usePollsTool({
    session,
    currentUserId,
    activeIds,
    askedByOf: (authorId) => {
      if (anonymous) return null;
      if (authorId === currentUserId) return t('polls.askedByYou');
      const name = people.find((person) => person.id === authorId)?.name ?? members?.find((member) => member.id === authorId)?.name;
      return t('polls.askedBy', { name: name ?? t('polls.someone') });
    },
    isFacilitator,
    isLive,
    contentLanguage,
    updateSession
  });
  const kudos = useKudosTool({ session, currentUserId, recipients, nameOf, anonymous, isFacilitator, isLive, updateSession });

  const awaiting = pollsAwaiting(session.polls, currentUserId).length;
  const name = awaiting > 0 ? `${t('agreements.tools.button')}. ${tp('polls.awaiting', awaiting)}` : t('agreements.tools.button');

  useKudosArrivals({
    kudos: session.kudos,
    viewerId: currentUserId,
    isLive,
    ready,
    onArrive: (arrived: SessionKudos[]) => {
      // Decoration: the kudos is already in the list (docs/agents/motion.md).
      playEffect(buttonRef.current, 'fx-ring');
      if (placement !== 'header') return;
      const newest = arrived.reduce((latest, entry) => (entry.createdAt > latest.createdAt ? entry : latest));
      const kind = t(KUDOS_KIND_LOOK[newest.kind].label);
      const text = anonymous ? t('kudos.receivedAnonymous', { kind }) : t('kudos.received', { name: nameOf(newest.fromId), kind });
      setAnnouncement((previous) => ({ id: (previous?.id ?? 0) + 1, text }));
    }
  });

  const badge = awaiting > 0 && (
    <span className={BADGE} aria-hidden="true" data-testid="session-tools-badge">{awaiting}</span>
  );

  return (
    <>
      {placement === 'panel' ? (
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen(true)}
          className={PANEL_BUTTON}
          aria-haspopup="dialog"
          aria-label={name}
          title={name}
          data-testid="session-agreements-panel-button"
        >
          <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">construction</span>
          {t('agreements.tools.title')}
          {badge}
        </button>
      ) : (
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(true)}
        // At every width, for everyone: the facilitator accepts, rejects and
        // adds agreements from the dialog, and below lg nothing else opens it.
        // In a facilitator's header, which also carries invite and the timer's
        // play, their count gives way below 360px and their avatar below 440px
        // instead (SessionHeader; e2e/i18n.spec.ts opens it at 320px).
        // From lg, while the participants panel is expanded, the panel draws it.
        // From md to lg the chip's label, when it says something other than
        // "Live", takes the room this button has: the button steps aside until
        // the chip is back to "Live", as the phase bar gives way from lg, and
        // nothing can be written meanwhile anyway.
        className={`${BUTTON} flex ${chipNews ? 'md:max-lg:hidden' : ''} ${panelCollapsed ? '' : 'lg:hidden'}`}
        aria-label={name}
        title={name}
        aria-haspopup="dialog"
        data-testid="session-agreements-button"
      >
        <span className="material-symbols-outlined text-xl! leading-none" aria-hidden="true">construction</span>
        {/* The label joins the icon where the header has room, as the tips button's does. */}
        <span className="hidden text-xs font-semibold 2xl:inline">{t('agreements.tools.title')}</span>
        {badge}
      </button>
      )}
      {/* Always drawn, empty first, so the change is what a screen reader reads;
          its line keyed on the kudos, so words said before are said again.
          In the body: the header's own boxes are hidden at some widths. */}
      {placement === 'header' && createPortal(
        <div aria-live="polite" className="sr-only" data-testid="kudos-announcer">
          {announcement && <span key={announcement.id}>{announcement.text}</span>}
        </div>,
        document.body
      )}
      {open && (
        <SessionToolsDialog
          initialToolId={awaiting > 0 ? 'polls' : lastTool}
          onToolChange={setLastTool}
          onClose={() => {
            setOpen(false);
            agreements.reset();
          }}
          tools={[agreements.tool, polls, kudos]}
        />
      )}
    </>
  );
}

export default SessionTools;

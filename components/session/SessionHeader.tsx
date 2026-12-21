import React, { useEffect, useRef } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { MessageKey } from '../../i18n/translate';
import { RetroSession, User } from '../../types';
import LanguageSwitcher from '../common/LanguageSwitcher';
import { SessionSyncChip } from './SessionConnectionStatus';
import SessionTimer from './SessionTimer';
import { getRetroPhaseDefaultTimerSeconds } from './retroTips';
import { DEFAULT_TIMER_SECONDS } from '../../utils/sessionTimer';
import ViewerAvatarButton from './ViewerAvatarButton';
import { isOpenBoard } from '../../utils/openBoard';
import { moodAnswersOf } from '../../utils/moodQuestions.js';

interface Props {
  session: RetroSession;
  phases: string[];
  isFacilitator: boolean;
  handleExit: () => void;
  setPhase: (phase: string) => void;
  // Used by the timer alone: its changes go through the session's own write.
  updateSession: (updater: (session: RetroSession) => void) => void;
  localParticipantsPanelCollapsed: boolean;
  participantsCount: number;
  currentUser: User;
  onInvite: () => void;
  isRetroTipsOpen: boolean;
  onToggleRetroTips: () => void;
  isLive?: boolean;
  // Non-null once the server refused the socket join (audit H12): the chip then
  // says "signed out" rather than "reconnecting", which would never resolve.
  joinDeniedReason?: string | null;
  /** The viewer's picture in this session (`sessionAvatarOf`), or null for initials. */
  viewerAvatarId?: string | null;
  /** Opens the avatar picker from the viewer's own avatar. */
  onOpenAvatarPicker?: () => void;
  /** True while the one-time avatar hint shows under the header: the viewer's avatar carries its dot. */
  viewerAvatarMarked?: boolean;
  /** The viewer's avatar button, which the hint focuses before it opens the picker. */
  viewerAvatarRef?: React.Ref<HTMLButtonElement>;
  /** The picker the viewer's avatar opens also stores their name: the button says so. */
  viewerOffersName?: boolean;
  /**
   * The session tools' button (team agreements, polls, kudos), shared with the
   * health check header. Below lg only: from lg the side panel's rail opens
   * each tool (docs/agents/session-tools.md).
   */
  toolsButton?: React.ReactNode;
}

const SessionHeader: React.FC<Props> = ({
  session,
  phases,
  isFacilitator,
  handleExit,
  setPhase,
  updateSession,
  localParticipantsPanelCollapsed,
  participantsCount,
  currentUser,
  onInvite,
  isRetroTipsOpen,
  onToggleRetroTips,
  isLive = true,
  joinDeniedReason = null,
  viewerAvatarId = null,
  onOpenAvatarPicker = () => {},
  viewerAvatarMarked = false,
  viewerAvatarRef,
  viewerOffersName = false,
  toolsButton = null
}) => {
  const { t, language } = useTranslation();
  // When the bar is narrower than its phases it scrolls, and nothing would
  // bring the current phase back into view. Three things move the phases: the
  // retro moving on, the window changing size (a tablet turned to landscape
  // shows the bar from lg) and a language switch (the French labels are
  // longer) — the last two leave the current phase where it was.
  const phaseBarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reveal = () => {
      const active = phaseBarRef.current?.querySelector<HTMLElement>('.phase-nav-btn.active');
      active?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    };
    reveal();
    window.addEventListener('resize', reveal);
    return () => window.removeEventListener('resize', reveal);
  }, [session.phase, language]);

  // The phase ids are internal codes; `common.phase.*` holds how the navigation
  // names them (the English values are exactly the id with its underscore
  // replaced). An id with no entry keeps that old rendering instead of showing
  // a raw message key.
  const phaseLabel = (phase: string) => {
    const key = `common.phase.${phase}` as MessageKey;
    const label = t(key);
    return label === key ? phase.replace('_', ' ') : label;
  };
  // Participants marked as having left the retro are not counted in the
  // compact progress indicator (participantsCount already excludes them).
  const leftSet = new Set(session.leftUsers ?? []);
  const activeCount = (record: Record<string, number> | undefined) =>
    Object.keys(record || {}).filter((id) => !leftSet.has(id)).length;
  const activeFinishedCount = (session.finishedUsers || []).filter((id) => !leftSet.has(id)).length;
  // An open board has no phases to walk and nobody to wait for: its header
  // names the board where the phase bar would be, and counts the people on it.
  const board = isOpenBoard(session);

  return (
  <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-2 sm:px-4 shrink-0 z-50">
    {/* The phase bar is the part that gives way: the French phase names are a
        quarter longer than the English ones, and the bar scrolls rather than
        pushing the timer, the invite button or the language switcher off the
        right edge. The group never shrinks below the back arrow, which must stay
        visible and tappable — the timer is the next element, and a tap meant for
        "back" that lands on it would pause everyone's timer. */}
    <div className="flex items-center h-full min-w-9">
      <button
        onClick={handleExit}
        aria-label={t('phases.header.leave')}
        className="grid place-items-center shrink-0 w-8 h-8 sm:w-9 sm:h-9 mr-0.5 sm:mr-2 rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
      >
        <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
      </button>
      {board ? (
        <div className="hidden lg:flex h-full items-center min-w-0">
          <span className="truncate text-sm font-semibold text-slate-900" title={session.name}>{session.name}</span>
        </div>
      ) : (
      <div ref={phaseBarRef} className="hidden lg:flex h-full items-center min-w-0 overflow-x-auto [scrollbar-width:none]">
        {phases.map((phase) => (
          <button
            key={phase}
            onClick={() => (isFacilitator ? setPhase(phase) : null)}
            // Only the facilitator moves the session between phases. This was
            // enabled for participants once the session closed, yet the click
            // did nothing: a control that looks live and is not.
            disabled={!isFacilitator}
            // The phase the session is in says so as a state, not by its fill
            // alone; the health check's bar says it the same way.
            aria-current={session.phase === phase ? 'step' : undefined}
            // Each phase is a pill centred in the bar; the current one is filled
            // (its classes alone paint it: no rule of index.css styles the pill's
            // colours, so the contrast tests measure what is drawn). A phase
            // a participant cannot press is greyer: it is disabled, which the
            // audit does not hold to the text floor, and stays readable.
            className={`phase-nav-btn h-8 shrink-0 whitespace-nowrap px-1.5 2xl:px-2.5 text-[13px] leading-none ${
              session.phase === phase
                ? 'active bg-indigo-100 text-indigo-700 font-bold'
                : 'font-medium text-slate-600 enabled:hover:bg-slate-100 enabled:hover:text-slate-900 disabled:text-slate-400'
            }`}
          >
            {/* The dictionary holds the names in capitals, which the other
                screens and the tests read; the bar draws them in mixed case. */}
            <span className="inline-block lowercase first-letter:uppercase">{phaseLabel(phase)}</span>
          </button>
        ))}
      </div>
      )}
    </div>
    <SessionTimer
      settings={session.settings}
      phase={session.phase}
      fallbackSeconds={getRetroPhaseDefaultTimerSeconds(session.phase) ?? DEFAULT_TIMER_SECONDS}
      isFacilitator={isFacilitator}
      isLive={isLive}
      onUpdate={(mutate) => updateSession((draft) => mutate(draft.settings))}
    />
    {/* From md to lg the cluster carries the most (the tips, the sync chip's
        label, the session tools, the count, invite, the language switcher and
        the avatar) beside the timer's shortcuts, with no phase bar to give
        way: its gaps are 2px narrower there, so a two-digit count ("12/15")
        fits at 768px in French (e2e/i18n.spec.ts). The health check's cluster
        is drawn the same (healthCheckLook.test.tsx). */}
    <div className="flex shrink-0 justify-end items-center gap-1 sm:gap-2 md:max-lg:gap-1.5">
      <button
        type="button"
        onClick={onToggleRetroTips}
        aria-label={isRetroTipsOpen ? t('phases.header.hideTips') : t('phases.header.showTips')}
        title={t('phases.tips.title')}
        // The tips panel is a desktop aid; below md the button's width is worth
        // more to the controls that must stay on screen.
        // An amber tile with the bulb; open, it is a shade deeper and framed.
        className={`hidden md:flex items-center justify-center gap-1 h-9 min-w-9 px-2 rounded-lg transition ${
          isRetroTipsOpen
            ? 'bg-amber-200 text-amber-900 ring-1 ring-amber-400'
            : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
        }`}
      >
        <span className="material-symbols-outlined text-xl! leading-none" aria-hidden="true">tips_and_updates</span>
        {/* Like the participants chip's caption, the label steps aside while the
            phase bar is on screen (lg to 2xl); the button keeps its icon and
            its accessible name. */}
        <span className="hidden text-xs font-semibold 2xl:inline">{t('phases.header.tips')}</span>
      </button>

      {/* On the narrowest phones the reassuring "live" chip steps aside; a lost
          connection, a refused join or a stalled sync always shows. The chip
          decides that itself, since only it knows the sync health. */}
      <SessionSyncChip isLive={isLive} joinDeniedReason={joinDeniedReason} />
      {toolsButton}

      {/* A count, never a control: below lg the side panel is not drawn, and
          from lg its rail's Participants button shows them, which the
          keyboard reaches. A click here used to expand the panel from lg and
          do nothing below it. Both headers draw the same chip
          (healthCheckLook.test.tsx). While the participants are shown it
          steps aside where the side panel shows, by the panel's own
          breakpoint: lg is in rem, and the window's width in pixels hid both
          from 1024 to 1279px at a 20px default font (WCAG 1.4.4). Below
          360px a facilitator's gives way to the session tools button, which
          is their only way to the tools below lg, where the side panel and
          its rail are not drawn (e2e/i18n.spec.ts). */}
      <div className={`${isFacilitator ? 'hidden min-[360px]:flex' : 'flex'}${localParticipantsPanelCollapsed ? '' : ' lg:hidden'} items-center gap-0.5 sm:gap-1 h-8 rounded-full border border-slate-200 bg-white px-1.5 sm:px-2.5`}>
        <span className="material-symbols-outlined text-lg! leading-none text-slate-600" aria-hidden="true">groups</span>
        <span className="text-xs font-semibold tabular-nums text-slate-700">
          {board
            ? participantsCount
            : session.phase === 'WELCOME'
            ? `${activeCount(moodAnswersOf(session))}/${participantsCount}`
            : session.phase === 'CLOSE'
            ? `${activeCount(session.roti)}/${participantsCount}`
            : `${activeFinishedCount}/${participantsCount}`}
        </span>
        {/* The caption waits for 2xl: below it the timer shortcuts, the sync
            label and then the phase bar need the room ("ont terminé" is the
            widest of them), and the count alone keeps the chip legible. It
            steps out of sight only: read after the number, it says in words
            what the number counts, at every width (WCAG 2.5.3). */}
        <span className="text-xs text-slate-500 sr-only 2xl:not-sr-only">
          {board
            ? t('phases.header.progressConnected')
            : session.phase === 'CLOSE' || session.phase === 'WELCOME' ? t('phases.header.progressVoted') : t('phases.header.progressFinished')}
        </span>
      </div>

      {isFacilitator && (
        <button
          onClick={onInvite}
          className="grid place-items-center shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-indigo-700"
          title={t('phases.header.invite')}
          aria-label={t('phases.header.invite')}
        >
          <span className="material-symbols-outlined" aria-hidden="true">qr_code_2</span>
        </button>
      )}
      {/* The switcher is always inline: guests reach it here without leaving
          the session an invite link dropped them into. The identity block
          around it uses the same breakpoints as the health check header's,
          since both headers carry the shared timer. */}
      <LanguageSwitcher className="shrink-0" />
      {/* The name waits for 2xl: below it the phase bar needs the room, and the
          participants panel names everyone anyway. */}
      <div className="hidden 2xl:flex flex-col items-end min-w-0 leading-tight">
        <span className="text-xs font-medium text-slate-500">{t('phases.header.user')}</span>
        <span className="max-w-32 truncate text-sm font-semibold text-slate-900" title={currentUser.name}>{currentUser.name}</span>
      </div>
      {/* The viewer's own avatar opens the avatar picker (AGENTS.md, *Avatars*): at
          every width for a participant, from 440px for a facilitator, whose
          header also carries the invite button, play and the session tools
          button; the Dashboard's top bar offers it at every width. */}
      <ViewerAvatarButton
        user={currentUser}
        avatarId={viewerAvatarId}
        onClick={onOpenAvatarPicker}
        visibilityClass={isFacilitator ? 'hidden min-[440px]:flex' : 'flex'}
        marked={viewerAvatarMarked}
        ref={viewerAvatarRef}
        offersName={viewerOffersName}
      />
    </div>
  </header>
  );
};

export default SessionHeader;

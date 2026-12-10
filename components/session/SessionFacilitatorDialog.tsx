import React, { useEffect, useId, useRef, useState } from 'react';
import ModalDialog from '../common/ModalDialog';
import { useTranslation } from '../../i18n/I18nContext';
import { DIALOG_OVERLAY, DIALOG_PANEL, DIALOG_TITLE, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../dashboard/dashboardLook';
import type { FacilitatorChoice } from './sessionFacilitatorChoices';

/**
 * "Who facilitates this session?" (51.0, *Session-shared*): one dialog for the
 * retrospective and the health check, opened from the participants panel and
 * from the band under the header. The team's facilitator is the first choice,
 * "nobody named"; then the people `facilitatorChoices` lists, a namesake
 * with their address. Confirming
 * writes the session's `facilitatorId`, which the server lets only the
 * session's facilitator and the team's facilitator change
 * (`utils/sessionFacilitator.js`): the change applies to that session alone,
 * for everyone in it at once, and nobody is given the team password.
 */

interface Props {
  choices: FacilitatorChoice[];
  /** The member the session names, or null for the team's facilitator. */
  facilitatorId: string | null;
  /** The viewer is the member the session names: handing it on ends their role. */
  viewerIsNamed: boolean;
  /**
   * Reconnecting: the write would be dropped, and a dialog that closes as if
   * done would say the session changed hands when it did not.
   */
  disabled?: boolean;
  onChoose: (facilitatorId: string | null) => void;
  onClose: () => void;
}

// The radio of the team's facilitator: "nobody named". Never a member id,
// which only letters, digits, '.', '_' and '-' make (utils/memberId.js).
const TEAM_FACILITATOR = ' team';

const SessionFacilitatorDialog: React.FC<Props> = ({ choices, facilitatorId, viewerIsNamed, disabled = false, onChoose, onClose }) => {
  const { t } = useTranslation();
  const ids = { title: useId(), body: useId(), hint: useId() };
  // The viewer's own pick, once they make one. Until then the radios follow the
  // choice in force, which someone else may change while the dialog is open
  // (the member named hands it on), so confirming untouched writes nothing.
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked ?? facilitatorId ?? TEAM_FACILITATOR;
  // The dialog opens on the choice in force: its radio takes the focus, before
  // the dialog's own move to its first control (which keeps a focus already
  // inside it).
  const [inForce] = useState(selected);
  const inForceRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inForceRef.current?.focus();
  }, []);
  const chosen = selected === TEAM_FACILITATOR ? null : selected;
  const changed = chosen !== facilitatorId;

  // What the choice changes for the viewer, said before they confirm it.
  const hint = !changed
    ? null
    : viewerIsNamed
    ? t('phases.facilitator.handOverHint')
    : chosen !== null
    ? t('phases.facilitator.takeBackHint')
    : null;

  const confirm = () => {
    if (disabled) return;
    if (changed) onChoose(chosen);
    else onClose();
  };

  // The tint follows the radio's own state, which says the choice in words.
  const optionClass =
    'flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-900 hover:bg-slate-50 has-checked:border-indigo-600 has-checked:bg-indigo-50';
  const radioClass =
    'accent-indigo-600 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';

  return (
    <ModalDialog
      labelledBy={ids.title}
      onClose={onClose}
      overlayClassName={DIALOG_OVERLAY}
      panelClassName={`${DIALOG_PANEL} max-w-md p-6 flex flex-col max-h-[90vh]`}
    >
      <h2 id={ids.title} className={`${DIALOG_TITLE} mb-2`}>{t('phases.facilitator.dialogTitle')}</h2>
      <p id={ids.body} className="text-sm leading-relaxed text-slate-600 mb-4">{t('phases.facilitator.dialogBody')}</p>
      <div
        role="radiogroup"
        aria-labelledby={ids.title}
        aria-describedby={ids.body}
        className="flex flex-col gap-1.5 overflow-y-auto min-h-0 -mx-1 px-1 py-0.5"
        data-testid="facilitator-choices"
      >
        <label className={optionClass}>
          <input
            type="radio"
            className={radioClass}
            name={`${ids.title}-facilitator`}
            value={TEAM_FACILITATOR}
            checked={selected === TEAM_FACILITATOR}
            onChange={() => setPicked(TEAM_FACILITATOR)}
            ref={inForce === TEAM_FACILITATOR ? inForceRef : undefined}
          />
          <span className="font-semibold">{t('phases.facilitator.teamFacilitator')}</span>
        </label>
        {choices.map((choice) => (
          <label key={choice.id} className={optionClass}>
            <input
              type="radio"
              className={radioClass}
              name={`${ids.title}-facilitator`}
              value={choice.id}
              checked={selected === choice.id}
              onChange={() => setPicked(choice.id)}
              ref={inForce === choice.id ? inForceRef : undefined}
            />
            <span className="min-w-0 truncate">
              {/* A namesake's address is part of the name: it tells the two apart. */}
              {choice.address ? t('phases.facilitator.nameWithAddress', { name: choice.name, address: choice.address }) : choice.name}
              {/* One text with the name, so the radio's name reads "Paul (you)". */}
              {choice.isViewer && ` ${t('phases.participants.you')}`}
            </span>
          </label>
        ))}
      </div>
      {choices.length === 0 && (
        <p className="mt-3 text-sm text-slate-600">{t('phases.facilitator.noneYet')}</p>
      )}
      {/* Not a live region: it follows the viewer's own choice, beside it. */}
      {hint && (
        <p id={ids.hint} className="mt-3 text-sm text-slate-700">{hint}</p>
      )}
      <div className="mt-5 flex gap-3">
        <button type="button" onClick={onClose} className={`${SECONDARY_BUTTON} flex-1 py-2.5`}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={confirm}
          disabled={disabled}
          aria-describedby={hint ? ids.hint : undefined}
          className={`${PRIMARY_BUTTON} flex-1 py-2.5`}
        >
          {t('common.confirm')}
        </button>
      </div>
    </ModalDialog>
  );
};

export default SessionFacilitatorDialog;

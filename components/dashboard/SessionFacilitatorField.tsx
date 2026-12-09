import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import type { User } from '../../types';
import { facilitatorChoices } from '../session/sessionFacilitatorChoices';
import { FIELD, FIELD_LABEL } from './dashboardLook';

/**
 * "Facilitator" in both creation dialogs (51.0, *Session-shared*): who runs
 * the new retrospective or health check, the team's facilitator unless the
 * facilitator names a member of the team. The same people as the session's
 * own "Who facilitates this session?" offers (`facilitatorChoices`), before
 * anyone has joined, a namesake with their address. Drawn only when the team
 * has someone to name.
 */

interface Props {
  id: string;
  members: readonly User[];
  /** The member chosen, or '' for the team's facilitator. */
  value: string;
  onChange: (facilitatorId: string) => void;
  viewerId: string;
}

const SessionFacilitatorField: React.FC<Props> = ({ id, members, value, onChange, viewerId }) => {
  const { t, locale } = useTranslation();
  const choices = facilitatorChoices({ participants: [], roster: members, leftUserIds: [], facilitatorId: null, viewerId, locale });
  if (choices.length === 0) return null;
  return (
    <div>
      <label htmlFor={id} className={`${FIELD_LABEL} mb-1.5`}>{t('dashboard.form.facilitator')}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-hint`} className={FIELD}>
        <option value="">{t('phases.facilitator.teamFacilitator')}</option>
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.address ? t('phases.facilitator.nameWithAddress', { name: choice.name, address: choice.address }) : choice.name}
          </option>
        ))}
      </select>
      <p id={`${id}-hint`} className="text-xs text-slate-600 mt-1.5">{t('dashboard.form.facilitatorHint')}</p>
    </div>
  );
};

export default SessionFacilitatorField;

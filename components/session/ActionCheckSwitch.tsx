import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';

interface Props {
  // `settings.aiActionReview !== false`: absent is on, as the server reads it
  // (server/services/proposalReviews.js → isAutoCheckOn).
  checked: boolean;
  onChange: (on: boolean) => void;
}

/**
 * The facilitator's switch of the automatic AI check of actions (49.0), in
 * the Discuss bar of both session types, beside "Show votes" and drawn as it
 * is. Off, no action of the session goes to the AI on its own and no
 * indicator shows; a rewording stays a gesture anyone allowed can ask for.
 * The server keeps the setting facilitator-only (sessionGuard.js).
 */
const ActionCheckSwitch: React.FC<Props> = ({ checked, onChange }) => {
  const { t } = useTranslation();
  return (
    <label className="flex items-center gap-1.5 cursor-pointer text-sm font-medium text-slate-700">
      <input
        type="checkbox"
        className="w-4 h-4 accent-indigo-600"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{t('phases.actionCheck.switch')}</span>
    </label>
  );
};

export default ActionCheckSwitch;

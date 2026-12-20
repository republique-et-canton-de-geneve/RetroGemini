import { appFetch } from '../../services/publicPath';
import React, { useId, useRef, useState } from 'react';
import { INFO_MESSAGE_MAX_LENGTH, infoMessageOfAnswer } from '../../utils/infoMessage.js';
import { useTranslation } from '../../i18n/I18nContext';
import { NoticeError, noticeFromError, noticeText } from '../../i18n/notice';
import { CARD, FIELD, PRIMARY_BUTTON, SECONDARY_BUTTON, SETTING_ICON } from '../dashboard/dashboardLook';
import { ADMIN_BUSY_BUTTON, ADMIN_CARD_TITLE } from './adminLook';
import { consoleRefusal, type SaveOutcome } from './settingsCardSupport';
import { useSettingsRead } from './useSettingsRead';

interface Props {
  /** The console's credential, sent in the body as every super-admin route expects. */
  sessionToken: string;
  /** Says a save's outcome in the page's banners. */
  onSaveOutcome: (outcome: SaveOutcome) => void;
}

/**
 * The info banner every visitor reads on the login screen and the dashboards
 * (utils/infoMessage.js), as the console writes it.
 *
 * Save waits for the stored banner. Until it is read the field is empty, and
 * saving that would take the banner down for everyone, an empty message being
 * how it is cleared. The read's failure was dropped without a word, the field
 * left empty as if no banner were set; it is said in the card's status region
 * now, with "Try again", and Save stays unavailable, described by that line,
 * as in the Jira and AI cards. A banner typed before the read answers is kept.
 */
const InfoMessageCard: React.FC<Props> = ({ sessionToken, onSaveOutcome }) => {
  const { t } = useTranslation();
  const baseId = useId();
  const ids = { title: `${baseId}-title`, loadError: `${baseId}-load-error` };
  const [infoMessage, setInfoMessage] = useState('');
  const [saving, setSaving] = useState(false);
  // Set by the first edit: a banner read after it must not overwrite it.
  const edited = useRef(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  const load = useSettingsRead(async (live) => {
    const response = await appFetch('/api/info-message');
    if (!response.ok) return (await consoleRefusal(response)) ?? { key: 'admin.info.loadFailed' };
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object') return { key: 'admin.info.loadFailed' };
    if (live() && !edited.current) setInfoMessage(infoMessageOfAnswer(data));
    return null;
  }, { key: 'admin.info.loadFailed' }, fieldRef);

  const save = async () => {
    if (saving || load.state !== 'loaded') return;
    onSaveOutcome(null);
    setSaving(true);
    try {
      const response = await appFetch('/api/super-admin/info-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionToken, infoMessage })
      });
      if (!response.ok) throw new NoticeError((await consoleRefusal(response)) ?? { key: 'admin.info.saveFailed' });
      onSaveOutcome({ success: { key: 'admin.info.saved' } });
    } catch (err) {
      onSaveOutcome({ error: noticeFromError(err, { key: 'admin.info.saveFailed' }) });
    } finally {
      setSaving(false);
    }
  };

  const loadFailed = load.state === 'failed' && !!load.error;

  return (
    <section aria-labelledby={ids.title} className={`${CARD} p-6 mb-6`}>
      <div className="flex flex-col gap-4">
        <div>
          <h2 id={ids.title} className={ADMIN_CARD_TITLE}>
            <span className={SETTING_ICON} aria-hidden="true">campaign</span>
            {t('admin.info.title')}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {t('admin.info.description')}
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <textarea
            ref={fieldRef}
            value={infoMessage}
            onChange={(e) => {
              edited.current = true;
              setInfoMessage(e.target.value);
            }}
            maxLength={INFO_MESSAGE_MAX_LENGTH}
            placeholder={t('admin.info.placeholder')}
            aria-labelledby={ids.title}
            className={`${FIELD} text-sm resize-none h-24`}
          />
          {infoMessage && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
              <p className="text-xs font-bold text-amber-700 mb-1">{t('admin.info.preview')}</p>
              <div className="flex items-start gap-2">
                <span className="material-symbols-outlined text-amber-600 text-lg shrink-0" aria-hidden="true">info</span>
                <p className="text-sm text-amber-800 whitespace-pre-wrap">{infoMessage}</p>
              </div>
            </div>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => { void save(); }}
              aria-disabled={saving || load.state !== 'loaded' ? true : undefined}
              aria-describedby={loadFailed ? ids.loadError : undefined}
              className={`${PRIMARY_BUTTON} px-4 py-2 text-sm ${ADMIN_BUSY_BUTTON} ${loadFailed ? 'aria-disabled:cursor-not-allowed' : 'aria-disabled:cursor-wait'}`}
            >
              <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">
                {saving ? 'sync' : 'save'}
              </span>
              {saving ? t('admin.saving') : t('admin.info.save')}
            </button>
          </div>
          <div role="status">
            {loadFailed && (
              <p id={ids.loadError} className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                {noticeText(load.error, t)}
              </p>
            )}
          </div>
          {/* Kept while a new read runs, so the keyboard stays on it. */}
          {(loadFailed || (load.state === 'loading' && load.attempt > 0)) && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={load.retry}
                aria-disabled={load.state === 'loading' ? true : undefined}
                className={`${SECONDARY_BUTTON} px-4 py-2 text-sm aria-disabled:cursor-wait ${ADMIN_BUSY_BUTTON}`}
              >
                {t('admin.info.retry')}
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default InfoMessageCard;

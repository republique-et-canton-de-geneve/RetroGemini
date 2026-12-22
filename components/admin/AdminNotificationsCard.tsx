import { appFetch } from '../../services/publicPath';
import React, { useId, useRef, useState } from 'react';
import { INVALID_EMAIL_ERROR, parseEmailInput } from '../../utils/emailAddress.js';
import { useTranslation } from '../../i18n/I18nContext';
import { NoticeError, noticeFromError, noticeText } from '../../i18n/notice';
import { CARD, FIELD_BOX, FIELD_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON, SETTING_ICON } from '../dashboard/dashboardLook';
import {
  ADMIN_BUSY_BUTTON,
  ADMIN_CARD_TITLE,
  ADMIN_SETTING_TITLE,
  ADMIN_SUBTITLE_ICON,
  adminSwitchKnob,
  adminSwitchTrack
} from './adminLook';
import { consoleRefusal, type SaveOutcome } from './settingsCardSupport';
import { useSettingsRead } from './useSettingsRead';

interface Props {
  /** The console's credential, sent in the body as every super-admin route expects. */
  sessionToken: string;
  /** Says a save's outcome in the page's banners. */
  onSaveOutcome: (outcome: SaveOutcome) => void;
}

// The address routes answer `400 invalid_email` for anything that is not one
// valid address (utils/emailAddress.js). The card checks first, so this is
// reached by a server judging more strictly than this bundle.
const isInvalidEmailAnswer = async (response: Response): Promise<boolean> => {
  if (response.status !== 400) return false;
  const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return data?.error === INVALID_EMAIL_ERROR;
};

/**
 * The address every notification is mailed to, and whether a new team is one.
 *
 * Both wait for the stored settings. Until they are read the field is empty
 * and the switch off, and saving that empty address turns every notification
 * off, an empty field being how it is done. The read's failure was dropped
 * without a word, the card showing no address as if none were set; it is said
 * in the card's status region now, with "Try again", and Save stays
 * unavailable, described by that line, as in the Jira and AI cards. The switch
 * cannot be used until the settings are in, and says that no address is set
 * only once that is known. An address typed before the read answers is kept.
 */
const AdminNotificationsCard: React.FC<Props> = ({ sessionToken, onSaveOutcome }) => {
  const { t } = useTranslation();
  const baseId = useId();
  const ids = { title: `${baseId}-title`, loadError: `${baseId}-load-error` };
  const [adminEmail, setAdminEmail] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);
  const [notifyNewTeam, setNotifyNewTeam] = useState(false);
  const [notifySaving, setNotifySaving] = useState(false);
  // Set by the first edit of the address: one read after it must not overwrite it.
  const edited = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);

  const post = (path: string, payload: Record<string, unknown>) => appFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionToken, ...payload })
  });

  const load = useSettingsRead(async (live) => {
    const response = await post('/api/super-admin/admin-email', {});
    if (!response.ok) return (await consoleRefusal(response)) ?? { key: 'admin.notifications.loadFailed' };
    const data = (await response.json()) as Record<string, unknown> | null;
    if (!data || typeof data !== 'object') return { key: 'admin.notifications.loadFailed' };
    if (!live()) return null;
    setNotifyNewTeam(data.notifyNewTeam === true);
    if (!edited.current) setAdminEmail(typeof data.adminEmail === 'string' ? data.adminEmail : '');
    return null;
  }, { key: 'admin.notifications.loadFailed' }, emailRef);
  const loaded = load.state === 'loaded';
  const loadFailed = load.state === 'failed' && !!load.error;

  const saveEmail = async () => {
    if (emailSaving || !loaded) return;
    onSaveOutcome(null);

    // Every notification is mailed here, so it must be one valid address; an
    // empty field still turns the notifications off.
    const parsed = parseEmailInput(adminEmail);
    if (!parsed.ok) {
      onSaveOutcome({ error: { key: 'admin.notifications.emailInvalid' } });
      return;
    }

    setEmailSaving(true);
    try {
      const response = await post('/api/super-admin/update-admin-email', { adminEmail: parsed.email ?? '' });
      if (!response.ok) {
        const refusal = await consoleRefusal(response);
        if (refusal) throw new NoticeError(refusal);
        if (await isInvalidEmailAnswer(response)) throw new NoticeError({ key: 'admin.notifications.emailInvalid' });
        throw new NoticeError({ key: 'admin.notifications.saveEmailFailed' });
      }
      setAdminEmail(parsed.email ?? '');
      onSaveOutcome({ success: { key: 'admin.notifications.emailSaved' } });
    } catch (err) {
      onSaveOutcome({ error: noticeFromError(err, { key: 'admin.notifications.saveEmailFailed' }) });
    } finally {
      setEmailSaving(false);
    }
  };

  const toggleNotifyNewTeam = async () => {
    if (notifySaving || !loaded) return;
    setNotifySaving(true);
    onSaveOutcome(null);
    const newValue = !notifyNewTeam;
    try {
      const response = await post('/api/super-admin/update-notify-new-team', { notifyNewTeam: newValue });
      if (!response.ok) throw new NoticeError((await consoleRefusal(response)) ?? { key: 'admin.notifications.newTeamFailed' });
      setNotifyNewTeam(newValue);
      onSaveOutcome({ success: { key: newValue ? 'admin.notifications.newTeamEnabled' : 'admin.notifications.newTeamDisabled' } });
    } catch (err) {
      onSaveOutcome({ error: noticeFromError(err, { key: 'admin.notifications.newTeamFailed' }) });
    } finally {
      setNotifySaving(false);
    }
  };

  return (
    <section aria-labelledby={ids.title} className={`${CARD} p-6 mb-6`}>
      <div className="flex flex-col gap-4">
        <div>
          <h2 id={ids.title} className={ADMIN_CARD_TITLE}>
            <span className={SETTING_ICON} aria-hidden="true">mail</span>
            {t('admin.notifications.title')}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {t('admin.notifications.description')}
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <label htmlFor="admin-email-address" className={FIELD_LABEL}>{t('admin.notifications.emailLabel')}</label>
            <input
              ref={emailRef}
              id="admin-email-address"
              type="email"
              value={adminEmail}
              onChange={(e) => {
                edited.current = true;
                setAdminEmail(e.target.value);
              }}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={t('admin.notifications.emailPlaceholder')}
              className={`${FIELD_BOX} w-full md:w-96 text-sm`}
            />
            <p className="text-xs text-slate-500">
              {t('admin.notifications.emailHint')}
            </p>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => { void saveEmail(); }}
              aria-disabled={emailSaving || !loaded ? true : undefined}
              aria-describedby={loadFailed ? ids.loadError : undefined}
              className={`${PRIMARY_BUTTON} px-4 py-2 text-sm ${ADMIN_BUSY_BUTTON} ${loadFailed ? 'aria-disabled:cursor-not-allowed' : 'aria-disabled:cursor-wait'}`}
            >
              <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">
                {emailSaving ? 'sync' : 'save'}
              </span>
              {emailSaving ? t('admin.saving') : t('admin.notifications.saveEmail')}
            </button>
          </div>

          {/* New Team Creation Notification Toggle */}
          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className={ADMIN_SETTING_TITLE}>
                  <span className={ADMIN_SUBTITLE_ICON} aria-hidden="true">group_add</span>
                  {t('admin.notifications.newTeamTitle')}
                </h3>
                <p id="admin-new-team-description" className="text-xs text-slate-500 mt-1">
                  {t('admin.notifications.newTeamDescription')}
                </p>
              </div>
              {/* A switch, as the Jira card's: named by its setting, it says
                  whether the setting is on (aria-checked), and no state
                  changes its name. The tooltip says why it cannot be used
                  yet, once that is known. */}
              <button
                type="button"
                role="switch"
                aria-checked={notifyNewTeam}
                aria-label={t('admin.notifications.newTeamTitle')}
                aria-describedby={loadFailed ? `admin-new-team-description ${ids.loadError}` : 'admin-new-team-description'}
                onClick={() => { void toggleNotifyNewTeam(); }}
                disabled={notifySaving || !loaded || !adminEmail}
                className={adminSwitchTrack(notifyNewTeam)}
                title={loaded && !adminEmail ? t('admin.notifications.newTeamNeedsEmail') : undefined}
              >
                <span className={adminSwitchKnob(notifyNewTeam)} />
              </button>
            </div>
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
                {t('admin.notifications.retry')}
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default AdminNotificationsCard;

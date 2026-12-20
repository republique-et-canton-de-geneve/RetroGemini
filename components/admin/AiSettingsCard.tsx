import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { noticeText, type Notice } from '../../i18n/notice';
import {
  AI_API_KEY_MAX_LENGTH,
  AI_API_URL_MAX_LENGTH,
  AI_MODEL_MAX_LENGTH,
  aiApiOrigin,
  parseAiApiKey,
  parseAiApiUrl
} from '../../utils/aiSettings.js';
import { CARD, FIELD, FIELD_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON, SETTING_ICON } from '../dashboard/dashboardLook';
import { ADMIN_CARD_TITLE, ADMIN_SETTING_TITLE, ADMIN_SUBTITLE_ICON, adminSwitchKnob, adminSwitchTrack } from './adminLook';
import {
  loadAiSettings,
  saveAiSettings,
  testAiSettings,
  type AiSettingsChange,
  type AiSettingsView
} from './aiSettingsApi';

interface Props {
  /** The console's credential, sent in the body as every super-admin route expects. */
  sessionToken: string;
}

// Whether the stored settings are in. Until they are, the form holds its
// defaults, not the deployment's settings.
type LoadState = 'loading' | 'loaded' | 'failed';

// What becomes of a stored key at the next save.
type KeyMode = 'keep' | 'replace' | 'remove';

// What the card's status region says: kept as data, translated when shown.
type CardMessage =
  | { kind: 'saved' }
  | { kind: 'error'; notice: Exclude<Notice, null> }
  | { kind: 'tested'; response: string };

type FieldErrors = { url: Notice; key: Notice };
const NO_ERRORS: FieldErrors = { url: null, key: null };

/**
 * The console's AI card: the endpoint retrospective content is sent to, its
 * key, the model and the TLS choice.
 *
 *  - The key is write-only. A stored key is said in words ("A key is saved"),
 *    never shown, and can be replaced (a password field opens) or removed
 *    (applied at the next save, which "Keep the saved key" undoes). With no
 *    key stored, the field is there to type one.
 *  - A key is only ever sent to the server it was saved for: once the address
 *    points to another one, the card says so beside the key, and Save asks for
 *    the key again or its removal (the server refuses the same,
 *    `ai_api_key_required`).
 *  - The address and the key are checked with the shared rules
 *    (utils/aiSettings.js) before anything is sent; a refusal is said beside
 *    the field, which takes the keyboard.
 *  - Save sends each field, and the key only to replace or remove it. Test
 *    saves the form with the AI on first, as the console always did, then
 *    tests what is stored: no pod of either release erases the key on the
 *    way (aiSettingsApi.ts).
 *  - Turning the switch off saves that alone, at once; a failure turns it back
 *    on and says why.
 *
 * Save waits for the stored settings: until they are read the form holds its
 * defaults, and a read that fails is said in the status region, with "Try
 * again", as the Jira card does.
 */
const AiSettingsCard: React.FC<Props> = ({ sessionToken }) => {
  const { t } = useTranslation();
  const baseId = useId();
  const ids = {
    title: `${baseId}-title`,
    url: `${baseId}-url`,
    urlHint: `${baseId}-url-hint`,
    urlError: `${baseId}-url-error`,
    keyLabel: `${baseId}-key-label`,
    key: `${baseId}-key`,
    keyHint: `${baseId}-key-hint`,
    keyMoved: `${baseId}-key-moved`,
    keyError: `${baseId}-key-error`,
    model: `${baseId}-model`,
    modelHint: `${baseId}-model-hint`,
    selfSignedDescription: `${baseId}-self-signed-description`,
    loadError: `${baseId}-load-error`
  };
  const [enabled, setEnabled] = useState(false);
  const [apiUrl, setApiUrl] = useState('');
  const [model, setModel] = useState('');
  const [allowSelfSigned, setAllowSelfSigned] = useState(false);
  // What the server holds, as last read or saved.
  const [saved, setSaved] = useState<AiSettingsView | null>(null);
  const [keyMode, setKeyMode] = useState<KeyMode>('keep');
  const [keyDraft, setKeyDraft] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>(NO_ERRORS);
  const [busy, setBusy] = useState<'save' | 'test' | 'switch' | null>(null);
  const [message, setMessage] = useState<CardMessage | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState<Notice>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // Set by the first edit: settings that arrive after it must not overwrite
  // what the admin has started to change.
  const edited = useRef(false);
  const urlRef = useRef<HTMLInputElement>(null);
  const keyRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  // The control that takes the keyboard once it is drawn: the field a refusal
  // is about, or the key control that replaces the button just pressed.
  const focusNext = useRef<'url' | 'key' | 'replace' | 'keep' | null>(null);

  const keyStored = !!saved?.apiKeySet;
  const keyFieldShown = !keyStored || keyMode === 'replace';
  // A stored key kept while the address moves to another server: never sent there.
  const keyMoves = keyStored && keyMode === 'keep' && saved !== null
    && aiApiOrigin(apiUrl) !== aiApiOrigin(saved.apiUrl);

  useLayoutEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    ({ url: urlRef, key: keyRef, replace: replaceRef, keep: keepRef })[target].current?.focus();
  }, [fieldErrors, keyMode]);

  const showStored = (view: AiSettingsView) => {
    setSaved(view);
    setEnabled(view.enabled);
    setApiUrl(view.apiUrl);
    setModel(view.model);
    setAllowSelfSigned(view.allowSelfSignedCerts);
    setKeyMode('keep');
    setKeyDraft('');
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await loadAiSettings(sessionToken);
      if (cancelled) return;
      if (result.status === 'failed') {
        setLoadError(result.notice);
        setLoadState('failed');
        return;
      }
      setLoadError(null);
      setLoadState('loaded');
      if (edited.current) {
        setSaved(result.data);
        return;
      }
      showStored(result.data);
    })();
    return () => { cancelled = true; };
  }, [sessionToken, loadAttempt]);

  const retryLoad = () => {
    if (loadState === 'loading') return;
    setLoadState('loading');
    setLoadAttempt(attempt => attempt + 1);
  };

  const edit = () => {
    edited.current = true;
    setMessage(null);
  };

  // The form as a change to send, or null once a refusal is on screen.
  const formChange = (enabledValue: boolean): AiSettingsChange | null => {
    const errors: FieldErrors = { url: null, key: null };
    const url = parseAiApiUrl(apiUrl);
    if (url === null || (enabledValue && !url)) errors.url = { key: 'admin.ai.urlInvalid' };

    const change: AiSettingsChange = { enabled: enabledValue, apiUrl: url ?? '', model: model.trim(), allowSelfSignedCerts: allowSelfSigned };
    if (keyStored && keyMode === 'remove') {
      change.apiKey = null;
    } else if (keyFieldShown && keyDraft.trim()) {
      const key = parseAiApiKey(keyDraft);
      if (key === null) errors.key = { key: 'admin.ai.keyInvalid' };
      else change.apiKey = key;
    } else if (keyStored && keyMode === 'replace') {
      errors.key = { key: 'admin.ai.keyEmpty' };
    } else if (keyMoves) {
      errors.key = { key: 'admin.ai.keyRequired' };
    }

    if (errors.url || errors.key) {
      focusNext.current = errors.url ? 'url' : keyFieldShown ? 'key' : 'replace';
      setFieldErrors(errors);
      return null;
    }
    setFieldErrors(NO_ERRORS);
    return change;
  };

  // A refusal of the route itself, said where it belongs.
  const showRefusal = (code: string | null, notice: Exclude<Notice, null>) => {
    if (code === 'invalid_ai_api_url') {
      focusNext.current = 'url';
      setFieldErrors({ url: notice, key: null });
    } else if (code === 'invalid_ai_api_key' || code === 'ai_api_key_required') {
      focusNext.current = keyFieldShown ? 'key' : 'replace';
      setFieldErrors({ url: null, key: notice });
    } else {
      setMessage({ kind: 'error', notice });
    }
  };

  const save = async () => {
    if (busy || loadState !== 'loaded') return;
    setMessage(null);
    const change = formChange(enabled);
    if (!change) return;
    setBusy('save');
    const result = await saveAiSettings(sessionToken, change);
    setBusy(null);
    if (result.status === 'failed') {
      showRefusal(result.code, result.notice);
      return;
    }
    showStored(result.data);
    setMessage({ kind: 'saved' });
  };

  const test = async () => {
    if (busy || loadState !== 'loaded') return;
    setMessage(null);
    const change = formChange(true);
    if (!change) return;
    setBusy('test');
    const stored = await saveAiSettings(sessionToken, change);
    if (stored.status === 'failed') {
      setBusy(null);
      showRefusal(stored.code, stored.notice);
      return;
    }
    showStored(stored.data);
    const result = await testAiSettings(sessionToken);
    setBusy(null);
    setMessage(result.status === 'ok'
      ? { kind: 'tested', response: result.data.response }
      : { kind: 'error', notice: result.notice });
  };

  const toggle = async () => {
    if (busy) return;
    edit();
    const next = !enabled;
    setEnabled(next);
    // Turning the AI on asks for the form first; turning it off saves that
    // alone, whatever the fields hold.
    if (next) return;
    setFieldErrors(NO_ERRORS);
    setBusy('switch');
    const result = await saveAiSettings(sessionToken, { enabled: false });
    setBusy(null);
    if (result.status === 'failed') {
      setEnabled(true);
      setMessage({ kind: 'error', notice: result.notice });
      return;
    }
    setSaved(result.data);
  };

  const loadFailed = loadState === 'failed' && !!loadError;
  // A button busy with its own request is aria-disabled, never disabled (the
  // keyboard stays on it), and drawn in colours of its own, never faded. With
  // no address, Test and Save are disabled, as they always were: the AI cannot
  // be on without one.
  const noAddress = !apiUrl.trim();
  const BUSY = 'aria-disabled:bg-slate-200 aria-disabled:text-slate-600 aria-disabled:shadow-none aria-disabled:border-slate-200';
  const keyDescribedBy = [ids.keyHint, keyMoves ? ids.keyMoved : null, fieldErrors.key ? ids.keyError : null].filter(Boolean).join(' ');

  const keyError = fieldErrors.key && (
    <p id={ids.keyError} role="alert" className="text-xs text-rose-700">{noticeText(fieldErrors.key, t)}</p>
  );

  return (
    <section aria-labelledby={ids.title} className={`${CARD} p-6 mb-6`}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 id={ids.title} className={ADMIN_CARD_TITLE}>
              <span className={SETTING_ICON} aria-hidden="true">smart_toy</span>
              {t('admin.ai.title')}
            </h2>
            <p className="text-sm text-slate-500 mt-1">{t('admin.ai.description')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={t('admin.ai.title')}
            onClick={() => { void toggle(); }}
            className={adminSwitchTrack(enabled)}
          >
            <span className={adminSwitchKnob(enabled)} />
          </button>
        </div>

        {enabled && (
          <div className="flex flex-col gap-3 border-t border-slate-200 pt-4">
            <div className="flex flex-col gap-2">
              <label htmlFor={ids.url} className={FIELD_LABEL}>{t('admin.ai.apiUrlLabel')} <span className="text-rose-700">*</span></label>
              <input
                ref={urlRef}
                id={ids.url}
                type="url"
                value={apiUrl}
                maxLength={AI_API_URL_MAX_LENGTH}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={fieldErrors.url ? true : undefined}
                aria-describedby={[ids.urlHint, fieldErrors.url ? ids.urlError : null].filter(Boolean).join(' ')}
                onChange={(e) => {
                  edit();
                  setApiUrl(e.target.value);
                  setFieldErrors(errors => ({ ...errors, url: null }));
                }}
                placeholder={t('admin.ai.apiUrlPlaceholder')}
                className={`${FIELD} text-sm aria-invalid:border-rose-600`}
              />
              <p id={ids.urlHint} className="text-xs text-slate-500">{t('admin.ai.apiUrlHint')}</p>
              {fieldErrors.url && (
                <p id={ids.urlError} role="alert" className="text-xs text-rose-700">{noticeText(fieldErrors.url, t)}</p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              {keyFieldShown ? (
                <>
                  <label htmlFor={ids.key} className={FIELD_LABEL}>{t('admin.ai.apiKeyLabel')}</label>
                  <input
                    ref={keyRef}
                    id={ids.key}
                    type="password"
                    value={keyDraft}
                    maxLength={AI_API_KEY_MAX_LENGTH}
                    autoComplete="new-password"
                    spellCheck={false}
                    aria-invalid={fieldErrors.key ? true : undefined}
                    aria-describedby={keyDescribedBy}
                    onChange={(e) => {
                      edit();
                      setKeyDraft(e.target.value);
                      setFieldErrors(errors => ({ ...errors, key: null }));
                    }}
                    placeholder={keyStored ? undefined : t('admin.ai.apiKeyPlaceholder')}
                    className={`${FIELD} text-sm aria-invalid:border-rose-600`}
                  />
                  <p id={ids.keyHint} className="text-xs text-slate-500">
                    {t(keyStored ? 'admin.ai.keyReplaceHint' : 'admin.ai.apiKeyHint')}
                  </p>
                  {keyError}
                  {keyStored && (
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          edit();
                          focusNext.current = 'replace';
                          setKeyMode('keep');
                          setKeyDraft('');
                          setFieldErrors(errors => ({ ...errors, key: null }));
                        }}
                        className={`${SECONDARY_BUTTON} px-3 py-1.5 text-sm`}
                      >
                        {t('admin.ai.keepKey')}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div role="group" aria-labelledby={ids.keyLabel} className="flex flex-col gap-2">
                  <p id={ids.keyLabel} className={FIELD_LABEL}>{t('admin.ai.apiKeyLabel')}</p>
                  <p id={ids.keyHint} className="text-sm text-slate-700">
                    {t(keyMode === 'remove' ? 'admin.ai.keyRemoveHint' : 'admin.ai.keySaved')}
                  </p>
                  {keyMoves && (
                    <p id={ids.keyMoved} className="flex items-start gap-1 text-xs text-amber-800">
                      <span className="material-symbols-outlined text-sm! leading-none" aria-hidden="true">warning</span>
                      {t('admin.ai.keyMovedWarning')}
                    </p>
                  )}
                  {keyError}
                  <div className="flex flex-wrap gap-2">
                    {keyMode === 'remove' ? (
                      <button
                        ref={keepRef}
                        type="button"
                        onClick={() => {
                          edit();
                          focusNext.current = 'replace';
                          setKeyMode('keep');
                        }}
                        className={`${SECONDARY_BUTTON} px-3 py-1.5 text-sm`}
                      >
                        {t('admin.ai.keepKey')}
                      </button>
                    ) : (
                      <>
                        <button
                          ref={replaceRef}
                          type="button"
                          aria-describedby={keyDescribedBy}
                          onClick={() => {
                            edit();
                            focusNext.current = 'key';
                            setKeyMode('replace');
                            setFieldErrors(errors => ({ ...errors, key: null }));
                          }}
                          className={`${SECONDARY_BUTTON} px-3 py-1.5 text-sm`}
                        >
                          {t('admin.ai.replaceKey')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            edit();
                            focusNext.current = 'keep';
                            setKeyMode('remove');
                            setFieldErrors(errors => ({ ...errors, key: null }));
                          }}
                          className={`${SECONDARY_BUTTON} px-3 py-1.5 text-sm`}
                        >
                          {t('admin.ai.removeKey')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor={ids.model} className={FIELD_LABEL}>{t('admin.ai.modelLabel')}</label>
              <input
                id={ids.model}
                type="text"
                value={model}
                maxLength={AI_MODEL_MAX_LENGTH}
                aria-describedby={ids.modelHint}
                onChange={(e) => {
                  edit();
                  setModel(e.target.value);
                }}
                placeholder={t('admin.ai.modelPlaceholder')}
                className={`${FIELD} text-sm`}
              />
              <p id={ids.modelHint} className="text-xs text-slate-500">{t('admin.ai.modelHint')}</p>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 pt-3">
              <div>
                <h3 className={ADMIN_SETTING_TITLE}>
                  <span className={ADMIN_SUBTITLE_ICON} aria-hidden="true">verified_user</span>
                  {t('admin.ai.selfSignedTitle')}
                </h3>
                <p id={ids.selfSignedDescription} className="text-xs text-slate-500 mt-1">{t('admin.ai.selfSignedDescription')}</p>
              </div>
              {/* Described, as Jira's own self-signed switch is: the console
                  draws two of that name. */}
              <button
                type="button"
                role="switch"
                aria-checked={allowSelfSigned}
                aria-label={t('admin.ai.selfSignedTitle')}
                aria-describedby={ids.selfSignedDescription}
                onClick={() => {
                  edit();
                  setAllowSelfSigned(on => !on);
                }}
                className={adminSwitchTrack(allowSelfSigned)}
              >
                <span className={adminSwitchKnob(allowSelfSigned)} />
              </button>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => { void test(); }}
                disabled={noAddress}
                aria-disabled={busy !== null || loadState !== 'loaded' ? true : undefined}
                aria-describedby={loadFailed ? ids.loadError : undefined}
                className={`${SECONDARY_BUTTON} px-4 py-2 text-sm aria-disabled:cursor-wait ${BUSY}`}
              >
                <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">{busy === 'test' ? 'sync' : 'science'}</span>
                {busy === 'test' ? t('admin.ai.testing') : t('admin.ai.test')}
              </button>
              <button
                type="button"
                onClick={() => { void save(); }}
                disabled={noAddress}
                aria-disabled={busy !== null || loadState !== 'loaded' ? true : undefined}
                aria-describedby={loadFailed ? ids.loadError : undefined}
                className={`${PRIMARY_BUTTON} px-4 py-2 text-sm ${BUSY} ${loadFailed ? 'aria-disabled:cursor-not-allowed' : 'aria-disabled:cursor-wait'}`}
              >
                <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">{busy === 'save' ? 'sync' : 'save'}</span>
                {busy === 'save' ? t('admin.saving') : t('admin.ai.save')}
              </button>
            </div>
          </div>
        )}

        <div role="status" className="flex flex-col gap-2">
          {loadFailed && (
            <p id={ids.loadError} className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              {noticeText(loadError, t)}
            </p>
          )}
          {message && (
            <p className={`rounded-lg border p-3 text-sm ${message.kind === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
              {message.kind === 'saved' && t('admin.ai.saved')}
              {message.kind === 'tested' && t('admin.ai.testSucceeded', { response: message.response })}
              {message.kind === 'error' && noticeText(message.notice, t)}
            </p>
          )}
        </div>
        {/* Kept while a new read runs, so the keyboard stays on it. */}
        {(loadFailed || (loadState === 'loading' && loadAttempt > 0)) && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={retryLoad}
              aria-disabled={loadState === 'loading' ? true : undefined}
              className={`${SECONDARY_BUTTON} px-4 py-2 text-sm aria-disabled:cursor-wait ${BUSY}`}
            >
              {t('admin.ai.retry')}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};

export default AiSettingsCard;

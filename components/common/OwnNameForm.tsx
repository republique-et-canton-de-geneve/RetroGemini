import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cleanMemberName, MEMBER_NAME_MAX_LENGTH } from '../../utils/memberName.js';
import { FIELD_BOX } from '../dashboard/dashboardLook';
import { useTranslation } from '../../i18n/I18nContext';
import { noticeFromError, noticeText, type Notice } from '../../i18n/notice';

/**
 * The person's own name, as a field and a Save button (AGENTS.md, *Avatars*,
 * "Your own name"). It sits in the avatar picker, beside the big avatar, when
 * the opener can store a name (`AvatarPicker`'s `onRename`), and it writes
 * through `onRename` and nothing else, so it knows no route and no session.
 *
 * - The name is judged by the shared rule (`utils/memberName.js`) before
 *   anything is sent, and what the rule cleaned is what is sent: an empty or
 *   too long name is refused in words, on the field.
 * - Nothing is sent while the name is the stored one, its spacing aside, and
 *   one write runs at a time: Save says so with `aria-disabled`, so it keeps
 *   its place in the tab order and its name.
 * - Every outcome is said next to the field: "Saving…" and "Name saved." in a
 *   status line, a refusal in an alert the field points to
 *   (`aria-describedby`, `aria-invalid`), which goes as soon as the person
 *   types again. A refusal is kept as what to say (`Notice`), so it follows a
 *   change of language.
 * - A name stored elsewhere (the person's other device, read by a refresh)
 *   replaces the field's text only while that text is the stored name, and
 *   the answer to this form's own write only while the text is still what
 *   was sent: a draft being typed is never taken away.
 */

interface Props {
  /** The stored name. */
  name: string;
  /** Stores a name; resolves with the name stored (the server's word), rejects when none was. */
  onRename: (name: string) => Promise<string | void>;
  /** True while nothing can be stored (the session reconnects, the credential was revoked). */
  disabled?: boolean;
  /** Take the focus when it opens: the dialog was opened to change the name. */
  focusOnOpen?: boolean;
}

// The picker's own outline (AvatarPicker: a solid one, which forced colours keep).
const FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';
// The picker's Done button, at the field's height, with a resting look of its
// own while it cannot save (never a fade, which no contrast check can read).
const SAVE_BUTTON = `shrink-0 rounded-lg px-3 py-2 text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 btn-brand-glow active:bg-indigo-800 aria-disabled:bg-slate-200 aria-disabled:hover:bg-slate-200 aria-disabled:text-slate-600 aria-disabled:shadow-none aria-disabled:cursor-not-allowed ${FOCUS_RING}`;

const OwnNameForm: React.FC<Props> = ({ name, onRename, disabled = false, focusOnOpen = false }) => {
  const { t } = useTranslation();
  const baseId = useId();
  const fieldId = `${baseId}-field`;
  const errorId = `${baseId}-error`;

  const [draft, setDraft] = useState(name);
  const [stored, setStored] = useState(name);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<Notice>(null);

  const fieldRef = useRef<HTMLInputElement>(null);
  // Opened to change the name (the pencil of the person's own row): the field
  // takes the focus, and ModalDialog leaves it to content that took it. An
  // effect rather than React's `autoFocus`, which runs once: React's strict
  // double run (the development build) then unmounts the dialog's effects
  // once, ModalDialog's cleanup gives the focus back to the opener, and the
  // dialog focused its first control instead. An effect runs again after it.
  useLayoutEffect(() => {
    if (focusOnOpen) fieldRef.current?.focus();
    // Once, on opening: a later change of the prop moves nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const inFlight = useRef(false);
  const onRenameRef = useRef(onRename);
  onRenameRef.current = onRename;
  // Whether the form is still on screen: a write that lands after a sign-out
  // or a close says nothing.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The stored name the field is based on: the opener's word, or this form's
  // last write, whichever came last.
  const storedRef = useRef(name);
  useEffect(() => {
    const previous = storedRef.current;
    if (previous === name) return;
    storedRef.current = name;
    setStored(name);
    setDraft((current) => (current === previous ? name : current));
  }, [name]);

  const cleaned = cleanMemberName(draft);
  const unchanged = cleaned.ok && cleaned.name === stored;
  const blocked = disabled || saving || unchanged;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled || inFlight.current) return;
    const judged = cleanMemberName(draft);
    if (judged.ok === false) {
      setSaved(false);
      setError(judged.reason === 'too_long'
        ? { key: 'avatars.ownName.tooLong', params: { max: MEMBER_NAME_MAX_LENGTH } }
        : { key: 'avatars.ownName.empty' });
      fieldRef.current?.focus();
      return;
    }
    if (judged.name === storedRef.current) return;

    // What the field held when it was sent. The field stays open while the
    // write runs (the rollout's retries can take seconds), and its answer
    // replaces the text only while the text is still this.
    const sent = draft;
    inFlight.current = true;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const answered = await onRenameRef.current(judged.name);
      if (!mounted.current) return;
      const storedName = typeof answered === 'string' && answered ? answered : judged.name;
      storedRef.current = storedName;
      setStored(storedName);
      setDraft((current) => (current === sent ? storedName : current));
      setSaved(true);
    } catch (err) {
      if (!mounted.current) return;
      setError(noticeFromError(err, { key: 'errors.unknown' }));
      // Back on the field, which the alert names: the name is what to change.
      fieldRef.current?.focus();
    } finally {
      inFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const status = saving ? t('avatars.ownName.saving') : saved ? t('avatars.ownName.saved') : '';

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-1 min-w-0">
      <label htmlFor={fieldId} className="text-xs font-semibold text-slate-700">{t('avatars.ownName.label')}</label>
      <div className="flex items-center gap-2 min-w-0">
        <input
          ref={fieldRef}
          id={fieldId}
          type="text"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
            setSaved(false);
          }}
          maxLength={MEMBER_NAME_MAX_LENGTH}
          autoComplete="name"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={`min-w-0 flex-1 text-sm font-semibold ${FIELD_BOX} aria-invalid:border-rose-600`}
        />
        <button type="submit" aria-disabled={blocked || undefined} className={SAVE_BUTTON}>
          {t('avatars.ownName.save')}
        </button>
      </div>
      <p role="status" className="text-xs text-slate-600">{status}</p>
      {error && <p id={errorId} role="alert" className="text-xs font-medium text-rose-800">{noticeText(error, t)}</p>}
    </form>
  );
};

export default OwnNameForm;

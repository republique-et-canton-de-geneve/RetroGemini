import React, { useId, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { KudosKind, SessionKudos } from '../../../types';
import { KUDOS_KINDS, KUDOS_MESSAGE_MAX_LENGTH, KUDOS_PER_RECIPIENT_MAX, cleanKudosMessage } from '../../../utils/kudos.js';
import {
  ERROR_NOTICE,
  FIELD,
  FIELD_LABEL,
  PRIMARY_BUTTON,
  SECTION_LABEL,
  SWITCH_KNOB,
  SWITCH_OFF,
  SWITCH_ON,
  SWITCH_TRACK
} from '../../dashboard/dashboardLook';
import { KUDOS_KIND_LOOK } from './kudosKinds';

/**
 * The kudos tool of a session (docs/agents/session-tools.md): the
 * facilitator's switch, the form that gives one, and the session's kudos,
 * newest first. Presentational: useKudosTool holds the writes.
 */

export type KudosSendResult = 'sent' | 'self' | 'limit' | 'full';

interface Props {
  /** The session's kudos, newest first. */
  kudos: SessionKudos[];
  /** Whom the viewer may thank, in the order the list offers them. */
  recipients: { id: string; name: string }[];
  /** A person's name, for a recipient or a sender. */
  nameOf: (userId: string) => string;
  /** False in an anonymous session: nobody reads who sent a kudos there. */
  showSenders: boolean;
  currentUserId: string;
  /** How many kudos the viewer has given each person in this session. */
  sentTo: (userId: string) => number;
  isFacilitator: boolean;
  isLive: boolean;
  /** The facilitator turned kudos off for this session. */
  disabled: boolean;
  onSend: (kind: KudosKind, toId: string, message: string) => KudosSendResult;
  onToggle: (disabled: boolean) => void;
}

const FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';
// A kind is a radio drawn as a tile: its icon and its word, the chosen one
// outlined in the brand's colour and marked with a tick, never by colour alone.
const KIND_TILE = 'relative flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold cursor-pointer transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo-600';
const KIND_ON = 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-600';
const KIND_OFF = 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50';

const KudosPanel: React.FC<Props> = ({
  kudos,
  recipients,
  nameOf,
  showSenders,
  currentUserId,
  sentTo,
  isFacilitator,
  isLive,
  disabled,
  onSend,
  onToggle
}) => {
  const { t } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const [kind, setKind] = useState<KudosKind>('thanks');
  const [toId, setToId] = useState('');
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState<{ tone: 'status' | 'error'; text: string } | null>(null);

  const recipient = recipients.find((person) => person.id === toId);
  const limitReached = !!recipient && sentTo(recipient.id) >= KUDOS_PER_RECIPIENT_MAX;
  const canSend = isLive && !disabled && !!recipient && !limitReached;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSend || !recipient) return;
    const result = onSend(kind, recipient.id, cleanKudosMessage(message));
    if (result === 'sent') {
      setNotice({ tone: 'status', text: t('kudos.sent', { name: recipient.name }) });
      setToId('');
      setMessage('');
    } else if (result === 'full') {
      setNotice({ tone: 'error', text: t('kudos.full') });
    } else {
      setNotice(null);
    }
  };

  const kindLabel = (value: KudosKind) => t(KUDOS_KIND_LOOK[value].label);

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">{showSenders ? t('kudos.intro') : t('kudos.introAnonymous')}</p>

      {isFacilitator && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="min-w-0">
            <p id={`${baseId}-switch`} className="text-sm font-semibold text-slate-900">{t('kudos.switch')}</p>
            <p id={`${baseId}-switch-hint`} className="text-xs text-slate-600 mt-0.5">{t('kudos.switchHint')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!disabled}
            aria-labelledby={`${baseId}-switch`}
            aria-describedby={`${baseId}-switch-hint`}
            disabled={!isLive}
            onClick={() => onToggle(!disabled)}
            className={`${SWITCH_TRACK} ${disabled ? SWITCH_OFF : SWITCH_ON} ${FOCUS_RING} disabled:cursor-not-allowed`}
            data-testid="kudos-switch"
          >
            <span className={`${SWITCH_KNOB} ${disabled ? '' : 'translate-x-5'}`} />
          </button>
        </div>
      )}

      {disabled ? (
        <p className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700" data-testid="kudos-off">{t('kudos.off')}</p>
      ) : (
        <form onSubmit={submit} className="space-y-3" aria-labelledby={`${baseId}-form`}>
          <h3 id={`${baseId}-form`} className="sr-only">{t('kudos.send')}</h3>
          <fieldset>
            <legend className={`${FIELD_LABEL} mb-1.5`}>{t('kudos.kindLegend')}</legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {KUDOS_KINDS.map((value: KudosKind) => {
                const chosen = value === kind;
                return (
                  <label key={value} className={`${KIND_TILE} ${chosen ? KIND_ON : KIND_OFF}`}>
                    <input
                      type="radio"
                      name={`${baseId}-kind`}
                      value={value}
                      checked={chosen}
                      onChange={() => setKind(value)}
                      // Drawn by its tile; the brand accent all the same (fieldEdgeContrast.test.ts).
                      className="sr-only accent-indigo-600"
                    />
                    <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">{KUDOS_KIND_LOOK[value].icon}</span>
                    <span className="min-w-0">{kindLabel(value)}</span>
                    {chosen && <span className="material-symbols-outlined ml-auto text-base! leading-none" aria-hidden="true">check</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="space-y-1.5">
            <label htmlFor={`${baseId}-to`} className={FIELD_LABEL}>{t('kudos.recipient')}</label>
            {recipients.length === 0 ? (
              <p className="text-sm text-slate-600">{t('kudos.noRecipient')}</p>
            ) : (
              <select
                id={`${baseId}-to`}
                value={toId}
                onChange={(event) => {
                  setToId(event.target.value);
                  setNotice(null);
                }}
                className={FIELD}
                aria-describedby={limitReached ? `${baseId}-limit` : undefined}
                disabled={!isLive}
              >
                <option value="">{t('kudos.recipientPlaceholder')}</option>
                {recipients.map((person) => (
                  <option key={person.id} value={person.id}>{person.name}</option>
                ))}
              </select>
            )}
            {limitReached && recipient && (
              <p id={`${baseId}-limit`} className="text-xs font-medium text-slate-700" data-testid="kudos-limit">
                {t('kudos.limit', { name: recipient.name })}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${baseId}-message`} className={FIELD_LABEL}>{t('kudos.message')}</label>
            <input
              id={`${baseId}-message`}
              type="text"
              value={message}
              maxLength={KUDOS_MESSAGE_MAX_LENGTH}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={t('kudos.messagePlaceholder')}
              className={FIELD}
              disabled={!isLive}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={`${PRIMARY_BUTTON} px-4 py-2`} disabled={!canSend}>
              <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">{KUDOS_KIND_LOOK[kind].icon}</span>
              {t('kudos.send')}
            </button>
            {!isLive && <p className="text-xs text-slate-600">{t('kudos.offline')}</p>}
          </div>
          {/* Said politely once sent; an error is an alert. Both rendered empty first, so the change is read. */}
          <p role="status" className="text-sm text-emerald-800 min-h-0">{notice?.tone === 'status' ? notice.text : ''}</p>
          {notice?.tone === 'error' && <p role="alert" className={ERROR_NOTICE}>{notice.text}</p>}
        </form>
      )}

      <section aria-labelledby={`${baseId}-list`}>
        <h3 id={`${baseId}-list`} className={`${SECTION_LABEL} mb-2`}>{t('kudos.list')}</h3>
        {kudos.length === 0 ? (
          <p className="text-sm text-slate-600">{t('kudos.none')}</p>
        ) : (
          <ul className="space-y-2" data-testid="session-kudos">
            {kudos.map((entry) => {
              const look = KUDOS_KIND_LOOK[entry.kind];
              const text = cleanKudosMessage(entry.message);
              const recipientName = entry.toId === currentUserId ? t('kudos.you') : nameOf(entry.toId);
              return (
                <li key={entry.id} className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5" data-kudos-id={entry.id}>
                  <span className="material-symbols-outlined mt-0.5 text-xl! leading-none text-indigo-700" aria-hidden="true">{look.icon}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 wrap-break-word">
                      {t('kudos.entry', { kind: t(look.label), recipient: recipientName })}
                    </p>
                    {text && <p className="text-sm text-slate-700 wrap-break-word mt-0.5">{text}</p>}
                    {showSenders && (
                      <p className="text-xs text-slate-600 mt-0.5">
                        {entry.fromId === currentUserId ? t('kudos.fromYou') : t('kudos.from', { name: nameOf(entry.fromId) })}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

export default KudosPanel;

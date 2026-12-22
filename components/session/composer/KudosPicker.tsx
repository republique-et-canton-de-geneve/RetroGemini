import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { noticeText } from '../../../i18n/notice';
import type { KudosKind } from '../../../types';
import { matchesSearch } from '../../../utils/boardView';
import { KUDOS_KINDS } from '../../../utils/kudos.js';
import { ERROR_NOTICE, FIELD } from '../../dashboard/dashboardLook';
import { KudosBadge } from '../kudos/KudosBubble';
import { KUDOS_KIND_LOOK } from '../kudos/kudosKinds';
import type { KudosPerson, KudosRecipientGroup } from '../kudos/kudosRecipients';
import type { Refusal } from '../tools/cardExtras';
import { moveInList } from './listKeys';

/**
 * The kudos a new card can give (CardComposer), as TeamRetro asks for them:
 * the six kinds as badges, "Thank you" chosen, then the people, all listed
 * under a search field. One press on a person chooses them and closes the
 * panel; a person who may not be thanked now is said why, the panel left open.
 *
 * The people are the kudos tool's (kudosRecipients.ts), their groups labelled
 * as its form labels them. The search takes the keyboard as the panel opens
 * where something hovers; on a phone it would cover the list with the
 * keyboard, so there the reader taps it when they want it.
 */

interface Props {
  id: string;
  recipients: KudosRecipientGroup[];
  /** Why this person may not be thanked now; null when they may. */
  refusalOf: (toId: string) => Refusal | null;
  /** The person's face, drawn beside their name. */
  faceOf: (person: KudosPerson) => React.ReactNode;
  onChoose: (kind: KudosKind, toId: string) => void;
}

// A kind is a radio drawn as a tile, the chosen one outlined in the brand's
// colour and ticked, never by colour alone. Its badge stands over its word, two
// tiles to a line once the longest word ("Congratulations", 93px in Geist and
// 109px in the wide fallback font) fits half the panel, three from 24rem; in
// a column narrower than that, one to a line, the word beside its badge
// (e2e/i18n.spec.ts measures them all, in both languages).
const TILES = 'grid grid-cols-1 gap-1 @[14.75rem]:grid-cols-2 @[14.75rem]:gap-1.5 @sm:grid-cols-3';
const TILE = 'relative flex min-w-0 items-center gap-2 rounded-lg border px-1.5 py-0.5 text-xs font-semibold cursor-pointer transition-colors @[14.75rem]:flex-col @[14.75rem]:gap-1 @[14.75rem]:px-0.5 @[14.75rem]:py-1.5 @[14.75rem]:text-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo-600';
const TILE_ON = 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-600';
const TILE_OFF = 'border-slate-200 bg-white text-slate-700 hover:border-slate-400';
const PERSON = 'flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-sm font-medium text-slate-900 hover:bg-indigo-50 hover:text-indigo-800 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600';
const GROUP_LABEL = {
  inSession: 'kudos.recipientGroup.inSession',
  otherMembers: 'kudos.recipientGroup.otherMembers'
} as const;

const hasHover = () => typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover)').matches;

const KudosPicker: React.FC<Props> = ({ id, recipients, refusalOf, faceOf, onChoose }) => {
  const { t, tp } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const [kind, setKind] = useState<KudosKind>('thanks');
  const [query, setQuery] = useState('');
  // Numbered, so the same reason given again is said again.
  const [refusal, setRefusal] = useState<{ notice: Refusal; id: number } | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (hasHover()) searchRef.current?.focus();
  }, []);

  const found = recipients
    .map((group) => ({ ...group, people: group.people.filter((person) => matchesSearch(person.name, query)) }))
    .filter((group) => group.people.length > 0);
  const count = found.reduce((sum, group) => sum + group.people.length, 0);

  const choose = (person: KudosPerson) => {
    const notice = refusalOf(person.id);
    if (notice) setRefusal((previous) => ({ notice, id: (previous?.id ?? 0) + 1 }));
    else onChoose(kind, person.id);
  };

  return (
    <div id={id} role="group" aria-label={t('kudos.tab')} className="@container mt-2 space-y-2 border-t border-slate-200 pt-2">
      <fieldset className="min-w-0">
        <legend className="sr-only">{t('kudos.kindLegend')}</legend>
        <div className={TILES}>
          {(KUDOS_KINDS as KudosKind[]).map((value) => {
            const chosen = value === kind;
            return (
              <label key={value} className={`${TILE} ${chosen ? TILE_ON : TILE_OFF}`}>
                <input
                  type="radio"
                  name={`${baseId}-kind`}
                  value={value}
                  checked={chosen}
                  onChange={() => setKind(value)}
                  // Drawn by its tile; the brand accent all the same (fieldEdgeContrast.test.ts).
                  className="sr-only accent-indigo-600"
                />
                <KudosBadge kind={value} small />
                <span className="max-w-full wrap-break-word" data-kudos-kind-word>{t(KUDOS_KIND_LOOK[value].label)}</span>
                {chosen && <span className="material-symbols-outlined absolute right-1 top-1 text-base! leading-none" aria-hidden="true" data-kudos-kind-tick>check</span>}
              </label>
            );
          })}
        </div>
      </fieldset>

      {recipients.length === 0 ? (
        <p className="text-sm text-slate-600">{t('kudos.noRecipient')}</p>
      ) : (
        <>
          <p className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
            {t('kudos.card.toWhom')}
            <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
          </p>
          <div className="relative">
            <span className="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-lg! leading-none text-slate-500" aria-hidden="true">search</span>
            <input
              ref={searchRef}
              type="search"
              value={query}
              autoComplete="off"
              spellCheck={false}
              placeholder={t('kudos.card.search')}
              aria-label={t('kudos.card.search')}
              aria-describedby={`${baseId}-found`}
              onChange={(event) => {
                setQuery(event.target.value);
                setRefusal(null);
              }}
              onKeyDown={(event) => {
                // One person left: Enter chooses them, as pressing them would.
                if (event.key === 'Enter' && count === 1) {
                  event.preventDefault();
                  choose(found[0].people[0]);
                  return;
                }
                moveInList(event, listRef.current, event.currentTarget);
              }}
              className={`${FIELD} pl-9! text-sm`}
            />
          </div>
          <p id={`${baseId}-found`} role="status" className={count === 0 ? 'text-sm text-slate-600' : 'sr-only'}>
            {count === 0 ? t('kudos.card.nobody') : tp('kudos.card.found', count)}
          </p>
          {refusal && <p key={refusal.id} role="alert" className={ERROR_NOTICE}>{noticeText(refusal.notice, t)}</p>}
          <div ref={listRef} className="max-h-56 space-y-2 overflow-y-auto">
            {found.map((group) => (
              <div key={group.kind}>
                {group.kind !== 'all' && (
                  <p id={`${baseId}-${group.kind}`} className="px-2 pb-0.5 text-xs font-semibold text-slate-600">{t(GROUP_LABEL[group.kind])}</p>
                )}
                <ul aria-labelledby={group.kind === 'all' ? undefined : `${baseId}-${group.kind}`}>
                  {group.people.map((person) => (
                    <li key={person.id}>
                      <button
                        type="button"
                        className={PERSON}
                        onClick={() => choose(person)}
                        onKeyDown={(event) => moveInList(event, listRef.current, searchRef.current)}
                      >
                        {faceOf(person)}
                        <span className="min-w-0 wrap-break-word">{person.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default KudosPicker;

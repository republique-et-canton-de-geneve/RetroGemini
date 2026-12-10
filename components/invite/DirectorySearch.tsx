import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { searchDirectory, type DirectoryPerson } from '../../services/directorySearch';
import {
  DIRECTORY_MAX_QUERY_LENGTH,
  directoryQueryLongEnough,
  directoryTerms
} from '../../utils/directoryQuery.js';

interface Props {
  teamId: string;
  /** Whether this person is picked (a team member's toggle, or the directory's): its result shows as chosen. */
  isChosen: (email: string) => boolean;
  /** Puts the person on the invitation, or takes them off it. */
  onToggle: (person: DirectoryPerson) => void;
}

// What the directory answered, for the query it was asked: null people when it
// could not be searched.
interface Answer {
  query: string;
  people: DirectoryPerson[] | null;
}

// Long enough for a word typed at an ordinary pace to be one search.
const SEARCH_DELAY_MS = 300;

const FIELD =
  'w-full rounded-lg border border-slate-400 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-500 outline-hidden focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15';

/**
 * The company directory in the invitation dialog (`docs/agents/directory.md`):
 * a field for a first or last name, and the people found, each a toggle that
 * puts them on the invitation (`aria-pressed`, as the team members' above).
 *
 * The status line under the field says, in words, what is happening: too
 * short, searching, how many were found, nobody, or a directory that cannot
 * be searched — the last two pointing to the address field below, which
 * always stays. The keyboard goes from the field to the results with the
 * arrows, as with Tab; Enter in the field never sends the invitations.
 */
const DirectorySearch: React.FC<Props> = ({ teamId, isChosen, onToggle }) => {
  const { t, tp } = useTranslation();
  const baseId = useId();
  const fieldId = `${baseId}-field`;
  const statusId = `${baseId}-status`;
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const resultRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const trimmed = query.trim();
  const searchable = directoryQueryLongEnough(directoryTerms(trimmed));

  useEffect(() => {
    if (!searchable) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchDirectory(teamId, trimmed, controller.signal)
        .then((people) => setAnswer({ query: trimmed, people }))
        .catch(() => {
          if (!controller.signal.aborted) setAnswer({ query: trimmed, people: null });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [teamId, trimmed, searchable]);

  // Only the answer to what the field holds now: an earlier one says nothing about it.
  const current = searchable && answer?.query === trimmed ? answer : null;
  const people = current?.people ?? [];

  const status = (): string => {
    if (!trimmed) return '';
    if (!searchable) return t('invite.directory.tooShort');
    if (!current) return t('invite.directory.searching');
    if (current.people === null) return t('invite.directory.unavailable');
    if (current.people.length === 0) return t('invite.directory.none', { query: trimmed });
    return tp('invite.directory.found', current.people.length);
  };

  const focusResult = (index: number) => {
    if (index < 0) {
      fieldRef.current?.focus();
      return;
    }
    resultRefs.current[Math.min(index, people.length - 1)]?.focus();
  };

  return (
    <div className="space-y-2">
      <label htmlFor={fieldId} className="block text-xs font-semibold text-slate-600">
        {t('invite.directory.label')}
      </label>
      <div className="relative">
        <span className="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-lg! leading-none text-slate-500" aria-hidden="true">
          search
        </span>
        <input
          ref={fieldRef}
          id={fieldId}
          type="search"
          value={query}
          maxLength={DIRECTORY_MAX_QUERY_LENGTH}
          autoComplete="off"
          spellCheck={false}
          placeholder={t('invite.directory.placeholder')}
          aria-describedby={statusId}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // The dialog's form sends the invitations on Enter: not from here.
            if (e.key === 'Enter') e.preventDefault();
            if (e.key === 'ArrowDown' && people.length > 0) {
              e.preventDefault();
              focusResult(0);
            }
          }}
          className={FIELD}
        />
      </div>
      <p id={statusId} role="status" className="min-h-4 text-xs text-slate-600">
        {status()}
      </p>
      {people.length > 0 && (
        <ul aria-label={t('invite.directory.label')} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {people.map((person, index) => {
            const chosen = isChosen(person.email);
            return (
              <li key={person.email}>
                <button
                  ref={(element) => {
                    resultRefs.current[index] = element;
                  }}
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => onToggle(person)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      focusResult(index + (e.key === 'ArrowDown' ? 1 : -1));
                    }
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition ${chosen ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-slate-800">{person.name}</span>
                    <span className="block truncate text-xs text-slate-600">{person.email}</span>
                  </span>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${chosen ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-400 bg-white text-white'}`}
                    aria-hidden="true"
                  >
                    {chosen && <span className="material-symbols-outlined text-base! leading-none">check</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default DirectorySearch;

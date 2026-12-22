import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';

/**
 * The search field of a board, and the status that says how many it finds
 * (utils/boardView.ts): on the open board's bar (BoardViewControls), on the
 * guided Brainstorm, Group and Vote bars, and on the Discuss bar for its
 * topics. It belongs to the person looking: nothing here is written to the
 * session. Two siblings, no box of its own, so each bar lays them out as it
 * lays out its other controls.
 */

interface Props {
  search: string;
  onSearch: (query: string) => void;
  /** How many the search finds, or null with no search. */
  resultCount: number | null;
  /** The field's accessible name: the cards by default. */
  label?: string;
}

const BoardSearch: React.FC<Props> = ({ search, onSearch, resultCount, label }) => {
  const { t, tp } = useTranslation();

  return (
    <>
      <div className="relative">
        <span className="material-symbols-outlined text-lg! leading-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" aria-hidden="true">search</span>
        <input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          onKeyDown={(e) => {
            // Escape empties the search, as in a browser's own field; it does
            // not reach the board, where it would put a held card down.
            if (e.key === 'Escape' && search) {
              e.stopPropagation();
              onSearch('');
            }
          }}
          aria-label={label ?? t('session.openBoard.search')}
          placeholder={t('session.openBoard.searchPlaceholder')}
          className="w-40 sm:w-48 text-sm bg-white border border-slate-400 rounded-lg pl-8 pr-2 py-1.5 text-slate-900 placeholder:text-slate-500 hover:border-slate-500 outline-hidden focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15"
        />
      </div>
      {/* Always in the page, empty with no search: a status region added (or
          shown) at the moment it has something to say is not reliably
          announced. Visually hidden while empty, so it takes no room. */}
      <span role="status" className={`text-xs font-medium text-slate-600 whitespace-nowrap ${resultCount === null ? 'sr-only' : ''}`}>
        {resultCount === null ? '' : tp('session.openBoard.searchResults', resultCount)}
      </span>
    </>
  );
};

export default BoardSearch;

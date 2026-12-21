import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import type { MessageKey } from '../../i18n/translate';
import { BOARD_SORTS, type BoardSort, toBoardSort } from '../../utils/boardView';
import BoardSearch from './BoardSearch';

/**
 * The search and the sort of an open board (utils/boardView.ts), on its bar.
 * Both belong to the person looking: nothing here is written to the session,
 * so two people can read the same board in two orders. The search is the one
 * the guided bars show too (BoardSearch).
 */

interface Props {
  search: string;
  onSearch: (query: string) => void;
  sort: BoardSort;
  onSort: (sort: BoardSort) => void;
  /** False while the facilitator hides the totals: the ranking would show them. */
  canSortByVotes: boolean;
  /** How many cards and groups the search finds, or null with no search. */
  resultCount: number | null;
}

const SORT_LABELS: Record<BoardSort, MessageKey> = {
  newest: 'session.openBoard.sortNewest',
  oldest: 'session.openBoard.sortOldest',
  votes: 'session.openBoard.sortVotes',
};

const BoardViewControls: React.FC<Props> = ({ search, onSearch, sort, onSort, canSortByVotes, resultCount }) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <BoardSearch search={search} onSearch={onSearch} resultCount={resultCount} />
      <div className="flex items-center gap-1">
        <span className="material-symbols-outlined text-lg! leading-none text-slate-500" aria-hidden="true">sort</span>
        <select
          aria-label={t('session.openBoard.sortBy')}
          value={sort}
          onChange={(e) => onSort(toBoardSort(e.target.value))}
          className="text-sm bg-white border border-slate-400 rounded-lg px-2 py-1.5 text-slate-800 font-semibold cursor-pointer hover:border-slate-500 outline-hidden focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15"
        >
          {BOARD_SORTS.map((option) => (
            <option key={option} value={option} disabled={option === 'votes' && !canSortByVotes}>
              {t(SORT_LABELS[option])}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
};

export default BoardViewControls;

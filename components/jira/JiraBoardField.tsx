import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { JiraBoard, JiraBoardLookup } from '../../types';
import { isJiraNumericId } from '../../utils/jira.js';
import { jiraService } from '../../services/jiraService';
import { useTranslation } from '../../i18n/I18nContext';
import { noticeFromError, noticeText, type Notice } from '../../i18n/notice';
import type { JiraTargetDraft } from './jiraTargetDraft';

interface Props {
  teamId: string;
  value: JiraTargetDraft;
  onChange: (draft: JiraTargetDraft) => void;
  idPrefix: string;
  inputClass: string;
}

// The board of one id, kept with the id it was read for: an answer, a
// "reading" or an error about an id the facilitator has since changed is not
// shown as being about the new one.
type Lookup =
  | { phase: 'idle' }
  | { phase: 'loading'; boardId: string }
  | { phase: 'loaded'; boardId: string; board: JiraBoardLookup }
  | { phase: 'error'; boardId: string; notice: Notice };

// The board the draft stores once Jira answered: a Scrum board as it is; a
// Kanban board with the column chosen, kept by its name and given the
// statuses Jira maps to it now, or without one until the facilitator chooses.
const boardAfterLoad = (read: JiraBoardLookup, current: JiraBoard | null): JiraBoard => {
  if (read.type === 'scrum') return { id: read.id, type: 'scrum', name: read.name };
  const kept = current?.id === read.id && current.type === 'kanban' && current.column
    ? read.columns.find(column => column.name === current.column?.name)
    : undefined;
  return { id: read.id, type: 'kanban', name: read.name, ...(kept ? { column: { name: kept.name, statusIds: [...kept.statusIds] } } : {}) };
};

/**
 * The team's board, at the end of the target form (`JiraTargetFields`):
 * where each issue goes once created. Optional.
 *
 *  - The id is typed as Jira shows it in the board's address, and read
 *    through `/jira/board` when the field is left (on mount too, for a stored
 *    board), so its kind and its columns are Jira's, read with the team's
 *    token. A malformed id is said beside the field and never sent.
 *  - A Scrum board says which sprint an issue would go into now (the active
 *    one, else the next one, or none, when the issues stay in the backlog),
 *    and, in the sub-task modes, that a sub-task goes wherever its parent is.
 *  - A Kanban board asks for its column, from the columns Jira maps statuses
 *    to. A stored column stays selectable by its name until the board is
 *    read; then it takes the statuses Jira maps to it now, or, when the board
 *    no longer has it, the status line says so and asks for another.
 *  - The board belongs to the id it was read for: changing the id forgets it
 *    at once, so a Save straight after typing cannot store another board's
 *    kind or column (`targetFromDraft` says to read it first).
 *  - Loading, Jira's refusal and what the board does are said in a status
 *    line tied to the field; "Read the board" comes back after a failed read.
 */
const JiraBoardField: React.FC<Props> = ({ teamId, value, onChange, idPrefix, inputClass }) => {
  const { t } = useTranslation();
  const [lookup, setLookup] = useState<Lookup>({ phase: 'idle' });
  const [idError, setIdError] = useState<Notice>(null);
  // A stored column the board read no longer has: said until another is chosen.
  const [lostColumn, setLostColumn] = useState<{ boardId: string; name: string } | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const latestRequest = useRef(0);
  const mounted = useRef(true);
  const loadedOnMount = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = useCallback(async (boardId: string) => {
    const request = ++latestRequest.current;
    setLookup({ phase: 'loading', boardId });
    try {
      const board = await jiraService.lookupBoard(teamId, boardId);
      if (!mounted.current || request !== latestRequest.current) return;
      setLookup({ phase: 'loaded', boardId, board });
      const draft = valueRef.current;
      if (draft.boardId.trim() !== boardId) return;
      const next = boardAfterLoad(board, draft.board);
      const storedColumn = draft.board?.id === boardId && draft.board.type === 'kanban' ? draft.board.column?.name : undefined;
      if (storedColumn && !(next.type === 'kanban' && next.column)) setLostColumn({ boardId, name: storedColumn });
      if (JSON.stringify(next) !== JSON.stringify(draft.board)) onChangeRef.current({ ...draft, board: next });
    } catch (err) {
      if (!mounted.current || request !== latestRequest.current) return;
      setLookup({ phase: 'error', boardId, notice: noticeFromError(err, { raw: 'unknown_error' }) });
    }
  }, [teamId]);

  // A stored board says what it does as soon as the form opens.
  useEffect(() => {
    if (loadedOnMount.current) return;
    loadedOnMount.current = true;
    const boardId = value.boardId.trim();
    if (isJiraNumericId(boardId)) void load(boardId);
  }, [load, value.boardId]);

  const boardId = value.boardId.trim();
  const idIsValid = isJiraNumericId(boardId);
  const current = lookup.phase !== 'idle' && lookup.boardId === boardId ? lookup : null;
  const read = current?.phase === 'loaded' ? current.board : null;
  const board = value.board && value.board.id === boardId ? value.board : null;
  const kind = read?.type ?? board?.type ?? null;
  const storedName = read?.name ?? board?.name;
  const name = storedName ?? boardId;

  const commit = () => {
    if (!boardId) {
      setIdError(null);
      return;
    }
    if (!idIsValid) {
      setIdError({ key: 'jira.target.board.invalid' });
      return;
    }
    setIdError(null);
    if (!current || current.phase === 'error') void load(boardId);
  };

  const ids = {
    input: `${idPrefix}-id`,
    hint: `${idPrefix}-hint`,
    error: `${idPrefix}-error`,
    status: `${idPrefix}-status`,
    column: `${idPrefix}-column`,
    columnHint: `${idPrefix}-column-hint`,
    subtasks: `${idPrefix}-subtasks`
  };

  let status = '';
  if (current?.phase === 'loading') status = t('jira.target.board.reading');
  else if (current?.phase === 'error') status = noticeText(current.notice, t);
  else if (read?.type === 'scrum') {
    status = !read.sprint
      ? t('jira.target.board.scrumNone', { name })
      : t(read.sprint.state === 'active' ? 'jira.target.board.scrumActive' : 'jira.target.board.scrumFuture', { name, sprint: read.sprint.name });
  } else if (read?.type === 'kanban') {
    const columnGone = lostColumn?.boardId === boardId && !(board?.type === 'kanban' && board.column) ? lostColumn.name : null;
    if (read.columns.length === 0) status = t('jira.target.board.noColumns');
    else status = columnGone ? t('jira.target.board.columnGone', { name, column: columnGone }) : t('jira.target.board.kanban', { name });
  } else if (board?.type === 'scrum') status = t('jira.target.board.scrumStored', { name });
  else if (board?.type === 'kanban') status = t('jira.target.board.kanban', { name });

  // On a Scrum board a sub-task is never moved: it is where its parent is.
  const subtaskNote = kind === 'scrum' && value.mode !== 'project'
    ? t(value.mode === 'sessionParent' ? 'jira.target.board.subtasksScrum' : 'jira.target.board.subtasksScrumParent')
    : '';

  const columns = read?.type === 'kanban' ? read.columns : null;
  const chosenColumn = board?.type === 'kanban' ? board.column?.name ?? '' : '';
  const keepStoredColumn = !!chosenColumn && !columns?.some(column => column.name === chosenColumn);
  const describedBy = [idError ? ids.error : null, ids.hint, ids.status, subtaskNote ? ids.subtasks : null].filter(Boolean).join(' ');

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.input} className="text-sm font-medium text-slate-700">{t('jira.target.board.label')}</label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            id={ids.input}
            type="text"
            inputMode="numeric"
            value={value.boardId}
            autoComplete="off"
            spellCheck={false}
            placeholder={t('jira.target.board.placeholder')}
            aria-invalid={idError ? true : undefined}
            aria-describedby={describedBy}
            onChange={(e) => {
              const next = e.target.value;
              // The board read belongs to its id: another id forgets it now.
              const keep = value.board && value.board.id === next.trim() ? value.board : null;
              onChange({ ...value, boardId: next, board: keep });
              setIdError(null);
            }}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              }
            }}
            className={`min-w-0 max-w-40 flex-1 ${inputClass}`}
          />
          {idIsValid && current?.phase === 'error' && (
            <button
              type="button"
              onClick={() => {
                // The button goes while the board is read: the keyboard stays
                // on the field whose status line says what happens.
                inputRef.current?.focus();
                void load(boardId);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {t('jira.target.board.read')}
            </button>
          )}
        </div>
        {idError && <p id={ids.error} className="text-xs text-rose-700">{noticeText(idError, t)}</p>}
        <p id={ids.hint} className="text-xs text-slate-600">{t('jira.target.board.hint')}</p>
        <p id={ids.status} role="status" className={current?.phase === 'error' ? 'text-xs text-rose-700' : 'text-xs text-slate-700'}>
          {boardId ? status : ''}
        </p>
        {subtaskNote && <p id={ids.subtasks} className="text-xs text-slate-600">{subtaskNote}</p>}
      </div>

      {boardId && kind === 'kanban' && (
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.column} className="text-sm font-medium text-slate-700">{t('jira.target.board.column')}</label>
          <select
            id={ids.column}
            value={chosenColumn}
            onChange={(e) => {
              const chosen = e.target.value;
              // The stored column, offered until the board is read: kept as it is.
              if (chosen !== '' && chosen === chosenColumn && board) return;
              const column = columns?.find(entry => entry.name === chosen);
              const base: JiraBoard = { id: boardId, type: 'kanban', ...(storedName ? { name: storedName } : {}) };
              onChange({ ...value, board: column ? { ...base, column: { name: column.name, statusIds: [...column.statusIds] } } : base });
            }}
            aria-describedby={ids.columnHint}
            className={`min-w-0 ${inputClass}`}
          >
            <option value="">{t('jira.target.board.chooseColumn')}</option>
            {keepStoredColumn && <option value={chosenColumn}>{chosenColumn}</option>}
            {columns?.map(column => <option key={column.name} value={column.name}>{column.name}</option>)}
          </select>
          <p id={ids.columnHint} className="text-xs text-slate-600">{t('jira.target.board.columnHint')}</p>
        </div>
      )}
    </div>
  );
};

export default JiraBoardField;

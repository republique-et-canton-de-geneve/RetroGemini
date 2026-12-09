import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { JiraUserLink, Team } from '../../types';
import { jiraUserEntries } from '../../utils/jira.js';
import { jiraService, JiraServiceError } from '../../services/jiraService';
import { useTranslation } from '../../i18n/I18nContext';
import { noticeText, type Notice } from '../../i18n/notice';
import { FIELD_BOX, SECONDARY_BUTTON } from '../dashboard/dashboardLook';

interface Props {
  team: Team;
}

interface Row {
  editing: boolean;
  draft: string;
  busy: boolean;
  error: Notice;
}

const IDLE_ROW: Row = { editing: false, draft: '', busy: false, error: null };

const codeOf = (err: unknown) => (err instanceof JiraServiceError ? err.code : 'unknown_error');

// Keyed by member id, a client's string: a Map, so no id can answer a prototype's field.
const usersOf = (team: Team): Map<string, JiraUserLink> => new Map(jiraUserEntries(team));

/**
 * Whom each member's issues are assigned to in Jira, in the Jira card of the
 * settings (`team.jiraUsers`, written by `/jira/users` alone).
 *
 * One row per member: their Jira user once found ("Alice Martin (alice)" on
 * Data Center, the name alone on Cloud, which names a user by an id nobody
 * reads), with Change and Remove; else a field for a login, an email or a
 * name, which the server looks up in Jira with the team's token before it
 * stores anything. What Jira answers is said on the row (nobody found, several
 * found); what was saved or removed in the status region below.
 *
 * Every button names its member in its accessible name, after its visible
 * text, so a list of "Change" stays apart. The keyboard follows the row: to
 * its field when it opens, to its Change button once a user is saved, to its
 * field once one is removed.
 */
const JiraMemberUsers: React.FC<Props> = ({ team }) => {
  const { t } = useTranslation();
  const baseId = useId();
  const teamUsersJson = JSON.stringify(team.jiraUsers ?? null);
  // The answer of a save stands for the team's map until the team is read again.
  const [saved, setSaved] = useState<{ teamId: string; users: Map<string, JiraUserLink> } | null>(null);
  useEffect(() => {
    setSaved(null);
  }, [teamUsersJson]);
  const users = saved && saved.teamId === team.id ? saved.users : usersOf(team);

  const [rows, setRows] = useState<Record<string, Row>>({});
  const [notice, setNotice] = useState<Notice>(null);
  const rowOf = (memberId: string): Row => rows[memberId] ?? IDLE_ROW;
  const setRow = (memberId: string, change: Partial<Row>) =>
    setRows(prev => ({ ...prev, [memberId]: { ...(prev[memberId] ?? IDLE_ROW), ...change } }));

  const inputs = useRef(new Map<string, HTMLInputElement>());
  const changeButtons = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef<{ memberId: string; on: 'input' | 'change' } | null>(null);
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    const element = (target.on === 'input' ? inputs : changeButtons).current.get(target.memberId);
    if (!element) return;
    pendingFocus.current = null;
    element.focus();
  });

  const members = (team.members ?? []).filter(member => member && typeof member.id === 'string');
  if (members.length === 0) return null;

  const save = async (memberId: string, memberName: string, login: string | null) => {
    if (rowOf(memberId).busy) return;
    const typed = login?.trim() ?? '';
    if (login !== null && typed === '') {
      setRow(memberId, { error: { key: 'jira.users.loginRequired' } });
      pendingFocus.current = { memberId, on: 'input' };
      return;
    }
    setRow(memberId, { busy: true, error: null });
    setNotice(login === null ? null : { key: 'jira.users.finding' });
    try {
      const next = new Map(Object.entries(await jiraService.setJiraUser(team.id, memberId, login === null ? null : typed)));
      setSaved({ teamId: team.id, users: next });
      setRow(memberId, IDLE_ROW);
      const user = next.get(memberId);
      setNotice(user
        ? { key: 'jira.users.saved', params: { member: memberName, user: user.displayName } }
        : { key: 'jira.users.removed', params: { member: memberName } });
      pendingFocus.current = { memberId, on: user ? 'change' : 'input' };
    } catch (err) {
      setRow(memberId, { busy: false, error: { raw: codeOf(err) } });
      setNotice(null);
    }
  };

  // The dashboard's recipes, a size down from the card's own buttons: one row per member.
  const rowButton = `${SECONDARY_BUTTON} px-3 py-1.5 text-sm aria-disabled:cursor-wait aria-disabled:opacity-70`;
  const inputClass = `${FIELD_BOX} min-w-0 max-w-64 flex-1 text-sm aria-invalid:border-rose-600`;

  return (
    <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4">
      <h4 className="text-sm font-semibold text-slate-700">{t('jira.users.title')}</h4>
      <p className="text-sm text-slate-600">{t('jira.users.description')}</p>
      <ul className="flex flex-col gap-3">
        {members.map(member => {
          const memberName = member.name;
          const user = users.get(member.id);
          const row = rowOf(member.id);
          const ids = { input: `${baseId}-${member.id}-input`, error: `${baseId}-${member.id}-error` };
          const showField = !user || row.editing;
          const label = user && 'name' in user
            ? t('jira.users.linkedLogin', { user: user.displayName, login: user.name })
            : user?.displayName ?? t('jira.users.none');
          return (
            <li key={member.id} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {/* The name labels the field it stands beside: a click on it lands there too. */}
                {showField
                  ? <label htmlFor={ids.input} className="min-w-32 text-sm font-medium text-slate-800">{memberName}</label>
                  : <span className="min-w-32 text-sm font-medium text-slate-800">{memberName}</span>}
                {showField ? (
                  <>
                    <input
                      ref={(element) => {
                        if (element) inputs.current.set(member.id, element);
                        else inputs.current.delete(member.id);
                      }}
                      id={ids.input}
                      type="text"
                      value={row.draft}
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder={t('jira.users.placeholder')}
                      aria-label={t('jira.users.inputLabel', { name: memberName })}
                      aria-invalid={row.error ? true : undefined}
                      aria-describedby={row.error ? ids.error : undefined}
                      onChange={(e) => setRow(member.id, { draft: e.target.value, error: null })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void save(member.id, memberName, row.draft);
                        }
                      }}
                      className={inputClass}
                    />
                    <button
                      type="button"
                      onClick={() => { void save(member.id, memberName, row.draft); }}
                      aria-disabled={row.busy ? true : undefined}
                      aria-label={t('jira.users.saveLabel', { name: memberName })}
                      className={rowButton}
                    >
                      {t('jira.users.save')}
                    </button>
                    {user && (
                      <button
                        type="button"
                        onClick={() => {
                          setRow(member.id, IDLE_ROW);
                          pendingFocus.current = { memberId: member.id, on: 'change' };
                        }}
                        aria-label={t('jira.users.cancelLabel', { name: memberName })}
                        className={rowButton}
                      >
                        {t('jira.users.cancel')}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <span className="text-sm text-slate-700">{label}</span>
                    <button
                      ref={(element) => {
                        if (element) changeButtons.current.set(member.id, element);
                        else changeButtons.current.delete(member.id);
                      }}
                      type="button"
                      onClick={() => {
                        setRow(member.id, { editing: true, draft: user && 'name' in user ? user.name : '', error: null });
                        setNotice(null);
                        pendingFocus.current = { memberId: member.id, on: 'input' };
                      }}
                      aria-label={t('jira.users.changeLabel', { name: memberName })}
                      className={rowButton}
                    >
                      {t('jira.users.change')}
                    </button>
                    <button
                      type="button"
                      onClick={() => { void save(member.id, memberName, null); }}
                      aria-disabled={row.busy ? true : undefined}
                      aria-label={t('jira.users.removeLabel', { name: memberName })}
                      className={rowButton}
                    >
                      {t('jira.users.remove')}
                    </button>
                  </>
                )}
              </div>
              {row.error && <p id={ids.error} role="alert" className="text-xs text-rose-700">{noticeText(row.error, t)}</p>}
            </li>
          );
        })}
      </ul>
      <p role="status" className="text-xs font-medium text-emerald-700">{notice ? noticeText(notice, t) : ''}</p>
    </div>
  );
};

export default JiraMemberUsers;

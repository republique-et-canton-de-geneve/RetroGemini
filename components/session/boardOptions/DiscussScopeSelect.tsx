import React, { useId } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import {
  type DiscussScope,
  discussScopeFromValue,
  discussScopeValue,
  discussTopCountChoices,
} from '../../../utils/discussScope';

/**
 * What the Discuss step takes up (utils/discussScope.ts): the facilitator's
 * select in the Discuss bar. Named by its visible label (WCAG 2.5.3); the
 * topics it leaves out stay listed, said to be set aside (DiscussSetAside).
 */

interface Props {
  scope: DiscussScope;
  onChange: (scope: DiscussScope) => void;
}

const DiscussScopeSelect: React.FC<Props> = ({ scope, onChange }) => {
  const { t, tp } = useTranslation();
  const id = useId();

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-sm font-medium text-slate-700 whitespace-nowrap">
        {t('boardOptions.discuss.label')}
      </label>
      <select
        id={id}
        value={discussScopeValue(scope)}
        onChange={(e) => onChange(discussScopeFromValue(e.target.value))}
        className="text-sm bg-white border border-slate-400 rounded-lg px-2 py-1 text-slate-800 font-semibold cursor-pointer hover:border-slate-500 outline-hidden focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15"
      >
        <option value={discussScopeValue({ kind: 'all' })}>{t('boardOptions.discuss.all')}</option>
        <option value={discussScopeValue({ kind: 'voted' })}>{t('boardOptions.discuss.voted')}</option>
        {discussTopCountChoices(scope).map((count) => (
          <option key={count} value={discussScopeValue({ kind: 'top', count })}>
            {tp('boardOptions.discuss.top', count)}
          </option>
        ))}
      </select>
    </div>
  );
};

export default DiscussScopeSelect;

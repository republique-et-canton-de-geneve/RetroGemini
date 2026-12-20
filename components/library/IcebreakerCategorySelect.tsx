import React, { useId } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import type { MessageKey } from '../../i18n/translate';
import { ICEBREAKER_CATEGORIES, type IcebreakerCategory } from '../../i18n/content/icebreakers';

interface Props {
  /** null: "Random" draws from every category. */
  value: IcebreakerCategory | null;
  onChange: (category: IcebreakerCategory | null) => void;
}

const CATEGORY_LABEL: Record<IcebreakerCategory, MessageKey> = {
  get_to_know: 'library.icebreaker.category.get_to_know',
  fun: 'library.icebreaker.category.fun',
  team: 'library.icebreaker.category.team',
  check_in: 'library.icebreaker.category.check_in',
  work: 'library.icebreaker.category.work',
  remote: 'library.icebreaker.category.remote',
  deeper: 'library.icebreaker.category.deeper',
};

const toCategory = (value: string): IcebreakerCategory | null =>
  (ICEBREAKER_CATEGORIES as readonly string[]).includes(value) ? (value as IcebreakerCategory) : null;

// The Icebreaker's field on its dark card: the question field's border and
// fill (slate-500 on slate-900, 3.6:1), its focus ring, and the height of the
// buttons beside it. Never wider than the card: on a 320px phone its widest
// option nearly fills it.
const SELECT =
  'max-w-full rounded-lg border border-slate-500 bg-slate-900 px-3 py-3 text-sm font-semibold text-indigo-200 outline-hidden focus:border-indigo-400 focus:ring-4 focus:ring-indigo-400/25';

/**
 * Which category the Icebreaker's "Random" draws from
 * (docs/agents/content-library.md). Beside "Random", which it scopes: its
 * chosen option says what it is ("All categories", "Just for fun"), so its
 * label is read, not shown, and the row of buttons fits a tablet on one line.
 * Its width is its widest option's, so choosing does not move "Random".
 */
const IcebreakerCategorySelect: React.FC<Props> = ({ value, onChange }) => {
  const { t } = useTranslation();
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="sr-only">{t('library.icebreaker.categoryLabel')}</label>
      <select id={id} value={value ?? ''} onChange={event => onChange(toCategory(event.target.value))} className={SELECT}>
        <option value="">{t('library.icebreaker.category.all')}</option>
        {ICEBREAKER_CATEGORIES.map(category => (
          <option key={category} value={category}>{t(CATEGORY_LABEL[category])}</option>
        ))}
      </select>
    </>
  );
};

export default IcebreakerCategorySelect;

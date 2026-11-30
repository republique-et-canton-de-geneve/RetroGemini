import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { nameParts } from '../../utils/sessionName';

/**
 * The last retrospective's name, each of its numbers a toggle: pressed, the
 * number goes up by one in the new retro's name (`utils/sessionName.ts`).
 * "AFC R&S 3/7 2703-Sprint 189", with 3 and 189 pressed, proposes
 * "AFC R&S 4/7 2703-Sprint 190". The state is said by `aria-pressed` and an
 * arrow, never by the fill alone.
 */

interface Props {
  /** The name the next one is built from: the last retrospective's. */
  baseName: string;
  countsUp: boolean[];
  onChange: (next: boolean[]) => void;
}

const NameNumbersPicker: React.FC<Props> = ({ baseName, countsUp, onChange }) => {
  const { t } = useTranslation();
  const count = countsUp.length;
  let index = -1;

  return (
    <div className="mt-3">
      <div id="name-numbers-label" className="text-xs font-semibold text-slate-700">{t('dashboard.newRetro.nameNumbers')}</div>
      <p id="name-numbers-hint" className="text-xs text-slate-600 mt-0.5">{t('dashboard.newRetro.nameNumbersHint')}</p>
      <div
        role="group"
        aria-labelledby="name-numbers-label"
        aria-describedby="name-numbers-hint"
        className="mt-1.5 flex flex-wrap items-center gap-y-1.5 text-sm text-slate-700"
      >
        {nameParts(baseName).map((part, partIndex) => {
          if (!part.number) {
            return <span key={partIndex} className="whitespace-pre">{part.text}</span>;
          }
          index += 1;
          const position = index;
          const pressed = countsUp[position] === true;
          return (
            <button
              key={partIndex}
              type="button"
              aria-pressed={pressed}
              aria-label={t('dashboard.newRetro.nameNumber', { number: part.text, position: position + 1, count })}
              onClick={() => onChange(countsUp.map((entry, i) => (i === position ? !entry : entry)))}
              className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 font-semibold tabular-nums transition ${
                pressed
                  ? 'border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700'
                  : 'border-slate-400 bg-white text-slate-900 hover:bg-slate-100'
              }`}
            >
              {part.text}
              {pressed && <span className="material-symbols-outlined text-sm! leading-none" aria-hidden="true">arrow_upward</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default NameNumbersPicker;

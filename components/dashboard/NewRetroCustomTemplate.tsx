import React, { useState } from 'react';
import type { Column } from '../../types';
import { useTranslation } from '../../i18n/I18nContext';
import { randomId } from '../../utils/randomId';
import { readableTextColor } from '../../utils/colorUtils';
import { moveColumn } from '../../utils/columnOrder';
import { ColorPicker } from '../ColorPicker';
import { IconPicker } from '../IconPicker';
import ColumnMoveButtons from '../common/ColumnMoveButtons';
import { columnIconName } from '../iconPickerIcons';
import {
  COLUMN_COLOR_BUTTON,
  COLUMN_ICON_BUTTON,
  DANGER_ICON_BUTTON,
  FIELD,
  FIELD_BOX,
  FIELD_LABEL,
  LINK_BUTTON,
} from './dashboardLook';

interface Props {
  /** The name the template is saved under when the retrospective is created; empty, it is not saved. */
  templateName: string;
  onTemplateNameChange: (name: string) => void;
  columns: Column[];
  /** The dialog's own state setter: every change is made from the columns as they are when it applies. */
  onColumnsChange: React.Dispatch<React.SetStateAction<Column[]>>;
}

/**
 * The custom template's editor in the "Start New Retrospective" dialog, drawn
 * under its card while that card is chosen: a name to save it under, and its
 * columns, each with its order, icon, colour and title. It has no button of
 * its own to start: the dialog's Create button starts the retrospective with
 * these columns, and saves the template when it has a name
 * (docs/agents/content-library.md).
 */
const NewRetroCustomTemplate: React.FC<Props> = ({ templateName, onTemplateNameChange, columns, onColumnsChange }) => {
  const { t } = useTranslation();
  // The column whose icon or colour picker is open, if any: one at a time.
  const [iconPickerOpen, setIconPickerOpen] = useState<string | null>(null);
  const [colorPickerOpen, setColorPickerOpen] = useState<string | null>(null);

  const updateColumn = (id: string, change: Partial<Column>) => {
    onColumnsChange((current) => current.map((column) => (column.id === id ? { ...column, ...change } : column)));
  };

  const addColumn = () => {
    const column: Column = {
      id: randomId(), title: '', color: 'bg-slate-50', border: 'border-slate-300', icon: 'star', text: 'text-slate-700', ring: 'focus:ring-slate-200', customColor: '#64748B',
    };
    onColumnsChange((current) => [...current, column]);
  };

  return (
    <div className="mt-3 space-y-4 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <div>
        <label htmlFor="custom-template-name" className={`${FIELD_LABEL} mb-1.5`}>{t('dashboard.newRetro.customTemplateName')}</label>
        <input
          id="custom-template-name"
          value={templateName}
          onChange={(e) => onTemplateNameChange(e.target.value)}
          className={FIELD}
          placeholder={t('dashboard.retroTemplate.namePlaceholder')}
        />
      </div>
      <div role="group" aria-labelledby="custom-template-columns-label">
        <span id="custom-template-columns-label" className={`${FIELD_LABEL} mb-2`}>{t('dashboard.columns.label')}</span>
        {/* A row wraps on a narrow phone rather than squeeze the title: its
            field goes under the arrows, the icon and the colour, at least 7rem wide. */}
        {columns.map((c, idx) => (
          <div key={c.id} className="relative flex flex-wrap gap-2 mb-3 items-center">
            <ColumnMoveButtons
              index={idx}
              count={columns.length}
              orientation="vertical"
              previousLabel={t('dashboard.columns.moveUp', { number: idx + 1 })}
              nextLabel={t('dashboard.columns.moveDown', { number: idx + 1 })}
              onMove={(direction) => onColumnsChange((current) => moveColumn(current, c.id, direction))}
            />
            {/* Both pickers are anchored to the row (relative), so each fits its width on a phone. */}
            <div>
              <button
                type="button"
                onClick={() => {
                  setIconPickerOpen(iconPickerOpen === c.id ? null : c.id);
                  setColorPickerOpen(null);
                }}
                className={COLUMN_ICON_BUTTON}
                title={t('dashboard.columns.pickIcon')}
                aria-label={t('dashboard.columns.pickIconFor', { number: idx + 1 })}
              >
                <span
                  className="material-symbols-outlined text-xl"
                  aria-hidden="true"
                  style={{ color: readableTextColor(c.customColor || '#64748B') }}
                >
                  {columnIconName(c.icon)}
                </span>
              </button>
              {iconPickerOpen === c.id && (
                <IconPicker
                  initialIcon={c.icon}
                  onChange={(icon) => updateColumn(c.id, { icon })}
                  onClose={() => setIconPickerOpen(null)}
                />
              )}
            </div>

            <div>
              <button
                type="button"
                onClick={() => {
                  setColorPickerOpen(colorPickerOpen === c.id ? null : c.id);
                  setIconPickerOpen(null);
                }}
                className={COLUMN_COLOR_BUTTON}
                style={{ backgroundColor: c.customColor || '#6366F1' }}
                title={t('dashboard.columns.pickColor')}
                aria-label={t('dashboard.columns.pickColorFor', { number: idx + 1 })}
              />
              {colorPickerOpen === c.id && (
                <ColorPicker
                  initialColor={c.customColor || '#6366F1'}
                  onChange={(color) => updateColumn(c.id, { customColor: color })}
                  onClose={() => setColorPickerOpen(null)}
                />
              )}
            </div>

            <input
              value={c.title}
              onChange={(e) => updateColumn(c.id, { title: e.target.value })}
              className={`${FIELD_BOX} grow basis-28 min-w-28 text-sm`}
              placeholder={t('dashboard.columns.numbered', { number: idx + 1 })}
            />
            {columns.length > 2 && (
              <button
                type="button"
                onClick={() => {
                  onColumnsChange((current) => current.filter((column) => column.id !== c.id));
                  if (colorPickerOpen === c.id) setColorPickerOpen(null);
                  if (iconPickerOpen === c.id) setIconPickerOpen(null);
                }}
                className={DANGER_ICON_BUTTON}
                aria-label={t('dashboard.columns.remove', { number: idx + 1 })}
              >
                <span className="material-symbols-outlined" aria-hidden="true">delete</span>
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={addColumn}
          className={LINK_BUTTON}
        >
          <span className="material-symbols-outlined text-lg" aria-hidden="true">add</span>
          {t('dashboard.columns.add')}
        </button>
      </div>
    </div>
  );
};

export default NewRetroCustomTemplate;

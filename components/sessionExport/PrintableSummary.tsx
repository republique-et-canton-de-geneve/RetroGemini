import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../i18n/I18nContext';
import type { SummaryBlock, SummaryListItem } from '../../utils/sessionSummaryDocument.js';

/**
 * The print view of a session summary (docs/agents/export-share.md): the
 * document blocks every other form of the summary is written from, as plain
 * HTML at the end of `<body>`, and the browser's print dialog opened on it,
 * where the reader prints or saves a PDF.
 *
 * Never drawn on screen (`.print-summary`, index.css). While it prints, the
 * body carries `printing-summary`, and the print stylesheet hides every other
 * child of the body: the dialog prints the summary alone, dark on white, a
 * card or an action never cut across two pages. It goes when the browser says
 * printing is over (`afterprint`).
 */

export const PRINTING_BODY_CLASS = 'printing-summary';

const HEADING_CLASS: Record<number, string> = {
  2: 'text-xl font-semibold mt-6 mb-2',
  3: 'text-lg font-semibold mt-4 mb-2',
  4: 'text-base font-semibold mt-3 mb-1'
};

const ItemList: React.FC<{ items: SummaryListItem[] }> = ({ items }) => (
  <ul className="list-disc pl-6 space-y-1">
    {items.map((item, index) => (
      <li key={index}>
        {item.strong ? <strong>{item.text}</strong> : item.text}
        {item.details?.length ? ` — ${item.details.join(' · ')}` : ''}
        {item.children?.length ? <ItemList items={item.children} /> : null}
      </li>
    ))}
  </ul>
);

const Paragraphs: React.FC<{ text: string }> = ({ text }) => (
  <>
    {text.split(/\r?\n\s*\r?\n/).filter((paragraph) => paragraph.trim()).map((paragraph, index) => (
      <p key={index} className="mb-2 whitespace-pre-line">{paragraph.trim()}</p>
    ))}
  </>
);

const PrintableSummary: React.FC<{ blocks: SummaryBlock[]; onDone: () => void }> = ({ blocks, onDone }) => {
  const { t } = useTranslation();
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    document.body.classList.add(PRINTING_BODY_CLASS);
    const finish = () => done.current();
    window.addEventListener('afterprint', finish);
    // After this commit, so the dialog prints the view this render put in the page.
    const timer = window.setTimeout(() => window.print(), 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', finish);
      document.body.classList.remove(PRINTING_BODY_CLASS);
    };
  }, []);

  return createPortal(
    <div className="print-summary" data-testid="print-summary">
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'title':
            return <h1 key={index} className="text-2xl font-bold mb-3">{block.text}</h1>;
          case 'heading': {
            const Heading = `h${block.level}` as 'h2' | 'h3' | 'h4';
            return <Heading key={index} className={HEADING_CLASS[block.level]}>{block.text}</Heading>;
          }
          case 'fields':
            return (
              <ul key={index} className="mb-3 space-y-0.5">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{t('sessionExport.doc.field', { label: item.label, value: item.value })}</li>
                ))}
              </ul>
            );
          case 'list':
            return <ItemList key={index} items={block.items} />;
          case 'note':
            return <p key={index} className="italic">{block.text}</p>;
          default:
            return <Paragraphs key={index} text={block.text} />;
        }
      })}
    </div>,
    document.body
  );
};

export default PrintableSummary;

import React from 'react';

export interface InsightsTableRow {
  key: string;
  /** The row's header (a session, a month), then its values, in the columns' order. */
  cells: string[];
}

interface Props {
  caption: string;
  columns: string[];
  rows: InsightsTableRow[];
}

/**
 * A chart's numbers as a table: what a screen reader and a keyboard read in
 * place of the drawing. The first column heads its row.
 */
const InsightsTable: React.FC<Props> = ({ caption, columns, rows }) => (
  <table className="mt-3 w-full text-left text-sm">
    <caption className="sr-only">{caption}</caption>
    <thead>
      <tr className="border-b border-slate-200 text-xs text-slate-600">
        {columns.map((column) => (
          <th key={column} scope="col" className="py-1.5 pr-3 font-semibold last:pr-0">
            {column}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {rows.map(({ key, cells: [header, ...values] }) => (
        <tr key={key} className="border-b border-slate-100 last:border-b-0">
          <th scope="row" className="py-1.5 pr-3 font-medium text-slate-900 break-words">
            {header}
          </th>
          {values.map((value, index) => (
            <td key={columns[index + 1] ?? index} className="py-1.5 pr-3 tabular-nums text-slate-700 last:pr-0">
              {value}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

export default InsightsTable;

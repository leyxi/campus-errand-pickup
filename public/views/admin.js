import { COLUMN_LABELS, RESOLVE_LABELS, renderTable } from '../ui.js';
import { RESOLVE_OUTCOMES, SUMMARY_FIELDS } from '/contract.js';

export function renderDisputes(rows, onResolve) {
  renderTable('dispute-list', rows, {
    columns: SUMMARY_FIELDS,
    labels: COLUMN_LABELS,
    emptyText: '暂无纠纷',
    formatter: { reward: (value) => `¥ ${Number(value).toFixed(2)}` },
    actions: (row) => [{
      type: 'resolve',
      options: RESOLVE_OUTCOMES.map((outcome) => ({ label: RESOLVE_LABELS[outcome], outcome })),
      onSubmit: (note, outcome) => onResolve(row.id, outcome, note),
    }],
  });
}

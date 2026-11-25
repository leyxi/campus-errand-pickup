import { COLUMN_LABELS, renderTable } from '../ui.js';
import { SUMMARY_FIELDS } from '/contract.js';

export function renderHall(rows, onClaim) {
  renderTable('hall-list', rows, {
    columns: SUMMARY_FIELDS,
    labels: COLUMN_LABELS,
    emptyText: '暂无代取单',
    formatter: { reward: (value) => `¥ ${Number(value).toFixed(2)}` },
    actions: (row) => [{ label: '抢单', onClick: () => onClaim(row.id) }],
  });
}

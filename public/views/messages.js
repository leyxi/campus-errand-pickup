import { MESSAGE_LABELS, renderTable, renderTimeline } from '../ui.js';
import { MESSAGE_FIELDS } from '/contract.js';

export function renderMessages(rows) {
  renderTable('message-list', rows, {
    columns: MESSAGE_FIELDS,
    labels: MESSAGE_LABELS,
    emptyText: '暂无站内消息',
  });
  renderTimeline(rows);
}

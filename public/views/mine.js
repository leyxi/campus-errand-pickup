import { COLUMN_LABELS, renderTable } from '../ui.js';
import { DETAIL_FIELDS, MINE_FIELDS } from '/contract.js';
import {
  ADVANCE_TARGETS,
  CANCELLED_STATE,
  COMPLETED_STATE,
  DELIVERED_STATE,
  INITIAL_STATE,
  NORMAL_TRANSITIONS,
} from '/states.js';

const shared = {
  labels: COLUMN_LABELS,
  emptyText: '暂无代取单',
  formatter: { reward: (value) => `¥ ${Number(value).toFixed(2)}` },
};

function assignedActions(row, handlers) {
  if (row.status === DELIVERED_STATE) {
    return [{
      label: '确认完成',
      input: true,
      onSubmit: (code) => handlers.onComplete(row.id, code),
    }];
  }
  const next = NORMAL_TRANSITIONS[row.status]?.[0];
  if (!next || !ADVANCE_TARGETS.includes(next)) return [];
  return [{ label: `标记${next}`, onClick: () => handlers.onAdvance(row.id, next) }];
}

function mineActions(row, handlers) {
  if (row.status === INITIAL_STATE) {
    return [{ label: '取消代取单', onClick: () => handlers.onCancel(row.id) }];
  }
  if (row.status === COMPLETED_STATE || row.status === CANCELLED_STATE) return [];
  return [{ label: '提请纠纷', onClick: () => handlers.onRaiseDispute(row.id) }];
}

export function renderMine(mine, assigned, handlers) {
  renderTable('mine-list', mine, {
    ...shared,
    columns: MINE_FIELDS,
    actions: (row) => mineActions(row, handlers),
  });
  renderTable('assigned-list', assigned, {
    ...shared,
    columns: DETAIL_FIELDS,
    actions: (row) => assignedActions(row, handlers),
  });
}

export function setupTabs() {
  const pairs = [
    { button: 'tab-mine', panel: 'panel-mine' },
    { button: 'tab-assigned', panel: 'panel-assigned' },
  ];
  for (const selected of pairs) {
    document.getElementById(selected.button).addEventListener('click', () => {
      for (const item of pairs) {
        const active = item.button === selected.button;
        const button = document.getElementById(item.button);
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-selected', String(active));
        document.getElementById(item.panel).hidden = !active;
      }
    });
  }
}

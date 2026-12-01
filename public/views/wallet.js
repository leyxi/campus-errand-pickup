import { renderTable } from '../ui.js';

const LABELS = {
  id: '编号',
  amount: '金额',
  status: '状态',
  note: '备注',
  createdAt: '提交时间',
};

export function renderWallet(wallet) {
  const target = document.getElementById('wallet-summary');
  target.replaceChildren();
  if (!wallet) {
    target.textContent = '暂无钱包数据';
    return;
  }
  target.textContent = `钱包余额 ${Number(wallet.balance).toFixed(2)} 元 · 冻结金额 ${Number(wallet.frozen).toFixed(2)} 元`;
}

export function renderEntries(rows) {
  renderTable('wallet-entry-list', rows, {
    columns: ['createdAt', 'kind', 'amount', 'errandId', 'balanceAfter', 'note'],
    labels: {
      createdAt: '时间',
      kind: '类型',
      amount: '金额',
      errandId: '代取单',
      balanceAfter: '变化后余额',
      note: '说明',
    },
    emptyText: '暂无钱包流水',
    formatter: {
      amount: (value) => `${Number(value) > 0 ? '+' : ''}${Number(value).toFixed(2)} 元`,
      balanceAfter: (value) => `¥ ${Number(value).toFixed(2)}`,
      errandId: (value) => (value === null || value === undefined ? '—' : `#${value}`),
    },
  });
}

export function renderMyTopups(rows) {
  renderTable('topup-list', rows, {
    columns: ['id', 'amount', 'status', 'note', 'createdAt'],
    labels: LABELS,
    emptyText: '暂无充值申请',
    formatter: { amount: (value) => `¥ ${Number(value).toFixed(2)}` },
  });
}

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

export function renderMyTopups(rows) {
  renderTable('topup-list', rows, {
    columns: ['id', 'amount', 'status', 'note', 'createdAt'],
    labels: LABELS,
    emptyText: '暂无充值申请',
    formatter: { amount: (value) => `¥ ${Number(value).toFixed(2)}` },
  });
}

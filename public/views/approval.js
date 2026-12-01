import { renderTable } from '../ui.js';

const LABELS = {
  id: '编号',
  userId: '校园用户编号',
  amount: '金额',
  status: '状态',
  note: '备注',
  createdAt: '提交时间',
};

export function renderApprovals(rows, onReview) {
  renderTable('approval-list', rows, {
    columns: ['id', 'userId', 'amount', 'status', 'note', 'createdAt'],
    labels: LABELS,
    emptyText: '暂无充值申请',
    formatter: { amount: (value) => `¥ ${Number(value).toFixed(2)}` },
    actions: (row) => (row.status === '待审批' ? [{
      type: 'resolve',
      placeholder: '审批备注',
      options: [
        { label: '批准', outcome: '已批准' },
        { label: '拒绝', outcome: '已拒绝' },
      ],
      onSubmit: (note, outcome) => onReview(row.id, outcome, note),
    }] : []),
  });
}

import { renderTable } from '../ui.js';

const LABELS = {
  direction: '方向',
  errandId: '代取单',
  stars: '星级',
  comment: '内容',
  createdAt: '时间',
};

export function renderPending(rows, onSubmit) {
  const target = document.getElementById('review-pending-list');
  target.replaceChildren();
  if (!Array.isArray(rows) || rows.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '暂无待评价的代取单';
    target.append(empty);
    return;
  }

  for (const row of rows) {
    const card = document.createElement('div');
    card.className = 'review-card';
    const title = document.createElement('p');
    title.textContent = `代取单 #${row.id} · 对方编号 ${row.counterpartyId ?? '(无)'}`;

    const stars = document.createElement('select');
    stars.className = 'row-code';
    for (let value = 1; value <= 5; value += 1) {
      const option = document.createElement('option');
      option.value = String(value);
      option.textContent = `${value} 星`;
      stars.append(option);
    }

    const comment = document.createElement('input');
    comment.type = 'text';
    comment.className = 'row-note';
    comment.placeholder = '评价内容';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'row-action';
    button.textContent = '提交评价';
    button.addEventListener('click', () => {
      onSubmit(row.id, Number(stars.value), comment.value.trim());
    });

    card.append(title, stars, comment, button);
    target.append(card);
  }
}

export function renderRecords(rows) {
  renderTable('review-record-list', rows, {
    columns: ['direction', 'errandId', 'stars', 'comment', 'createdAt'],
    labels: LABELS,
    emptyText: '暂无评价',
  });
}

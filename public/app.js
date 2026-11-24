import { SUMMARY_FIELDS, VIEWS } from '/contract.js';

const COLUMNS = SUMMARY_FIELDS;
const LABELS = {
  id: '编号',
  status: '状态',
  pickupPoint: '校内取件点',
  deliveryPoint: '校内交付点',
  reward: '报酬',
  createdAt: '发布时间',
};

function renderList(targetId, rows) {
  const target = document.getElementById(targetId);
  target.replaceChildren();

  if (!Array.isArray(rows) || rows.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '暂无代取单';
    target.append(empty);
    return;
  }

  const table = document.createElement('table');
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const column of COLUMNS) {
    const th = document.createElement('th');
    th.textContent = LABELS[column];
    headRow.append(th);
  }
  head.append(headRow);
  table.append(head);

  const body = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const column of COLUMNS) {
      const td = document.createElement('td');
      td.textContent = column === 'reward'
        ? `¥ ${Number(row[column]).toFixed(2)}`
        : String(row[column] ?? '');
      tr.append(td);
    }
    body.append(tr);
  }
  table.append(body);
  target.append(table);
}

async function loadLists() {
  const [hallResponse, mineResponse] = await Promise.all([
    fetch(`/api/errands?view=${VIEWS.HALL}`),
    fetch(`/api/errands?view=${VIEWS.MINE}`),
  ]);
  renderList('hall-list', await hallResponse.json());
  renderList('mine-list', await mineResponse.json());
}

document.getElementById('publish-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const message = document.getElementById('form-message');
  const payload = {
    pickupPoint: data.get('pickupPoint'),
    deliveryPoint: data.get('deliveryPoint'),
    pickupCode: data.get('pickupCode'),
    shelfNo: data.get('shelfNo'),
    recipientName: data.get('recipientName'),
    reward: Number(data.get('reward')),
  };

  try {
    const response = await fetch('/api/errands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok) {
      message.textContent = `发布失败：${(result.errors ?? []).join('；')}`;
      return;
    }
    message.textContent = `已发布代取单 #${result.id}，状态：${result.status}`;
    form.reset();
    await loadLists();
  } catch {
    message.textContent = '发布失败：无法连接本地服务';
  }
});

await loadLists();

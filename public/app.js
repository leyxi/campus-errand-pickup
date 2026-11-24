import {
  DETAIL_FIELDS,
  IDENTITY_HEADER,
  MESSAGE_FIELDS,
  MINE_FIELDS,
  ROLES,
  SUMMARY_FIELDS,
  VIEWS,
} from '/contract.js';
import { ADVANCE_TARGETS, DELIVERED_STATE, NORMAL_TRANSITIONS } from '/states.js';

const USER_ID_KEY = 'campus-errand.user-id';

const COLUMN_LABELS = {
  id: '编号',
  status: '状态',
  pickupPoint: '校内取件点',
  deliveryPoint: '校内交付点',
  reward: '报酬',
  createdAt: '发布时间',
  pickupCode: '取件码',
  shelfNo: '货架号',
  recipientName: '收件人姓名',
  deliveryCode: '送达确认码',
};

const MESSAGE_LABELS = {
  id: '编号',
  errandId: '代取单',
  body: '内容',
  createdAt: '时间',
};

let currentUsers = [];

function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers ?? {});
  const userId = localStorage.getItem(USER_ID_KEY);
  if (userId) headers.set(IDENTITY_HEADER, userId);
  return fetch(path, { ...options, headers });
}

function renderTable(targetId, rows, {
  columns, labels, emptyText, formatter = {}, actions = null,
}) {
  const target = document.getElementById(targetId);
  target.replaceChildren();

  if (!Array.isArray(rows) || rows.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = emptyText;
    target.append(empty);
    return;
  }

  const table = document.createElement('table');
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const column of columns) {
    const th = document.createElement('th');
    th.textContent = labels[column] ?? column;
    headRow.append(th);
  }
  if (actions) {
    const th = document.createElement('th');
    th.textContent = '操作';
    headRow.append(th);
  }
  head.append(headRow);
  table.append(head);

  const body = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const column of columns) {
      const td = document.createElement('td');
      const value = row[column];
      td.textContent = formatter[column] ? formatter[column](value) : String(value ?? '');
      tr.append(td);
    }
    if (actions) {
      const td = document.createElement('td');
      for (const action of actions(row)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'row-action';
        button.textContent = action.label;
        if (action.input) {
          const input = document.createElement('input');
          input.type = 'text';
          input.maxLength = 6;
          input.className = 'row-code';
          input.placeholder = '送达确认码';
          button.addEventListener('click', () => action.onSubmit(input.value.trim()));
          td.append(input, button);
        } else {
          button.addEventListener('click', action.onClick);
          td.append(button);
        }
      }
      tr.append(td);
    }
    body.append(tr);
  }
  table.append(body);
  target.append(table);
}

function assignedActions(row) {
  if (row.status === DELIVERED_STATE) {
    return [{
      label: '确认完成',
      input: true,
      onSubmit: (code) => completeErrand(row.id, code),
    }];
  }
  const next = NORMAL_TRANSITIONS[row.status]?.[0];
  if (!next || !ADVANCE_TARGETS.includes(next)) return [];
  return [{ label: `标记${next}`, onClick: () => advanceErrand(row.id, next) }];
}

function renderLists(hall, mine, assigned) {
  const shared = {
    labels: COLUMN_LABELS,
    emptyText: '暂无代取单',
    formatter: { reward: (value) => `¥ ${Number(value).toFixed(2)}` },
  };
  renderTable('hall-list', hall, {
    ...shared,
    columns: SUMMARY_FIELDS,
    actions: (row) => [{ label: '抢单', onClick: () => claimErrand(row.id) }],
  });
  renderTable('mine-list', mine, { ...shared, columns: MINE_FIELDS });
  renderTable('assigned-list', assigned, {
    ...shared,
    columns: DETAIL_FIELDS,
    actions: assignedActions,
  });
}

function renderMessages(rows) {
  renderTable('message-list', rows, {
    columns: MESSAGE_FIELDS,
    labels: MESSAGE_LABELS,
    emptyText: '暂无站内消息',
  });
}

async function loadLists() {
  const [hall, mine, assigned] = await Promise.all([
    apiFetch(`/api/errands?view=${VIEWS.HALL}`).then((response) => response.json()),
    apiFetch(`/api/errands?view=${VIEWS.MINE}`).then((response) => response.json()),
    apiFetch(`/api/errands?view=${VIEWS.ASSIGNED}`).then((response) => response.json()),
  ]);
  renderLists(hall, mine, assigned);
}

async function loadMessages() {
  const response = await apiFetch('/api/messages');
  renderMessages(await response.json());
}

async function refreshAll() {
  await Promise.all([loadLists(), loadMessages()]);
}

async function actOnErrand(path, body, label) {
  const message = document.getElementById('form-message');
  try {
    const response = await apiFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    message.textContent = response.ok
      ? `${label}成功，当前状态：${result.status}`
      : `${label}失败：${(result.errors ?? []).join('；')}`;
    await refreshAll();
  } catch {
    message.textContent = `${label}失败：无法连接本地服务`;
  }
}

function claimErrand(id) {
  return actOnErrand(`/api/errands/${id}/claim`, {}, '抢单');
}

function advanceErrand(id, toState) {
  return actOnErrand(`/api/errands/${id}/advance`, { toState }, '状态推进');
}

function completeErrand(id, code) {
  return actOnErrand(`/api/errands/${id}/complete`, { code }, '确认完成');
}

function updateIdentityNote() {
  const id = Number(localStorage.getItem(USER_ID_KEY));
  const user = currentUsers.find((item) => item.id === id);
  document.getElementById('identity-note').textContent = user
    ? `当前：${user.displayName}（${user.role}）`
    : '';
}

async function loadUsers() {
  const response = await apiFetch('/api/users');
  currentUsers = await response.json();

  const select = document.getElementById('identity-switch');
  select.replaceChildren();
  for (const user of currentUsers) {
    const option = document.createElement('option');
    option.value = String(user.id);
    option.textContent = `${user.displayName}（${user.role}）`;
    select.append(option);
  }

  const stored = localStorage.getItem(USER_ID_KEY);
  if (!currentUsers.some((user) => String(user.id) === stored)) {
    const first = currentUsers.find((user) => user.role === ROLES.CAMPUS_USER);
    localStorage.setItem(USER_ID_KEY, String(first.id));
  }
  select.value = localStorage.getItem(USER_ID_KEY);
  updateIdentityNote();
}

document.getElementById('identity-switch').addEventListener('change', (event) => {
  localStorage.setItem(USER_ID_KEY, event.target.value);
  updateIdentityNote();
  refreshAll();
});

document.getElementById('refresh-button').addEventListener('click', refreshAll);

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
    const response = await apiFetch('/api/errands', {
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
    await refreshAll();
  } catch {
    message.textContent = '发布失败：无法连接本地服务';
  }
});

document.getElementById('user-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const message = document.getElementById('user-form-message');
  const payload = {
    studentNo: data.get('studentNo'),
    campusEmail: data.get('campusEmail'),
  };

  try {
    const response = await apiFetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok) {
      message.textContent = `新建失败：${(result.errors ?? []).join('；')}`;
      return;
    }
    message.textContent = `已创建校园用户：${result.displayName}`;
    form.reset();
    await loadUsers();
  } catch {
    message.textContent = '新建失败：无法连接本地服务';
  }
});

await loadUsers();
await refreshAll();

import { IDENTITY_HEADER, ROLES, VIEWS } from '/contract.js';
import { fillSelect } from './ui.js';
import { renderHall } from './views/hall.js';
import { renderMine, setupTabs } from './views/mine.js';
import { renderMessages } from './views/messages.js';
import { renderDisputes } from './views/admin.js';

const USER_ID_KEY = 'campus-errand.user-id';
const VIEW_IDS = ['hall', 'publish', 'mine', 'messages', 'account', 'admin'];

let currentUsers = [];
let activeView = 'hall';

function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers ?? {});
  const userId = localStorage.getItem(USER_ID_KEY);
  if (userId) headers.set(IDENTITY_HEADER, userId);
  return fetch(path, { ...options, headers });
}

function status(text) {
  document.getElementById('status-message').textContent = text;
}

function isAdmin() {
  const id = Number(localStorage.getItem(USER_ID_KEY));
  return currentUsers.find((user) => user.id === id)?.role === ROLES.ADMIN;
}

function showView(name) {
  const target = VIEW_IDS.includes(name) && (name !== 'admin' || isAdmin()) ? name : 'hall';
  activeView = target;
  for (const id of VIEW_IDS) {
    document.getElementById(`view-${id}`).hidden = id !== target;
    const button = document.querySelector(`.nav-item[data-view="${id}"]`);
    if (!button) continue;
    const active = id === target;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-current', active ? 'page' : 'false');
  }
  history.replaceState(null, '', `#${target}`);
}

function updateAdminViews() {
  const visible = isAdmin();
  document.getElementById('nav-admin').hidden = !visible;
  if (!visible && activeView === 'admin') showView('hall');
}

function setupNav() {
  for (const button of document.querySelectorAll('.nav-item')) {
    button.addEventListener('click', () => {
      showView(button.dataset.view);
      refreshAll();
    });
  }
  window.addEventListener('hashchange', () => {
    const name = location.hash.slice(1);
    if (name !== activeView) {
      showView(name);
      refreshAll();
    }
  });
}

async function loadLists() {
  const [hall, mine, assigned] = await Promise.all([
    apiFetch(`/api/errands?view=${VIEWS.HALL}`).then((response) => response.json()),
    apiFetch(`/api/errands?view=${VIEWS.MINE}`).then((response) => response.json()),
    apiFetch(`/api/errands?view=${VIEWS.ASSIGNED}`).then((response) => response.json()),
  ]);
  renderHall(hall, claimErrand);
  renderMine(mine, assigned, {
    onCancel: cancelErrand,
    onRaiseDispute: raiseDispute,
    onAdvance: advanceErrand,
    onComplete: completeErrand,
  });
}

async function loadMessages() {
  const response = await apiFetch('/api/messages');
  renderMessages(await response.json());
}

async function loadDisputes() {
  if (!isAdmin()) return;
  const response = await apiFetch('/api/disputes');
  renderDisputes(response.ok ? await response.json() : [], resolveDispute);
}

async function refreshAll() {
  await Promise.all([loadLists(), loadMessages(), loadDisputes()]);
}

async function actOnErrand(path, body, label) {
  try {
    const response = await apiFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    status(response.ok
      ? `${label}成功，当前状态：${result.status}`
      : `${label}失败：${(result.errors ?? []).join('；')}`);
    await refreshAll();
  } catch {
    status(`${label}失败：无法连接本地服务`);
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

function cancelErrand(id) {
  return actOnErrand(`/api/errands/${id}/cancel`, {}, '取消');
}

function raiseDispute(id) {
  return actOnErrand(`/api/errands/${id}/dispute`, {}, '提请纠纷');
}

function resolveDispute(id, outcome, note) {
  return actOnErrand(`/api/disputes/${id}/resolve`, { outcome, note }, '仲裁');
}

function updateIdentityNote() {
  const id = Number(localStorage.getItem(USER_ID_KEY));
  const user = currentUsers.find((item) => item.id === id);
  const label = user ? `当前：${user.displayName}（${user.role}）` : '';
  const warning = user?.disabled ? ' · 该账号已禁用，发单与抢单会被拒绝' : '';
  document.getElementById('identity-note').textContent = label + warning;
}

async function loadUsers() {
  const response = await apiFetch('/api/users');
  currentUsers = await response.json();

  fillSelect(
    'identity-switch',
    currentUsers,
    (user) => `${user.displayName}（${user.role}${user.disabled ? ' · 已禁用' : ''}）`,
  );
  fillSelect(
    'disable-user-select',
    currentUsers.filter((user) => user.role === ROLES.CAMPUS_USER && !user.disabled),
    (user) => user.displayName,
  );

  const stored = localStorage.getItem(USER_ID_KEY);
  if (!currentUsers.some((user) => String(user.id) === stored)) {
    const first = currentUsers.find((user) => user.role === ROLES.CAMPUS_USER);
    localStorage.setItem(USER_ID_KEY, String(first.id));
  }
  document.getElementById('identity-switch').value = localStorage.getItem(USER_ID_KEY);
  updateIdentityNote();
  updateAdminViews();
}

document.getElementById('identity-switch').addEventListener('change', (event) => {
  localStorage.setItem(USER_ID_KEY, event.target.value);
  updateIdentityNote();
  updateAdminViews();
  refreshAll();
});

document.getElementById('refresh-button').addEventListener('click', refreshAll);

document.getElementById('disable-user-button').addEventListener('click', async () => {
  const id = document.getElementById('disable-user-select').value;
  try {
    const response = await apiFetch(`/api/users/${id}/disable`, { method: 'POST' });
    status(response.ok
      ? '校园用户账号已禁用'
      : `禁用失败：${((await response.json()).errors ?? []).join('；')}`);
    await loadUsers();
    await refreshAll();
  } catch {
    status('禁用失败：无法连接本地服务');
  }
});

document.getElementById('publish-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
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
      status(`发布失败：${(result.errors ?? []).join('；')}`);
      return;
    }
    status(`已发布代取单 #${result.id}，状态：${result.status}`);
    form.reset();
    await refreshAll();
  } catch {
    status('发布失败：无法连接本地服务');
  }
});

document.getElementById('user-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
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
      status(`新建失败：${(result.errors ?? []).join('；')}`);
      return;
    }
    status(`已创建校园用户：${result.displayName}`);
    form.reset();
    await loadUsers();
  } catch {
    status('新建失败：无法连接本地服务');
  }
});

setupTabs();
setupNav();
await loadUsers();
showView(location.hash.slice(1));
await refreshAll();

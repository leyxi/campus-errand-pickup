import { ROLES, VIEWS } from '/contract.js';
import { fillSelect } from './ui.js';
import { renderHall } from './views/hall.js';
import { renderMine, setupTabs } from './views/mine.js';
import { renderMessages } from './views/messages.js';
import { renderDisputes } from './views/admin.js';
import { renderWallet, renderMyTopups, renderEntries } from './views/wallet.js';
import { renderApprovals } from './views/approval.js';
import { renderPending, renderRecords } from './views/reviews.js';
import { setupAssistant } from './views/assistant.js';

const TOKEN_KEY = 'campus-errand.token';
const VIEW_IDS = ['hall', 'publish', 'mine', 'messages', 'reviews', 'assistant', 'wallet', 'approval', 'admin'];

let currentUser = null;
let currentUsers = [];
let activeView = 'hall';
let assistantApi = null;

const token = () => localStorage.getItem(TOKEN_KEY);

function status(text) {
  document.getElementById('status-message').textContent = text;
}

function showAuthPanel(name) {
  document.getElementById('login-panel').hidden = name !== 'login';
  document.getElementById('register-panel').hidden = name !== 'register';
}

function showLogin(message) {
  currentUser = null;
  currentUsers = [];
  document.getElementById('login-view').hidden = false;
  document.getElementById('app-layout').hidden = true;
  document.getElementById('identity-note').textContent = '尚未登录';
  document.getElementById('wallet-balance').textContent = '';
  showAuthPanel('login');
  if (assistantApi) assistantApi.resetThread();
  if (message) status(message);
}

async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers ?? {});
  if (token()) headers.set('Authorization', `Bearer ${token()}`);
  const response = await fetch(path, { ...options, headers });
  if (response.status === 401) {
    showLogin('登录已失效，请重新登录');
    throw new Error('unauthorized');
  }
  return response;
}

function isAdmin() {
  return currentUser?.role === ROLES.ADMIN;
}

function showView(name) {
  const needsAdmin = name === 'admin' || name === 'approval';
  const target = VIEW_IDS.includes(name) && (!needsAdmin || isAdmin()) ? name : 'hall';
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
  document.getElementById('nav-approval').hidden = !visible;
  if (!visible && (activeView === 'admin' || activeView === 'approval')) showView('hall');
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
  await Promise.all([loadLists(), loadMessages(), loadDisputes(), loadWalletData(), loadReviews()]);
}

async function loadReviews() {
  const response = await apiFetch('/api/reviews');
  const data = await response.json();
  renderPending(data.pending, (id, stars, comment) => {
    postAction(`/api/errands/${id}/reviews`, { stars, comment }, '提交评价');
  });
  renderRecords(data.records);
}

async function loadWalletData() {
  const [wallet, topups, entries] = await Promise.all([
    apiFetch('/api/wallet').then((response) => response.json()),
    apiFetch('/api/topups').then((response) => response.json()),
    apiFetch('/api/wallet/entries').then((response) => response.json()),
  ]);
  renderWallet(wallet);
  document.getElementById('wallet-balance').textContent =
    `余额 ¥${Number(wallet.balance).toFixed(2)} · 冻结 ¥${Number(wallet.frozen).toFixed(2)}`;
  renderEntries(entries);
  renderMyTopups(topups);
  if (isAdmin()) renderApprovals(topups, (id, outcome, note) => {
    postAction(`/api/topups/${id}/review`, { outcome, note }, '充值审批');
  });
}

async function postAction(path, body, label) {
  try {
    const response = await apiFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    status(response.ok ? `${label}成功` : `${label}失败：${(result.errors ?? []).join('；')}`);
    await refreshAll();
  } catch {
    status(`${label}失败：无法连接本地服务`);
  }
}

async function actOnErrand(path, body, label) {
  try {
    const response = await apiFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    const moneyNote = {
      '确认完成': '，报酬已划转给接单人',
      '取消': '，冻结金额已退回',
      '仲裁': '，冻结金额已按仲裁结果处理',
    }[label] ?? '';
    status(response.ok
      ? `${label}成功，当前状态：${result.status}${moneyNote}`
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
  if (!currentUser) return;
  const warning = currentUser.disabled ? ' · 该账号已禁用' : '';
  document.getElementById('identity-note').textContent =
    `当前：${currentUser.displayName}（${currentUser.role}）${warning}`;
}

async function loadUsers() {
  const response = await apiFetch('/api/users');
  currentUsers = await response.json();
  fillSelect(
    'disable-user-select',
    currentUsers.filter((user) => user.role === ROLES.CAMPUS_USER && !user.disabled),
    (user) => user.displayName,
  );
  updateIdentityNote();
  updateAdminViews();
}

async function enterApp(user) {
  currentUser = user;
  document.getElementById('login-view').hidden = true;
  document.getElementById('app-layout').hidden = false;
  await loadUsers();
  showView(location.hash.slice(1));
  await refreshAll();
}

async function signInAndEnter(account, password, successLabel = '已登录') {
  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campusEmail: account, password }),
    });
    const result = await response.json();
    if (!response.ok) {
      status(`登录失败：${(result.errors ?? []).join('；')}`);
      return false;
    }
    localStorage.setItem(TOKEN_KEY, result.token);
    status(`${successLabel}：${result.user.displayName}`);
    await enterApp(result.user);
    return true;
  } catch {
    status('登录失败：无法连接本地服务');
    return false;
  }
}

document.getElementById('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  await signInAndEnter(data.get('campusEmail'), data.get('password'));
});

document.getElementById('show-register').addEventListener('click', () => {
  document.getElementById('register-form').reset();
  showAuthPanel('register');
  status('');
});

document.getElementById('show-login').addEventListener('click', () => {
  showAuthPanel('login');
  status('');
});

document.getElementById('register-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const account = String(data.get('account') ?? '').trim();
  const password = String(data.get('password') ?? '');
  const confirmPassword = String(data.get('confirmPassword') ?? '');
  if (password !== confirmPassword) {
    status('注册失败：两次输入的密码不一致');
    return;
  }
  try {
    const response = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account, password, confirmPassword }),
    });
    const result = await response.json();
    if (!response.ok) {
      status(`注册失败：${(result.errors ?? []).join('；')}`);
      return;
    }
    form.reset();
    showAuthPanel('login');
    await signInAndEnter(account, password, '注册成功，已自动登录');
  } catch {
    status('注册失败：无法连接本地服务');
  }
});

document.getElementById('logout-button').addEventListener('click', async () => {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // 令牌失效时本地状态也要清空
  }
  localStorage.removeItem(TOKEN_KEY);
  showLogin('已退出登录');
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
    status(`已发布代取单 #${result.id}，状态：${result.status}，已冻结报酬 ¥${Number(payload.reward).toFixed(2)}`);
    form.reset();
    await refreshAll();
  } catch {
    status('发布失败：无法连接本地服务');
  }
});

document.getElementById('topup-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const amount = Number(new FormData(form).get('amount'));
  await postAction('/api/topups', { amount }, '提交充值申请');
  form.reset();
});

setupTabs();
setupNav();
assistantApi = setupAssistant({ apiFetch, status });
if (token()) {
  try {
    const response = await apiFetch('/api/auth/me');
    if (response.ok) {
      await enterApp(await response.json());
      // enterApp 不返回
    }
  } catch {
    // 401 已由 apiFetch 切回登录界面
  }
}
if (!currentUser) showLogin('');

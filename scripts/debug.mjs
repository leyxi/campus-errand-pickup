import { VIEWS } from '../src/contract.js';
import { startTestServer, as, signIn, validPayload } from './support.mjs';

/**
 * 分组调试脚本：每人一条命令，跑通自己负责的接口。
 *
 *   node scripts/debug.mjs auth      # 组长：认证与会话
 *   node scripts/debug.mjs errands   # 组员 B：代取单主流程
 *   node scripts/debug.mjs wallet    # 组员 C：钱包、充值与评价
 *   node scripts/debug.mjs ops       # 组员 D：治理、消息与 AI 助手
 *
 * 数据写在系统临时目录的独立数据库里，结束时自动删除，绝不动 data/errand.db。
 */

const ROLES = ['auth', 'errands', 'wallet', 'ops'];
const role = process.argv[2];
if (!ROLES.includes(role)) {
  console.error('用法：node scripts/debug.mjs <auth|errands|wallet|ops>');
  process.exit(1);
}

const env = await startTestServer(`campus-errand-debug-${role}-`);
const [u1, u2, u3] = env.campusUsers;
const admin = env.admin;
let failures = 0;

function check(label, condition, detail = '') {
  if (!condition) failures += 1;
  console.log(`  ${condition ? '[OK]  ' : '[FAIL]'} ${label}${detail ? ` | ${detail}` : ''}`);
}

async function request(path, { userId = null, method = 'GET', body, headers = {}, expect = 200, show } = {}) {
  const options = userId === null
    ? { method, headers: { ...headers } }
    : as(userId, { method, headers: { ...headers } });
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`${env.base}${path}`, options);
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* SSE 或空响应保留原文 */ }
  const ok = response.status === expect;
  if (!ok) failures += 1;
  console.log(`  ${ok ? '[OK]  ' : '[FAIL]'} ${method} ${path} | HTTP ${response.status}${ok ? '' : `（期望 ${expect}）`}`);
  if (show && ok) console.log(`         ${JSON.stringify(show(data)).slice(0, 260)}`);
  return { status: response.status, data };
}

async function publish(userId = u1.id) {
  return request('/api/errands', {
    userId, method: 'POST', body: validPayload(), expect: 201,
    show: (data) => ({ id: data.id, status: data.status }),
  });
}

async function claim(id, userId, expect = 200) {
  return request(`/api/errands/${id}/claim`, { userId, method: 'POST', expect });
}

async function deliver(id) {
  await claim(id, u2.id);
  await request(`/api/errands/${id}/advance`, {
    userId: u2.id, method: 'POST', body: { toState: '已取件' }, expect: 200,
  });
  await request(`/api/errands/${id}/advance`, {
    userId: u2.id, method: 'POST', body: { toState: '已送达' }, expect: 200,
  });
  const mine = await request(`/api/errands?view=${VIEWS.MINE}`, { userId: u1.id });
  return mine.data.find((row) => row.id === id)?.deliveryCode;
}

const titles = {
  auth: '组长 · 认证与会话接口（register / login / me / logout）',
  errands: '组员 B · 代取单主流程接口（errands 全组）',
  wallet: '组员 C · 钱包 / 充值 / 评价接口',
  ops: '组员 D · 用户 / 消息 / 纠纷 / AI 助手接口',
};

console.log(`校园跑腿代取系统 · 分组调试 [${role}]`);
console.log(`${titles[role]}`);
console.log(`临时服务 ${env.base}，独立数据库，调试结束自动清理\n`);

try {
  if (role === 'auth') {
    console.log('场景 1 · 登录与当前身份');
    const signed = await signIn(env.base, 'aaa');
    check('aaa/123 登录返回 200', signed.response.status === 200, `HTTP ${signed.response.status}`);
    const token = signed.body.token;
    check('登录响应含 Bearer 令牌', Boolean(token));
    await request('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
      show: (data) => ({ displayName: data.displayName, role: data.role }),
    });
    await request('/api/auth/me', { expect: 401 });

    console.log('\n场景 2 · 公开注册与管理员唯一性');
    const payload = { account: 'debug_user', password: 'pass123', confirmPassword: 'pass123' };
    await request('/api/auth/register', {
      method: 'POST', body: payload, expect: 201,
      show: (data) => ({ role: data.user.role, displayName: data.user.displayName }),
    });
    await request('/api/auth/register', { method: 'POST', body: payload, expect: 409 });
    await request('/api/auth/register', {
      method: 'POST', body: { ...payload, account: 'admin' }, expect: 400,
    });

    console.log('\n场景 3 · 退出后令牌失效');
    await request('/api/auth/logout', {
      method: 'POST', expect: 200, headers: { Authorization: `Bearer ${token}` },
    });
    await request('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` }, expect: 401,
    });
  }

  if (role === 'errands') {
    console.log('场景 1 · 发布与大厅脱敏');
    const created = await publish();
    const id = created.data.id;
    const hall = await request(`/api/errands?view=${VIEWS.HALL}`, {
      userId: u1.id,
      show: (data) => ({ count: data.length, fields: Object.keys(data[0] ?? {}) }),
    });
    const leaked = ['pickupCode', 'shelfNo', 'recipientName', 'deliveryCode']
      .filter((field) => Object.hasOwn(hall.data[0] ?? {}, field));
    check('大厅不返回取件信息与送达确认码', leaked.length === 0, leaked.join('、') || '无敏感字段');

    console.log('\n场景 2 · 抢单并发与身份边界');
    await claim(id, u2.id);
    await claim(id, u3.id, 409);
    const assigned = await request(`/api/errands?view=${VIEWS.ASSIGNED}`, { userId: u2.id });
    check('接单 tab 出现该代取单', assigned.data.some((row) => row.id === id));

    console.log('\n场景 3 · 状态推进与送达确认码');
    await request(`/api/errands/${id}/advance`, {
      userId: u2.id, method: 'POST', body: { toState: '已取件' }, expect: 200,
    });
    await request(`/api/errands/${id}/advance`, {
      userId: u2.id, method: 'POST', body: { toState: '已送达' }, expect: 200,
    });
    const mine = await request(`/api/errands?view=${VIEWS.MINE}`, { userId: u1.id });
    const code = mine.data.find((row) => row.id === id)?.deliveryCode;
    check('发单 tab 显示六位送达确认码', /^\d{6}$/.test(code ?? ''), `码 ${code}`);
    await request(`/api/errands/${id}/complete`, {
      userId: u2.id, method: 'POST', body: { code: code === '000000' ? '111111' : '000000' }, expect: 400,
    });
    await request(`/api/errands/${id}/complete`, {
      userId: u2.id, method: 'POST', body: { code }, expect: 200,
      show: (data) => ({ status: data.status }),
    });

    console.log('\n场景 4 · 取消与纠纷提请');
    const cancelled = await publish();
    await request(`/api/errands/${cancelled.data.id}/cancel`, { userId: u1.id, method: 'POST' });
    const disputed = await publish();
    await claim(disputed.data.id, u2.id);
    await request(`/api/errands/${disputed.data.id}/dispute`, { userId: u3.id, method: 'POST', expect: 403 });
    await request(`/api/errands/${disputed.data.id}/dispute`, { userId: u1.id, method: 'POST' });
    await request('/api/messages', { userId: u1.id, show: (data) => ({ messages: data.length }) });
  }

  if (role === 'wallet') {
    console.log('场景 1 · 钱包与流水');
    const before = await request('/api/wallet', { userId: u1.id });
    await request('/api/wallet/entries', { userId: u1.id });
    await request('/api/topups', {
      userId: admin.id, method: 'POST', body: { amount: 10 }, expect: 403,
    });

    console.log('\n场景 2 · 充值申请与审批入账');
    const topup = await request('/api/topups', {
      userId: u1.id, method: 'POST', body: { amount: 20 }, expect: 201,
    });
    await request('/api/topups', { userId: u1.id, show: (data) => ({ count: data.length }) });
    await request(`/api/topups/${topup.data.id}/review`, {
      userId: admin.id, method: 'POST', body: { outcome: '已批准', note: '调试审批' }, expect: 200,
    });
    const after = await request('/api/wallet', { userId: u1.id });
    check('批准后余额增加', after.data.balance > before.data.balance,
      `${before.data.balance} → ${after.data.balance}`);
    await request(`/api/topups/${topup.data.id}/review`, {
      userId: admin.id, method: 'POST', body: { outcome: '已批准', note: '重复' }, expect: 409,
    });

    console.log('\n场景 3 · 完成后的双向评价');
    const created = await publish();
    const code = await deliver(created.data.id);
    await request(`/api/errands/${created.data.id}/complete`, {
      userId: u2.id, method: 'POST', body: { code }, expect: 200,
    });
    await request(`/api/errands/${created.data.id}/reviews`, {
      userId: u1.id, method: 'POST', body: { stars: 5, comment: '调试评价' }, expect: 201,
    });
    await request(`/api/errands/${created.data.id}/reviews`, {
      userId: u1.id, method: 'POST', body: { stars: 4, comment: '重复' }, expect: 409,
    });
    await request('/api/reviews', {
      userId: u1.id,
      show: (data) => ({ pending: data.pending.length, records: data.records.length }),
    });
  }

  if (role === 'ops') {
    console.log('场景 1 · 用户、消息与权限边界');
    await request('/api/users', { userId: u1.id, show: (data) => ({ count: data.length }) });
    await request('/api/messages', { userId: u1.id, show: (data) => ({ count: data.length }) });
    await request('/api/disputes', { userId: u1.id, expect: 403 });
    const disputes = await request('/api/disputes', { userId: admin.id });
    const created = await publish();
    await claim(created.data.id, u2.id);
    await request(`/api/errands/${created.data.id}/dispute`, { userId: u1.id, method: 'POST' });
    const after = await request('/api/disputes', { userId: admin.id });
    check('纠纷视图出现新提请的代取单', after.data.length > disputes.data.length,
      `${disputes.data.length} → ${after.data.length}`);

    console.log('\n场景 2 · 管理员仲裁与禁用账号');
    await request(`/api/disputes/${created.data.id}/resolve`, {
      userId: admin.id, method: 'POST', body: { outcome: '已完成', note: '' }, expect: 400,
    });
    await request(`/api/disputes/${created.data.id}/resolve`, {
      userId: admin.id, method: 'POST', body: { outcome: '已完成', note: '调试仲裁' }, expect: 200,
    });
    await request(`/api/users/${u3.id}/disable`, { userId: admin.id, method: 'POST' });
    await request('/api/errands', {
      userId: u3.id, method: 'POST', body: validPayload(), expect: 401,
    });

    console.log('\n场景 3 · AI 助手接口与 SSE 事件链');
    await request('/api/assistant/tools', { userId: u1.id, show: (data) => ({ tools: data.tools.length }) });
    await request('/api/assistant/status', {
      userId: u1.id,
      show: (data) => ({ mode: data.mode, protocol: data.protocol }),
    });
    const response = await fetch(`${env.base}/api/assistant/chat`, as(u1.id, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我兜里还有多少钱啊', history: [] }),
    }));
    const stream = await response.text();
    const events = stream.split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => JSON.parse(line.slice(5).trim()));
    const types = [...new Set(events.map((event) => event.type))];
    check('chat 返回 200 且事件非空', response.status === 200 && events.length > 0,
      `HTTP ${response.status}，${events.length} 个事件`);
    check('事件链包含工具调用', types.includes('tool_call'), types.join('→'));
    check('事件链包含反思事件', types.includes('reflect'), types.join('→'));
    check('事件链包含流式回答', types.includes('delta'), types.join('→'));
  }
} catch (error) {
  failures += 1;
  console.error(`  调试中断：${error.message}`);
} finally {
  await env.close();
}

console.log(`\n调试结束：${failures === 0 ? '全部步骤符合预期' : `${failures} 处未达预期，检查上面的 [FAIL] 行`}`);
if (failures) process.exitCode = 1;

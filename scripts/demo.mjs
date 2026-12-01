import { ROLES, VIEWS } from '../src/contract.js';
import { ensureSeedUsers, openDatabase } from '../src/db.js';
import { createAppServer } from '../src/server.js';
import { as, bindTokens, signIn, validPayload } from './support.mjs';

const db = openDatabase(':memory:');
const users = ensureSeedUsers(db);
bindTokens(db, users);
const [u1, u2, u3] = users.filter((user) => user.role === ROLES.CAMPUS_USER);
const admin = users.find((user) => user.role === ROLES.ADMIN);
const server = createAppServer({ db, defaultUserId: u1.id });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = false;

function check(label, condition, detail = '') {
  if (!condition) failed = true;
  const tag = condition ? '[OK]  ' : '[FAIL]';
  console.log(`  ${tag} ${label}${detail ? ` | ${detail}` : ''}`);
}

async function call(path, userId, { method = 'GET', body } = {}) {
  const options = as(userId, { method });
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`${base}${path}`, options);
  return { status: response.status, data: await response.json() };
}

function report(label, result, expected) {
  const ok = result.status === expected;
  check(label, ok, ok ? `HTTP ${result.status}` : `期望 HTTP ${expected}，实际 ${result.status}`);
  return result;
}

const publish = (userId) => call('/api/errands', userId, {
  method: 'POST',
  body: validPayload(),
});
const claim = (id, userId) => call(`/api/errands/${id}/claim`, userId, { method: 'POST' });
const advance = (id, toState) => call(`/api/errands/${id}/advance`, u2.id, {
  method: 'POST',
  body: { toState },
});
const complete = (id, code) => call(`/api/errands/${id}/complete`, u2.id, {
  method: 'POST',
  body: { code },
});
const getHall = () => call(`/api/errands?view=${VIEWS.HALL}`, u1.id);
const getMine = () => call(`/api/errands?view=${VIEWS.MINE}`, u1.id);
const getMessages = () => call('/api/messages', u1.id);
const getDisputes = () => call('/api/disputes', admin.id);

console.log('校园跑腿代取系统 · 一键演示');
console.log(`服务 127.0.0.1:${server.address().port}，内存数据库，演示结束自动关闭`);
console.log('身份：U1 发单人 / U2 接单人 / U3 抢单失败方 / 管理员');

try {
  const signedIn = await signIn(base, 'u1@campus.edu');
  check('U1 用口令登录并取得令牌', signedIn.response.status === 200, `HTTP ${signedIn.response.status}`);
  const u1Baseline = (await call('/api/wallet', u1.id)).data.balance;
  const u2Baseline = (await call('/api/wallet', u2.id)).data.balance;

  console.log('\n场景 A · 完整闭环');
  const main = report('U1 发布代取单', await publish(u1.id), 201);
  const mainId = main.data.id;
  check('新建状态为待接单', main.data.status === '待接单', `状态 ${main.data.status}`);

  const hall = report('查看待接单大厅', await getHall(), 200);
  const hallRow = hall.data.find((row) => row.id === mainId);
  console.log(`         大厅摘要字段：${hallRow ? Object.keys(hallRow).join(', ') : '(未找到)'}`);
  check('大厅列出该代取单', Boolean(hallRow));
  const leaked = hallRow
    ? ['pickupCode', 'shelfNo', 'recipientName', 'deliveryCode']
      .filter((field) => Object.hasOwn(hallRow, field))
    : ['(无响应行)'];
  check('大厅不含取件信息与送达确认码', leaked.length === 0);

  const claimed = report('U2 抢单', await claim(mainId, u2.id), 200);
  check('抢单后状态为已接单', claimed.data.status === '已接单', `状态 ${claimed.data.status}`);
  const race = report('U3 抢同一条代取单（应失败）', await claim(mainId, u3.id), 409);
  console.log(`         ${race.data.errors.join('；')}`);
  const hallAfterClaim = report('再看待接单大厅', await getHall(), 200);
  check('抢单后该代取单从大厅消失', !hallAfterClaim.data.some((row) => row.id === mainId));
  const assigned = report('查看 U2 的接单 tab', await call(`/api/errands?view=${VIEWS.ASSIGNED}`, u2.id), 200);
  check('接单 tab 出现这条代取单', assigned.data.some((row) => row.id === mainId));

  const picked = report('U2 标记已取件', await advance(mainId, '已取件'), 200);
  check('状态为已取件', picked.data.status === '已取件', `状态 ${picked.data.status}`);
  const delivered = report('U2 标记已送达', await advance(mainId, '已送达'), 200);
  check('状态为已送达', delivered.data.status === '已送达', `状态 ${delivered.data.status}`);

  const mine = report('U1 查看发单 tab', await getMine(), 200);
  const deliveryCode = mine.data.find((row) => row.id === mainId)?.deliveryCode;
  check('发单 tab 显示六位送达确认码', /^\d{6}$/.test(deliveryCode ?? ''), `码 ${deliveryCode}`);
  console.log(`  U1 交出送达确认码：${deliveryCode}`);
  const wrongCode = deliveryCode === '000000' ? '111111' : '000000';
  const wrong = report('U2 故意输错送达确认码（应失败）', await complete(mainId, wrongCode), 400);
  console.log(`         ${wrong.data.errors.join('；')}`);
  const stillDelivered = report('查看输错后的接单 tab', await call(`/api/errands?view=${VIEWS.ASSIGNED}`, u2.id), 200);
  check('输错后状态仍为已送达', stillDelivered.data.find((row) => row.id === mainId)?.status === '已送达');
  const done = report('U2 输入正确送达确认码完成', await complete(mainId, deliveryCode), 200);
  check('最终状态为已完成', done.data.status === '已完成', `状态 ${done.data.status}`);
  const u2Wallet = report('U2 查看钱包余额', await call('/api/wallet', u2.id), 200);
  check('完成后报酬划入接单人钱包', u2Wallet.data.balance === u2Baseline + 3,
    `余额 ${u2Wallet.data.balance} 元`);

  const messages = report('查看 U1 站内消息', await getMessages(), 200);
  const mainMessages = messages.data.filter((message) => message.errandId === mainId);
  check('完整闭环留下 5 条状态变化记录', mainMessages.length === 5, `${mainMessages.length} 条`);
  check('末条含已完成', mainMessages.some((message) => message.body.includes('已完成')));
  for (const message of mainMessages) console.log(`         · ${message.body}`);

  console.log('\n场景 B · 待接单取消');
  const cancelledSource = report('U1 再发一条代取单', await publish(u1.id), 201);
  const cancelledId = cancelledSource.data.id;
  const cancelled = report('U1 取消代取单', await call(`/api/errands/${cancelledId}/cancel`, u1.id, {
    method: 'POST',
  }), 200);
  check('状态为已取消', cancelled.data.status === '已取消', `状态 ${cancelled.data.status}`);
  const hallAfterCancel = report('查看待接单大厅', await getHall(), 200);
  check('取消后待接单大厅不再显示', !hallAfterCancel.data.some((row) => row.id === cancelledId));
  const cancelMessages = report('查看取消后的站内消息', await getMessages(), 200);
  check('站内消息记录了已取消', cancelMessages.data.some(
    (message) => message.errandId === cancelledId && message.body.includes('已取消'),
  ));

  console.log('\n场景 C · 纠纷仲裁与账号禁用');
  const disputeSource = report('U1 发单', await publish(u1.id), 201);
  const disputeId = disputeSource.data.id;
  report('U2 抢单', await claim(disputeId, u2.id), 200);
  report('U3 非当事人提请纠纷（应失败）', await call(`/api/errands/${disputeId}/dispute`, u3.id, {
    method: 'POST',
  }), 403);
  report('U1 提请纠纷', await call(`/api/errands/${disputeId}/dispute`, u1.id, {
    method: 'POST',
  }), 200);
  const disputes = report('管理员查看纠纷视图', await getDisputes(), 200);
  check('纠纷视图列出这条代取单', disputes.data.some((row) => row.id === disputeId), `${disputes.data.length} 条`);
  report('空备注仲裁（应失败）', await call(`/api/disputes/${disputeId}/resolve`, admin.id, {
    method: 'POST',
    body: { outcome: '已完成', note: '' },
  }), 400);

  const note = '确认已送达但送达确认码遗失';
  const resolved = report('管理员强制完成（带备注）', await call(`/api/disputes/${disputeId}/resolve`, admin.id, {
    method: 'POST',
    body: { outcome: '已完成', note },
  }), 200);
  check('状态为已完成', resolved.data.status === '已完成', `状态 ${resolved.data.status}`);
  console.log(`         仲裁备注：${resolved.data.adminNote}`);
  const mineAfter = report('U1 查看发单 tab', await getMine(), 200);
  check('发单 tab 可回看仲裁备注', mineAfter.data.find((row) => row.id === disputeId)?.adminNote === note);
  const disputesAfter = report('再看纠纷视图', await getDisputes(), 200);
  check('仲裁后该代取单离开纠纷视图', !disputesAfter.data.some((row) => row.id === disputeId));

  report('管理员禁用 U3', await call(`/api/users/${u3.id}/disable`, admin.id, {
    method: 'POST',
  }), 200);
  const disabledPublish = report('U3 发单（令牌失效）', await publish(u3.id), 401);
  console.log(`         ${disabledPublish.data.errors.join('；')}`);
  report('U3 抢单（令牌失效）', await claim(mainId, u3.id), 401);

  console.log('\n场景 D · 充值申请与互评');
  const topup = report('U1 提交充值申请', await call('/api/topups', u1.id, {
    method: 'POST', body: { amount: 20 },
  }), 201);
  report('管理员批准充值', await call(`/api/topups/${topup.data.id}/review`, admin.id, {
    method: 'POST', body: { outcome: '已批准', note: '演示审批通过' },
  }), 200);
  const u1Wallet = report('U1 查看钱包余额', await call('/api/wallet', u1.id), 200);
  check('充值批准后余额增加', u1Wallet.data.balance > u1Baseline,
    `余额 ${u1Wallet.data.balance} 元`);
  report('U1 评价已完成的代取单', await call(`/api/errands/${mainId}/reviews`, u1.id, {
    method: 'POST', body: { stars: 5, comment: '交付顺利' },
  }), 201);
  const reviews = report('U1 查看评价记录', await call('/api/reviews', u1.id), 200);
  check('评价记录包含该代取单', reviews.data.records.some((row) => row.errandId === mainId));

  console.log('\n演示完成：四个场景全部跑通，数据只存在于内存，data/errand.db 未被改动。');
} catch (error) {
  failed = true;
  console.error(`  演示中断：${error.message}`);
} finally {
  await new Promise((resolve) => server.close(resolve));
  db.close();
}

if (failed) {
  console.error('演示中有步骤未达预期，请检查上面的 [FAIL] 行。');
  process.exitCode = 1;
}

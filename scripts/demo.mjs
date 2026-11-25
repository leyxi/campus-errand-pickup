import { ROLES, VIEWS } from '../src/contract.js';
import { ensureSeedUsers, openDatabase } from '../src/db.js';
import { createAppServer } from '../src/server.js';
import { as, validPayload } from './support.mjs';

const db = openDatabase(':memory:');
const users = ensureSeedUsers(db);
const [u1, u2, u3] = users.filter((user) => user.role === ROLES.CAMPUS_USER);
const admin = users.find((user) => user.role === ROLES.ADMIN);
const server = createAppServer({ db, publisherId: u1.id });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = false;
const okTag = (ok) => (ok ? '[OK]  ' : '[FAIL]');

function mark(ok) {
  if (!ok) failed = true;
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
  mark(ok);
  console.log(`  ${okTag(ok)} ${label} -> HTTP ${result.status}`);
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
const hallRows = () => call(`/api/errands?view=${VIEWS.HALL}`, u1.id);
const mineRows = () => call(`/api/errands?view=${VIEWS.MINE}`, u1.id);

console.log('校园跑腿代取系统 · 一键演示');
console.log(`服务 127.0.0.1:${server.address().port}，内存数据库，演示结束自动关闭`);
console.log('身份：U1 发单人 / U2 接单人 / U3 抢单失败方 / 管理员');

console.log('\n场景 A · 完整闭环');
const main = report('U1 发布代取单', await publish(u1.id), 201);
const mainId = main.data.id;
console.log(`         代取单 #${mainId}，状态 ${main.data.status}`);

const hall = await hallRows();
const hallRow = hall.data.find((row) => row.id === mainId);
console.log(`         大厅摘要字段：${Object.keys(hallRow).join(', ')}`);
const leaked = ['pickupCode', 'shelfNo', 'recipientName', 'deliveryCode']
  .filter((field) => Object.hasOwn(hallRow, field));
mark(leaked.length === 0);
console.log(`  ${okTag(leaked.length === 0)} 大厅不含取件信息与送达确认码`);

report('U2 抢单', await claim(mainId, u2.id), 200);
const race = report('U3 抢同一条代取单（应失败）', await claim(mainId, u3.id), 409);
console.log(`         ${race.data.errors.join('；')}`);
report('U2 标记已取件', await advance(mainId, '已取件'), 200);
report('U2 标记已送达', await advance(mainId, '已送达'), 200);

const mine = await mineRows();
const deliveryCode = mine.data.find((row) => row.id === mainId).deliveryCode;
console.log(`  U1 交出送达确认码：${deliveryCode}`);
const wrongCode = deliveryCode === '000000' ? '111111' : '000000';
const wrong = report(
  'U2 故意输错送达确认码（应失败）',
  await complete(mainId, wrongCode),
  400,
);
console.log(`         ${wrong.data.errors.join('；')}`);
report('U2 输入正确送达确认码完成', await complete(mainId, deliveryCode), 200);

const messages = await call('/api/messages', u1.id);
const mainMessages = messages.data.filter((message) => message.errandId === mainId);
mark(mainMessages.length === 5);
console.log(`  ${okTag(mainMessages.length === 5)} U1 站内消息 ${mainMessages.length} 条`);
for (const message of mainMessages) console.log(`         · ${message.body}`);

console.log('\n场景 B · 待接单取消');
const cancelledSource = report('U1 再发一条代取单', await publish(u1.id), 201);
const cancelledId = cancelledSource.data.id;
report('U1 取消代取单', await call(`/api/errands/${cancelledId}/cancel`, u1.id, {
  method: 'POST',
}), 200);
const hallAfter = await hallRows();
const stillVisible = hallAfter.data.some((row) => row.id === cancelledId);
mark(!stillVisible);
console.log(`  ${okTag(!stillVisible)} 取消后待接单大厅不再显示`);

console.log('\n场景 C · 纠纷仲裁与账号禁用');
const disputeSource = report('U1 发单', await publish(u1.id), 201);
const disputeId = disputeSource.data.id;
report('U2 抢单', await claim(disputeId, u2.id), 200);
report('U1 提请纠纷', await call(`/api/errands/${disputeId}/dispute`, u1.id, {
  method: 'POST',
}), 200);
const disputes = await call('/api/disputes', admin.id);
mark(disputes.data.some((row) => row.id === disputeId));
console.log(`  ${okTag(disputes.data.some((row) => row.id === disputeId))} 纠纷视图列出 ${disputes.data.length} 条待仲裁代取单`);

const note = '确认已送达但送达确认码遗失';
const resolved = report(
  '管理员强制完成（带备注）',
  await call(`/api/disputes/${disputeId}/resolve`, admin.id, {
    method: 'POST',
    body: { outcome: '已完成', note },
  }),
  200,
);
console.log(`         仲裁备注：${resolved.data.adminNote}`);
const mineAfter = await mineRows();
const noteVisible = mineAfter.data.find((row) => row.id === disputeId)?.adminNote === note;
mark(noteVisible);
console.log(`  ${okTag(noteVisible)} 发单 tab 可回看仲裁备注`);

report('管理员禁用 U3', await call(`/api/users/${u3.id}/disable`, admin.id, {
  method: 'POST',
}), 200);
const disabledPublish = report('U3 发单（应失败）', await publish(u3.id), 400);
console.log(`         ${disabledPublish.data.errors.join('；')}`);

console.log('\n演示完成：三个场景全部跑通，数据只存在于内存，data/errand.db 未被改动。');

await new Promise((resolve) => server.close(resolve));
db.close();
if (failed) {
  console.error('演示中有步骤未达预期，请检查上面的 [FAIL] 行。');
  process.exitCode = 1;
}

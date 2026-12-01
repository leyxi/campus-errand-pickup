import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { as, bindTokens, startTestServer } from '../scripts/support.mjs';

let server;
let u1;
let u2;
let admin;

before(async () => {
  server = await startTestServer('campus-errand-wallet-');
  [u1, u2] = server.campusUsers;
  ({ admin } = server);
});

after(async () => {
  if (server) await server.close();
});

async function get(path, userId) {
  const response = await fetch(`${server.base}${path}`, as(userId));
  return { response, body: await response.json() };
}

async function post(path, userId, body) {
  const response = await fetch(`${server.base}${path}`, as(userId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
  return { response, body: await response.json() };
}

test('预置校园用户带演示余额，冻结金额为零', async () => {
  const { response, body } = await get('/api/wallet', u1.id);
  assert.equal(response.status, 200);
  assert.equal(body.balance, 100);
  assert.equal(body.frozen, 0);
  for (const field of ['balance', 'frozen']) {
    assert.equal(Object.hasOwn(body, field), true, `钱包响应应含 ${field}`);
  }
  for (const field of ['userId', 'entries', 'passwordHash']) {
    assert.equal(Object.hasOwn(body, field), false, `钱包响应不应含 ${field}`);
  }
});

test('新建校园用户的钱包余额与冻结金额均为零', async () => {
  const response = await fetch(`${server.base}/api/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      studentNo: '20268800', campusEmail: 'zero@campus.edu', password: 'campus123',
    }),
  });
  const created = await response.json();
  bindTokens(server.db, [{ id: created.id }]);
  const { body } = await get('/api/wallet', created.id);
  assert.equal(body.balance, 0);
  assert.equal(body.frozen, 0);
});

test('校园用户可提交充值申请，初始状态为待审批', async () => {
  const { response, body } = await post('/api/topups', u1.id, { amount: 50 });
  assert.equal(response.status, 201);
  assert.equal(body.status, '待审批');
  assert.equal(body.amount, 50);
  assert.equal(body.userId, u1.id);
  assert.equal(Object.hasOwn(body, 'reviewedAt'), false);
});

test('非管理员审批返回 403', async () => {
  const created = await post('/api/topups', u2.id, { amount: 20 });
  const result = await post(`/api/topups/${created.body.id}/review`, u2.id, {
    outcome: '已批准', note: '自己批准',
  });
  assert.equal(result.response.status, 403);
});

test('管理员批准后余额增加且不能重复审批', async () => {
  const created = await post('/api/topups', u1.id, { amount: 30 });
  const before = (await get('/api/wallet', u1.id)).body.balance;
  const approved = await post(`/api/topups/${created.body.id}/review`, admin.id, {
    outcome: '已批准', note: '核对通过',
  });
  assert.equal(approved.response.status, 200);
  assert.equal(approved.body.status, '已批准');
  assert.equal((await get('/api/wallet', u1.id)).body.balance, before + 30);

  const again = await post(`/api/topups/${created.body.id}/review`, admin.id, {
    outcome: '已批准', note: '再批一次',
  });
  assert.equal(again.response.status, 409);
  assert.ok(again.body.errors.some((error) => error.includes('重复')));
  assert.equal((await get('/api/wallet', u1.id)).body.balance, before + 30);
});

test('拒绝充值申请不入账', async () => {
  const created = await post('/api/topups', u2.id, { amount: 99 });
  const before = (await get('/api/wallet', u2.id)).body.balance;
  const rejected = await post(`/api/topups/${created.body.id}/review`, admin.id, {
    outcome: '已拒绝', note: '来源不明',
  });
  assert.equal(rejected.response.status, 200);
  assert.equal(rejected.body.status, '已拒绝');
  assert.equal((await get('/api/wallet', u2.id)).body.balance, before);
});

test('充值金额非法时返回 400 且不生成申请', async () => {
  const before = (await get('/api/topups', u1.id)).body.length;
  for (const amount of [0, -10, 'many', null]) {
    const result = await post('/api/topups', u1.id, { amount });
    assert.equal(result.response.status, 400);
  }
  assert.equal((await get('/api/topups', u1.id)).body.length, before);
});

test('校园用户只看自己的申请，管理员看全部', async () => {
  await post('/api/topups', u1.id, { amount: 7 });
  const mine = (await get('/api/topups', u1.id)).body;
  const other = (await get('/api/topups', u2.id)).body;
  const all = (await get('/api/topups', admin.id)).body;
  assert.ok(mine.length > 0);
  assert.equal(mine.some((row) => row.userId !== u1.id), false);
  assert.equal(other.some((row) => row.userId === u1.id), false);
  assert.ok(all.length >= mine.length + other.length);
});

test('审批缺少备注返回 400', async () => {
  const created = await post('/api/topups', u1.id, { amount: 11 });
  const result = await post(`/api/topups/${created.body.id}/review`, admin.id, {
    outcome: '已批准', note: '',
  });
  assert.equal(result.response.status, 400);
  assert.ok(result.body.errors.some((error) => error.includes('note')));
});

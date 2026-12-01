import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { as, bindTokens, startTestServer, validPayload } from '../scripts/support.mjs';

let server;
let u1;
let u2;
let admin;

before(async () => {
  server = await startTestServer('campus-errand-funds-');
  [u1, u2] = server.campusUsers;
  ({ admin } = server);
});

after(async () => {
  if (server) await server.close();
});

async function call(path, userId, body) {
  const options = as(userId, { method: body === undefined ? 'GET' : 'POST' });
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`${server.base}${path}`, options);
  return { response, body: await response.json() };
}

const walletOf = async (userId) => (await call('/api/wallet', userId)).body;
const publish = (userId = u1.id, reward = 3) =>
  call('/api/errands', userId, { ...validPayload(), reward });

async function finishClaimed(errandId) {
  await call(`/api/errands/${errandId}/claim`, u2.id, {});
  await call(`/api/errands/${errandId}/advance`, u2.id, { toState: '已取件' });
  await call(`/api/errands/${errandId}/advance`, u2.id, { toState: '已送达' });
  const mine = await call('/api/errands?view=mine', u1.id);
  const code = mine.body.find((row) => row.id === errandId).deliveryCode;
  return call(`/api/errands/${errandId}/complete`, u2.id, { code });
}

test('发布代取单时冻结报酬，余额与冻结金额同步变化', async () => {
  const before = await walletOf(u1.id);
  const created = await publish();
  assert.equal(created.response.status, 201);
  const after = await walletOf(u1.id);
  assert.equal(after.balance, before.balance - 3);
  assert.equal(after.frozen, before.frozen + 3);
});

test('余额不足时发单被拒绝且不产生代取单', async () => {
  const created = await fetch(`${server.base}/api/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      studentNo: '20268810', campusEmail: 'poor@campus.edu', password: 'campus123',
    }),
  });
  const user = await created.json();
  bindTokens(server.db, [{ id: user.id }]);
  const beforeHall = (await call('/api/errands?view=hall', u1.id)).body.length;

  const result = await publish(user.id, 10);
  assert.equal(result.response.status, 400);
  assert.ok(result.body.errors.some((error) => error.includes('钱包余额不足')));
  assert.equal((await walletOf(user.id)).frozen, 0);
  assert.equal((await call('/api/errands?view=hall', u1.id)).body.length, beforeHall);
});

test('待接单取消后冻结金额原路退回', async () => {
  const before = await walletOf(u1.id);
  const created = await publish();
  const cancelled = await call(`/api/errands/${created.body.id}/cancel`, u1.id, {});
  assert.equal(cancelled.response.status, 200);
  const after = await walletOf(u1.id);
  assert.equal(after.balance, before.balance);
  assert.equal(after.frozen, before.frozen);
});

test('确认完成后报酬划转给接单人', async () => {
  const payerBefore = await walletOf(u1.id);
  const payeeBefore = await walletOf(u2.id);
  const created = await publish();
  const done = await finishClaimed(created.body.id);
  assert.equal(done.response.status, 200);
  const payerAfter = await walletOf(u1.id);
  const payeeAfter = await walletOf(u2.id);
  assert.equal(payerAfter.balance, payerBefore.balance - 3);
  assert.equal(payerAfter.frozen, payerBefore.frozen);
  assert.equal(payeeAfter.balance, payeeBefore.balance + 3);

  const repeated = await call(`/api/errands/${created.body.id}/complete`, u2.id, {
    code: done.body.deliveryCode ?? '000000',
  });
  assert.equal(repeated.response.status, 409);
  assert.equal((await walletOf(u2.id)).balance, payeeAfter.balance);
});

test('纠纷置为已取消时退回冻结金额', async () => {
  const before = await walletOf(u1.id);
  const created = await publish();
  await call(`/api/errands/${created.body.id}/claim`, u2.id, {});
  await call(`/api/errands/${created.body.id}/dispute`, u1.id, {});
  const resolved = await call(`/api/disputes/${created.body.id}/resolve`, admin.id, {
    outcome: '已取消', note: '双方同意终止',
  });
  assert.equal(resolved.response.status, 200);
  const after = await walletOf(u1.id);
  assert.equal(after.balance, before.balance);
  assert.equal(after.frozen, before.frozen);
});

test('钱包流水通过接口逐笔可核对金额变化', async () => {
  const created = await publish();
  const errandId = created.body.id;
  const payerBefore = (await call('/api/wallet/entries', u1.id)).body;
  assert.ok(payerBefore.some((entry) => entry.errandId === errandId
    && entry.kind === '冻结' && entry.amount === -3));

  await finishClaimed(errandId);
  const payerAfter = (await call('/api/wallet/entries', u1.id)).body;
  const payeeAfter = (await call('/api/wallet/entries', u2.id)).body;
  assert.ok(payerAfter.some((entry) => entry.errandId === errandId
    && entry.kind === '划转' && entry.amount === -3));
  assert.ok(payeeAfter.some((entry) => entry.errandId === errandId
    && entry.kind === '划转' && entry.amount === 3));
  for (const entry of payerAfter) {
    assert.equal(Object.hasOwn(entry, 'passwordHash'), false);
  }
});

test('纠纷强制完成同样把报酬划转给接单人', async () => {
  const payerBefore = await walletOf(u1.id);
  const payeeBefore = await walletOf(u2.id);
  const created = await publish();
  await call(`/api/errands/${created.body.id}/claim`, u2.id, {});
  await call(`/api/errands/${created.body.id}/dispute`, u1.id, {});
  const resolved = await call(`/api/disputes/${created.body.id}/resolve`, admin.id, {
    outcome: '已完成', note: '确认已送达但码遗失',
  });
  assert.equal(resolved.response.status, 200);
  const payerAfter = await walletOf(u1.id);
  const payeeAfter = await walletOf(u2.id);
  assert.equal(payerAfter.balance, payerBefore.balance - 3);
  assert.equal(payerAfter.frozen, payerBefore.frozen);
  assert.equal(payeeAfter.balance, payeeBefore.balance + 3);

  const again = await call(`/api/disputes/${created.body.id}/resolve`, admin.id, {
    outcome: '已完成', note: '再处理一次',
  });
  assert.equal(again.response.status, 409);
  assert.equal((await walletOf(u2.id)).balance, payeeAfter.balance);
});

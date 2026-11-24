import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDENTITY_HEADER, ROLES, VIEWS } from '../src/contract.js';
import { ensureSeedUsers, openDatabase } from '../src/db.js';
import { createAppServer } from '../src/server.js';

const REQUIRED_DETAIL_FIELDS = ['pickupCode', 'shelfNo', 'recipientName'];

let tempDir;
let db;
let server;
let base;
let publisher;
let assignee;
let stranger;

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'campus-errand-claim-'));
  db = openDatabase(join(tempDir, 'test.db'));
  const users = ensureSeedUsers(db).filter((user) => user.role === ROLES.CAMPUS_USER);
  [publisher, assignee, stranger] = users;

  server = createAppServer({ db, publisherId: publisher.id });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db) db.close();
  if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => {});
});

function as(userId, options = {}) {
  return {
    ...options,
    headers: { ...(options.headers ?? {}), [IDENTITY_HEADER]: String(userId) },
  };
}

function validPayload() {
  return {
    pickupPoint: '校内快递驿站 A',
    deliveryPoint: '3 号宿舍楼下',
    pickupCode: '8-3-2041',
    shelfNo: 'B12-07',
    recipientName: '张三',
    reward: 3,
  };
}

async function publish(userId = publisher.id) {
  const response = await fetch(`${base}/api/errands`, as(userId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(validPayload()),
  }));
  return { response, body: await response.json() };
}

async function claim(errandId, userId = assignee.id) {
  const response = await fetch(
    `${base}/api/errands/${errandId}/claim`,
    as(userId, { method: 'POST' }),
  );
  return { response, body: await response.json() };
}

async function advance(errandId, toState, userId = assignee.id) {
  const response = await fetch(
    `${base}/api/errands/${errandId}/advance`,
    as(userId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toState }),
    }),
  );
  return { response, body: await response.json() };
}

async function getList(userId, view) {
  return fetch(`${base}/api/errands?view=${view}`, as(userId))
    .then((response) => response.json());
}

async function getMessages(userId) {
  return fetch(`${base}/api/messages`, as(userId))
    .then((response) => response.json());
}

async function freshClaimed() {
  const created = (await publish()).body;
  await claim(created.id);
  return created.id;
}

async function freshDelivered() {
  const id = await freshClaimed();
  await advance(id, '已取件');
  await advance(id, '已送达');
  return id;
}

test('抢单成功后代取单变为已接单', async () => {
  const created = (await publish()).body;
  const result = await claim(created.id);
  assert.equal(result.response.status, 200);
  assert.equal(result.body.status, '已接单');
});

test('并发抢同一条代取单只有一个成功', async () => {
  const created = (await publish()).body;
  const results = await Promise.all([
    claim(created.id, assignee.id),
    claim(created.id, stranger.id),
  ]);
  assert.equal(results.filter((result) => result.response.status === 200).length, 1);
});

test('抢单失败返回明确提示', async () => {
  const created = (await publish()).body;
  await claim(created.id, assignee.id);
  const result = await claim(created.id, stranger.id);
  assert.equal(result.response.status, 409);
  assert.ok(result.body.errors.some((error) => error.includes('已被接单')));
});

test('抢单失败不改动接单人', async () => {
  const created = (await publish()).body;
  await claim(created.id, assignee.id);
  await claim(created.id, stranger.id);
  assert.ok((await getList(assignee.id, VIEWS.ASSIGNED)).some((row) => row.id === created.id));
  assert.equal(
    (await getList(stranger.id, VIEWS.ASSIGNED)).some((row) => row.id === created.id),
    false,
  );
});

test('发单人不能抢自己的代取单', async () => {
  const created = (await publish()).body;
  const result = await claim(created.id, publisher.id);
  assert.equal(result.response.status, 403);
  assert.ok(result.body.errors.some((error) => error.includes('发单人')));
});

test('接单 tab 只显示自己抢到的代取单', async () => {
  const created = (await publish()).body;
  await claim(created.id, assignee.id);
  assert.ok((await getList(assignee.id, VIEWS.ASSIGNED)).some((row) => row.id === created.id));
  assert.equal(
    (await getList(stranger.id, VIEWS.ASSIGNED)).some((row) => row.id === created.id),
    false,
  );
});

test('抢到单的接单人能看到取件信息', async () => {
  const id = await freshClaimed();
  const row = (await getList(assignee.id, VIEWS.ASSIGNED)).find((item) => item.id === id);
  for (const field of REQUIRED_DETAIL_FIELDS) {
    assert.equal(Object.hasOwn(row, field), true, `接单 tab 应含 ${field}`);
  }
});

test('接单 tab 的取件码与发布内容一致', async () => {
  const id = await freshClaimed();
  const row = (await getList(assignee.id, VIEWS.ASSIGNED)).find((item) => item.id === id);
  assert.equal(row.pickupCode, validPayload().pickupCode);
});

test('待接单大厅对其他校园用户不含取件信息', async () => {
  const pending = (await publish()).body;
  const row = (await getList(stranger.id, VIEWS.HALL)).find((item) => item.id === pending.id);
  assert.ok(row);
  assert.equal(Object.hasOwn(row, 'pickupCode'), false);
});

test('其他校园用户的接单 tab 读不到别人的代取单', async () => {
  const id = await freshClaimed();
  assert.equal(
    (await getList(stranger.id, VIEWS.ASSIGNED)).some((row) => row.id === id),
    false,
  );
});

test('发单 tab 在流转后仍显示取件信息', async () => {
  const id = await freshClaimed();
  const row = (await getList(publisher.id, VIEWS.MINE)).find((item) => item.id === id);
  assert.equal(row.shelfNo, validPayload().shelfNo);
});

test('发单 tab 状态与流转同步', async () => {
  const id = await freshClaimed();
  const row = (await getList(publisher.id, VIEWS.MINE)).find((item) => item.id === id);
  assert.equal(row.status, '已接单');
});

test('接单人可标记已取件', async () => {
  const id = await freshClaimed();
  const result = await advance(id, '已取件');
  assert.equal(result.response.status, 200);
  assert.equal(result.body.status, '已取件');
});

test('接单人可依次标记已送达', async () => {
  const id = await freshClaimed();
  await advance(id, '已取件');
  const result = await advance(id, '已送达');
  assert.equal(result.response.status, 200);
  assert.equal(result.body.status, '已送达');
});

test('非法状态跳跃被拒绝', async () => {
  const id = await freshClaimed();
  const result = await advance(id, '已送达');
  assert.equal(result.response.status, 409);
  assert.ok(result.body.errors.some((error) => error.includes('非法状态流转')));
});

test('待接单不能直接推进到已送达', async () => {
  const created = (await publish()).body;
  const result = await advance(created.id, '已送达');
  assert.equal(result.response.status, 403);
});

test('非接单人不能推进状态', async () => {
  const id = await freshClaimed();
  const result = await advance(id, '已取件', stranger.id);
  assert.equal(result.response.status, 403);
});

test('已送达不能通过状态推进直接完成', async () => {
  const id = await freshDelivered();
  const result = await advance(id, '已完成');
  assert.equal(result.response.status, 409);
});

test('每次流转发单人收到站内消息', async () => {
  const created = (await publish()).body;
  await claim(created.id);
  await advance(created.id, '已取件');
  await advance(created.id, '已送达');
  const messages = (await getMessages(publisher.id))
    .filter((message) => message.errandId === created.id);
  assert.equal(messages.length, 4);
});

test('每次流转接单人收到站内消息', async () => {
  const created = (await publish()).body;
  await claim(created.id);
  await advance(created.id, '已取件');
  await advance(created.id, '已送达');
  const messages = (await getMessages(assignee.id))
    .filter((message) => message.errandId === created.id);
  assert.equal(messages.length, 3);
});

test('流转后待接单大厅不再显示该代取单', async () => {
  const id = await freshClaimed();
  assert.equal((await getList(publisher.id, VIEWS.HALL)).some((row) => row.id === id), false);
});

test('状态流转矩阵：已接单只允许推进到已取件', async () => {
  for (const [toState, allowed] of [
    ['已送达', false],
    ['已完成', false],
    ['已取消', false],
    ['待接单', false],
    ['未知状态', false],
    ['已取件', true],
  ]) {
    const id = await freshClaimed();
    const result = await advance(id, toState);
    assert.equal(result.response.status === 200, allowed, `${toState} 的流转合法性`);
  }
});

test('状态流转矩阵：已取件只允许推进到已送达', async () => {
  for (const [toState, allowed] of [
    ['已接单', false],
    ['已完成', false],
    ['未知状态', false],
    ['已送达', true],
  ]) {
    const id = await freshClaimed();
    await advance(id, '已取件');
    const result = await advance(id, toState);
    assert.equal(result.response.status === 200, allowed, `${toState} 的流转合法性`);
  }
});

test('手动刷新后接单 tab 状态一致', async () => {
  const id = await freshClaimed();
  await advance(id, '已取件');
  const first = await getList(assignee.id, VIEWS.ASSIGNED);
  const second = await getList(assignee.id, VIEWS.ASSIGNED);
  assert.equal(first.find((row) => row.id === id).status, '已取件');
  assert.equal(second.find((row) => row.id === id).status, '已取件');
});

test('代取单创建后初始状态为待接单', async () => {
  const created = (await publish()).body;
  assert.equal(created.status, '待接单');
});

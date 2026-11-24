import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDENTITY_HEADER, ROLES, VIEWS } from '../src/contract.js';
import { ensureSeedUsers, openDatabase } from '../src/db.js';
import { createAppServer } from '../src/server.js';

let tempDir;
let db;
let server;
let base;
let publisher;
let assignee;
let stranger;

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'campus-errand-code-'));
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
  return response;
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
  return response;
}

async function complete(errandId, code, userId = assignee.id) {
  const response = await fetch(
    `${base}/api/errands/${errandId}/complete`,
    as(userId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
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

async function deliveryCodeOf(errandId) {
  const mine = await getList(publisher.id, VIEWS.MINE);
  return mine.find((row) => row.id === errandId).deliveryCode;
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
  return { id, code: await deliveryCodeOf(id) };
}

test('发单 tab 显示六位送达确认码', async () => {
  const created = (await publish()).body;
  const code = await deliveryCodeOf(created.id);
  assert.match(code, /^\d{6}$/);
});

test('待接单大厅不返回送达确认码', async () => {
  const created = (await publish()).body;
  const row = (await getList(stranger.id, VIEWS.HALL)).find((item) => item.id === created.id);
  assert.ok(row);
  assert.equal(Object.hasOwn(row, 'deliveryCode'), false);
});

test('接单 tab 不返回送达确认码', async () => {
  const id = await freshClaimed();
  const row = (await getList(assignee.id, VIEWS.ASSIGNED)).find((item) => item.id === id);
  assert.equal(Object.hasOwn(row, 'deliveryCode'), false);
});

test('其他校园用户的发单 tab 读不到别人的送达确认码', async () => {
  const created = (await publish()).body;
  const mine = await getList(stranger.id, VIEWS.MINE);
  assert.equal(mine.some((row) => row.id === created.id), false);
});

test('抢单响应不返回送达确认码', async () => {
  const created = (await publish()).body;
  const body = await (await claim(created.id)).json();
  assert.equal(Object.hasOwn(body, 'deliveryCode'), false);
});

test('状态推进响应不返回送达确认码', async () => {
  const id = await freshClaimed();
  const body = await (await advance(id, '已取件')).json();
  assert.equal(Object.hasOwn(body, 'deliveryCode'), false);
});

test('完成响应不返回送达确认码', async () => {
  const { id, code } = await freshDelivered();
  const result = await complete(id, code);
  assert.equal(Object.hasOwn(result.body, 'deliveryCode'), false);
});

test('正确送达确认码置为已完成', async () => {
  const { id, code } = await freshDelivered();
  const result = await complete(id, code);
  assert.equal(result.response.status, 200);
  assert.equal(result.body.status, '已完成');
});

test('错误送达确认码返回明确提示', async () => {
  const { id, code } = await freshDelivered();
  const wrong = code === '000000' ? '111111' : '000000';
  const result = await complete(id, wrong);
  assert.equal(result.response.status, 400);
  assert.ok(result.body.errors.some((error) => error.includes('送达确认码')));
});

test('错误送达确认码不改变状态', async () => {
  const { id, code } = await freshDelivered();
  const wrong = code === '000000' ? '111111' : '000000';
  await complete(id, wrong);
  const row = (await getList(assignee.id, VIEWS.ASSIGNED)).find((item) => item.id === id);
  assert.equal(row.status, '已送达');
});

test('错误送达确认码可重试', async () => {
  const { id, code } = await freshDelivered();
  const wrong = code === '000000' ? '111111' : '000000';
  await complete(id, wrong);
  await complete(id, wrong);
  const result = await complete(id, code);
  assert.equal(result.response.status, 200);
});

test('未标记已送达时不能录入送达确认码', async () => {
  const id = await freshClaimed();
  const result = await complete(id, '000000');
  assert.equal(result.response.status, 409);
});

test('已完成的代取单不能再录入送达确认码', async () => {
  const { id, code } = await freshDelivered();
  await complete(id, code);
  const result = await complete(id, code);
  assert.equal(result.response.status, 409);
});

test('已完成的代取单不能再推进状态', async () => {
  const { id, code } = await freshDelivered();
  await complete(id, code);
  const response = await advance(id, '已送达');
  assert.equal(response.status, 409);
});

test('完成事件写入发单人站内消息', async () => {
  const { id, code } = await freshDelivered();
  await complete(id, code);
  const messages = (await getMessages(publisher.id))
    .filter((message) => message.errandId === id);
  assert.ok(messages.some((message) => message.body.includes('已完成')));
});

test('完成事件写入接单人站内消息', async () => {
  const { id, code } = await freshDelivered();
  await complete(id, code);
  const messages = (await getMessages(assignee.id))
    .filter((message) => message.errandId === id);
  assert.ok(messages.some((message) => message.body.includes('已完成')));
});

test('发单 tab 显示已完成', async () => {
  const { id, code } = await freshDelivered();
  await complete(id, code);
  const row = (await getList(publisher.id, VIEWS.MINE)).find((item) => item.id === id);
  assert.equal(row.status, '已完成');
});

test('完成不产生账务记录', async () => {
  const { id, code } = await freshDelivered();
  const result = await complete(id, code);
  assert.equal(typeof result.body.reward, 'number');
  for (const field of ['balance', 'ledger', 'payment', 'settlement']) {
    assert.equal(Object.hasOwn(result.body, field), false);
  }
});

test('非接单人不能确认完成', async () => {
  const { id, code } = await freshDelivered();
  const result = await complete(id, code, stranger.id);
  assert.equal(result.response.status, 403);
});

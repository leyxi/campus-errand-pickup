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
let u1;
let u2;
let u3;
let admin;
let demo;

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

async function publish(userId = u1.id) {
  const response = await fetch(`${base}/api/errands`, as(userId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(validPayload()),
  }));
  return { response, body: await response.json() };
}

async function post(path, userId, body = {}) {
  const response = await fetch(`${base}${path}`, as(userId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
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

async function runDemo() {
  const main = (await publish()).body;
  const hallBeforeClaim = await getList(u3.id, VIEWS.HALL);

  const claimU2 = await post(`/api/errands/${main.id}/claim`, u2.id);
  const claimU3 = await post(`/api/errands/${main.id}/claim`, u3.id);
  const assignedAfterClaim = await getList(u2.id, VIEWS.ASSIGNED);

  await post(`/api/errands/${main.id}/advance`, u2.id, { toState: '已取件' });
  await post(`/api/errands/${main.id}/advance`, u2.id, { toState: '已送达' });

  const mineOfPublisher = await getList(u1.id, VIEWS.MINE);
  const code = mineOfPublisher.find((row) => row.id === main.id).deliveryCode;
  const wrong = code === '000000' ? '111111' : '000000';
  await post(`/api/errands/${main.id}/complete`, u2.id, { code: wrong });
  const completed = await post(`/api/errands/${main.id}/complete`, u2.id, { code });
  const messagesOfPublisher = (await getMessages(u1.id))
    .filter((message) => message.errandId === main.id);

  const cancelledSource = (await publish()).body;
  const cancelled = await post(`/api/errands/${cancelledSource.id}/cancel`, u1.id);

  const disputeSource = (await publish()).body;
  await post(`/api/errands/${disputeSource.id}/claim`, u2.id);
  await post(`/api/errands/${disputeSource.id}/dispute`, u1.id);
  const note = '确认已送达但送达确认码遗失';
  const resolved = await post(`/api/disputes/${disputeSource.id}/resolve`, admin.id, {
    outcome: '已完成',
    note,
  });
  const mineAfterResolve = (await getList(u1.id, VIEWS.MINE))
    .find((row) => row.id === disputeSource.id);

  return {
    main,
    hallBeforeClaim,
    claimU2,
    claimU3,
    assignedAfterClaim,
    completed,
    messagesOfPublisher,
    cancelled,
    resolved,
    note,
    mineAfterResolve,
  };
}

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'campus-errand-demo-'));
  db = openDatabase(join(tempDir, 'test.db'));
  const users = ensureSeedUsers(db);
  [u1, u2, u3] = users.filter((user) => user.role === ROLES.CAMPUS_USER);
  admin = users.find((user) => user.role === ROLES.ADMIN);

  server = createAppServer({ db, publisherId: u1.id });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  demo = await runDemo();
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db) db.close();
  if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => {});
});

test('完整闭环最终状态为已完成', async () => {
  assert.equal(demo.completed.response.status, 200);
  assert.equal(demo.completed.body.status, '已完成');
});

test('抢单唯一性：只有 U2 抢单成功', async () => {
  assert.equal(demo.claimU2.response.status, 200);
  assert.equal(demo.claimU3.response.status, 409);
});

test('待接单大厅响应不含取件信息', async () => {
  const row = demo.hallBeforeClaim.find((item) => item.id === demo.main.id);
  assert.ok(row);
  for (const field of ['pickupCode', 'shelfNo', 'recipientName', 'deliveryCode']) {
    assert.equal(Object.hasOwn(row, field), false, `大厅不应含 ${field}`);
  }
});

test('送达确认码不出现在接单 tab', async () => {
  const row = demo.assignedAfterClaim.find((item) => item.id === demo.main.id);
  assert.equal(Object.hasOwn(row, 'deliveryCode'), false);
});

test('站内消息记录完整闭环的每次状态变化', async () => {
  assert.equal(demo.messagesOfPublisher.length, 5);
});

test('待接单取消生效', async () => {
  assert.equal(demo.cancelled.response.status, 200);
  assert.equal(demo.cancelled.body.status, '已取消');
});

test('管理员纠纷收场并留下备注', async () => {
  assert.equal(demo.resolved.response.status, 200);
  assert.equal(demo.resolved.body.status, '已完成');
  assert.equal(demo.resolved.body.adminNote, demo.note);
});

test('仲裁备注可在发单 tab 回看', async () => {
  assert.equal(demo.mineAfterResolve.adminNote, demo.note);
});

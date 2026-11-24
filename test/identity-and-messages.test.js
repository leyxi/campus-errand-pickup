import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  IDENTITY_HEADER,
  MESSAGE_FIELDS,
  ROLES,
  USER_FIELDS,
  VIEWS,
} from '../src/contract.js';
import { ensureSeedUsers, openDatabase } from '../src/db.js';
import { INITIAL_STATE } from '../src/domain/states.js';
import { createAppServer } from '../src/server.js';

let tempDir;
let db;
let server;
let base;
let u1;
let u2;
let u3;
let admin;

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'campus-errand-id-'));
  db = openDatabase(join(tempDir, 'test.db'));
  const users = ensureSeedUsers(db);
  const campusUsers = users.filter((user) => user.role === ROLES.CAMPUS_USER);
  [u1, u2, u3] = campusUsers;
  admin = users.find((user) => user.role === ROLES.ADMIN);

  server = createAppServer({ db, publisherId: u1.id });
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

async function postErrand(userId, payload = validPayload()) {
  const response = await fetch(`${base}/api/errands`, as(userId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }));
  return { response, body: await response.json() };
}

async function postUser(payload) {
  const response = await fetch(`${base}/api/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { response, body: await response.json() };
}

async function getUsers() {
  return fetch(`${base}/api/users`).then((response) => response.json());
}

async function getList(userId, view) {
  return fetch(`${base}/api/errands?view=${view}`, as(userId))
    .then((response) => response.json());
}

async function getMessages(userId) {
  return fetch(`${base}/api/messages`, as(userId))
    .then((response) => response.json());
}

test('预置身份列表：3 个校园用户 + 1 个管理员，且不含凭据字段', async () => {
  const response = await fetch(`${base}/api/users`);
  assert.equal(response.status, 200);
  const users = await response.json();
  assert.equal(users.length, 4);
  assert.equal(users.filter((user) => user.role === ROLES.CAMPUS_USER).length, 3);
  assert.equal(users.filter((user) => user.role === ROLES.ADMIN).length, 1);
  for (const user of users) {
    assert.deepEqual(Object.keys(user).sort(), [...USER_FIELDS].sort());
    for (const field of ['password', 'passwordHash', 'token', 'session']) {
      assert.equal(Object.hasOwn(user, field), false);
    }
  }
});

test('切换身份后代取单归属正确，发单 tab 只显示自己的', async () => {
  const a = (await postErrand(u1.id)).body;
  const b = (await postErrand(u2.id)).body;

  const mineU1 = await getList(u1.id, VIEWS.MINE);
  const mineU2 = await getList(u2.id, VIEWS.MINE);
  assert.ok(mineU1.some((row) => row.id === a.id));
  assert.equal(mineU1.some((row) => row.id === b.id), false);
  assert.ok(mineU2.some((row) => row.id === b.id));
  assert.equal(mineU2.some((row) => row.id === a.id), false);

  const hall = await getList(u1.id, VIEWS.HALL);
  assert.ok(hall.some((row) => row.id === a.id));
  assert.ok(hall.some((row) => row.id === b.id));
});

test('新建账号：格式校验有明确提示，非法输入不落库，合法输入出现在列表', async () => {
  const beforeCount = (await getUsers()).length;

  const badNo = await postUser({ studentNo: 'abc', campusEmail: 'x@campus.edu', displayName: 'X' });
  assert.equal(badNo.response.status, 400);
  assert.ok(badNo.body.errors.some((error) => error.includes('studentNo')));

  const badEmail = await postUser({ studentNo: '20269999', campusEmail: 'x@gmail.com', displayName: 'X' });
  assert.equal(badEmail.response.status, 400);
  assert.ok(badEmail.body.errors.some((error) => error.includes('campusEmail')));
  assert.equal((await getUsers()).length, beforeCount);

  const created = await postUser({ studentNo: '20268888', campusEmail: 'new@campus.edu', displayName: '校园用户 U4' });
  assert.equal(created.response.status, 201);
  assert.deepEqual(Object.keys(created.body).sort(), [...USER_FIELDS].sort());
  assert.equal(created.body.role, ROLES.CAMPUS_USER);

  const users = await getUsers();
  assert.equal(users.length, beforeCount + 1);
  assert.ok(users.some((user) => user.displayName === '校园用户 U4'));
});

test('重复学号或校园邮箱返回 400', async () => {
  const payload = { studentNo: '20267777', campusEmail: 'dup@campus.edu', displayName: '首个' };
  assert.equal((await postUser(payload)).response.status, 201);

  const sameNo = await postUser({ ...payload, campusEmail: 'dup2@campus.edu', displayName: '重复学号' });
  assert.equal(sameNo.response.status, 400);
  assert.ok(sameNo.body.errors.some((error) => error.includes('已存在')));

  const sameEmail = await postUser({ ...payload, studentNo: '20267778', displayName: '重复邮箱' });
  assert.equal(sameEmail.response.status, 400);
});

test('管理员身份存在但不参与正常代取流程，且无管理操作入口', async () => {
  const denied = await postErrand(admin.id);
  assert.equal(denied.response.status, 403);
  const response = await fetch(`${base}/api/admin`, as(admin.id));
  assert.equal(response.status, 404);
});

test('无效身份请求返回 400', async () => {
  const response = await fetch(`${base}/api/errands?view=${VIEWS.MINE}`, {
    headers: { [IDENTITY_HEADER]: '999999' },
  });
  assert.equal(response.status, 400);
});

test('发布代取单后，发单人收到含单号与状态的站内消息', async () => {
  const created = (await postErrand(u1.id)).body;
  const messages = await getMessages(u1.id);
  const found = messages.find((message) => message.errandId === created.id);
  assert.ok(found);
  assert.ok(found.body.includes(`#${created.id}`));
  assert.ok(found.body.includes(INITIAL_STATE));
  assert.deepEqual(Object.keys(found).sort(), [...MESSAGE_FIELDS].sort());
});

test('站内消息按时间倒序、按身份隔离，手动刷新后仍在', async () => {
  const first = (await postErrand(u1.id)).body;
  const second = (await postErrand(u1.id)).body;

  const messages = await getMessages(u1.id);
  const firstIndex = messages.findIndex((message) => message.errandId === first.id);
  const secondIndex = messages.findIndex((message) => message.errandId === second.id);
  assert.ok(firstIndex >= 0 && secondIndex >= 0);
  assert.ok(secondIndex < firstIndex, '后发布的代取单消息应排在前面');

  const otherMessages = await getMessages(u2.id);
  assert.equal(otherMessages.some((message) => message.errandId === first.id), false);

  const refreshed = await getMessages(u1.id);
  assert.ok(refreshed.some((message) => message.errandId === second.id));
});

test('消息与代取单当前状态一致，且不提供推送类端点', async () => {
  const created = (await postErrand(u3.id)).body;
  const hall = await getList(u1.id, VIEWS.HALL);
  assert.equal(hall.find((row) => row.id === created.id).status, INITIAL_STATE);

  const messages = await getMessages(u3.id);
  assert.ok(messages.find((message) => message.errandId === created.id).body.includes(INITIAL_STATE));

  const stream = await fetch(`${base}/api/messages/stream`, as(u3.id));
  assert.equal(stream.status, 404);
});

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDENTITY_HEADER, ROLES, VIEWS } from '../src/contract.js';
import { ensureSeedUsers, openDatabase } from '../src/db.js';
import { INITIAL_STATE } from '../src/domain/states.js';
import { createAppServer } from '../src/server.js';

const REQUIRED_USER_FIELDS = ['id', 'displayName', 'role'];
const REQUIRED_MESSAGE_FIELDS = ['id', 'errandId', 'body', 'createdAt'];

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

test('预置身份包含 3 个校园用户与 1 个管理员', async () => {
  const users = await getUsers();
  assert.equal(users.filter((user) => user.role === ROLES.CAMPUS_USER).length, 3);
  assert.equal(users.filter((user) => user.role === ROLES.ADMIN).length, 1);
});

test('身份响应包含编号、显示名与角色', async () => {
  for (const user of await getUsers()) {
    for (const field of REQUIRED_USER_FIELDS) {
      assert.equal(Object.hasOwn(user, field), true, `身份响应应含 ${field}`);
    }
  }
});

test('身份响应不含密码、哈希、令牌或会话字段', async () => {
  for (const user of await getUsers()) {
    for (const field of ['password', 'passwordHash', 'token', 'session']) {
      assert.equal(Object.hasOwn(user, field), false);
    }
  }
});

test('发单 tab 只显示当前身份发布的代取单', async () => {
  const a = (await postErrand(u1.id)).body;
  const b = (await postErrand(u2.id)).body;
  const mineU1 = await getList(u1.id, VIEWS.MINE);
  const mineU2 = await getList(u2.id, VIEWS.MINE);
  assert.ok(mineU1.some((row) => row.id === a.id));
  assert.equal(mineU1.some((row) => row.id === b.id), false);
  assert.ok(mineU2.some((row) => row.id === b.id));
  assert.equal(mineU2.some((row) => row.id === a.id), false);
});

test('待接单大厅对所有身份可见', async () => {
  const created = (await postErrand(u1.id)).body;
  const hallFromU2 = await getList(u2.id, VIEWS.HALL);
  assert.ok(hallFromU2.some((row) => row.id === created.id));
});

test('非法学号返回明确提示', async () => {
  const result = await postUser({ studentNo: 'abc', campusEmail: 'bad1@campus.edu' });
  assert.equal(result.response.status, 400);
  assert.ok(result.body.errors.some((error) => error.includes('studentNo')));
});

test('非法校园邮箱返回明确提示', async () => {
  const result = await postUser({ studentNo: '20269999', campusEmail: 'x@gmail.com' });
  assert.equal(result.response.status, 400);
  assert.ok(result.body.errors.some((error) => error.includes('campusEmail')));
});

test('格式校验失败不落库', async () => {
  const before = (await getUsers()).length;
  await postUser({ studentNo: 'nope', campusEmail: 'bad2@campus.edu' });
  assert.equal((await getUsers()).length, before);
});

test('只填学号与校园邮箱即可创建账号', async () => {
  const result = await postUser({ studentNo: '20268888', campusEmail: 'new@campus.edu' });
  assert.equal(result.response.status, 201);
  assert.ok((await getUsers()).some((user) => user.id === result.body.id));
});

test('新建账号默认成为校园用户', async () => {
  const result = await postUser({ studentNo: '20268889', campusEmail: 'new2@campus.edu' });
  assert.equal(result.body.role, ROLES.CAMPUS_USER);
  assert.ok(result.body.displayName.length > 0);
});

test('重复学号被拒绝', async () => {
  assert.equal((await postUser({ studentNo: '20267777', campusEmail: 'dup-a@campus.edu' })).response.status, 201);
  const duplicate = await postUser({ studentNo: '20267777', campusEmail: 'dup-b@campus.edu' });
  assert.equal(duplicate.response.status, 400);
  assert.ok(duplicate.body.errors.some((error) => error.includes('已存在')));
});

test('重复校园邮箱被拒绝', async () => {
  assert.equal((await postUser({ studentNo: '20267778', campusEmail: 'dup-mail@campus.edu' })).response.status, 201);
  const duplicate = await postUser({ studentNo: '20267779', campusEmail: 'dup-mail@campus.edu' });
  assert.equal(duplicate.response.status, 400);
});

test('管理员不能发布代取单', async () => {
  const result = await postErrand(admin.id);
  assert.equal(result.response.status, 403);
});

test('管理员身份不提供管理操作入口', async () => {
  const response = await fetch(`${base}/api/admin`, as(admin.id));
  assert.equal(response.status, 404);
});

test('无效身份请求返回 400', async () => {
  const response = await fetch(`${base}/api/errands?view=${VIEWS.MINE}`, {
    headers: { [IDENTITY_HEADER]: '999999' },
  });
  assert.equal(response.status, 400);
});

test('发布代取单后，发单人收到含代取单标识与新状态的站内消息', async () => {
  const created = (await postErrand(u1.id)).body;
  const found = (await getMessages(u1.id)).find((message) => message.errandId === created.id);
  assert.ok(found);
  assert.ok(found.body.includes(`#${created.id}`));
  assert.ok(found.body.includes(INITIAL_STATE));
});

test('站内消息包含编号、代取单、内容与时间', async () => {
  const created = (await postErrand(u1.id)).body;
  const found = (await getMessages(u1.id)).find((message) => message.errandId === created.id);
  for (const field of REQUIRED_MESSAGE_FIELDS) {
    assert.equal(Object.hasOwn(found, field), true, `站内消息应含 ${field}`);
  }
});

test('站内消息按时间倒序', async () => {
  const first = (await postErrand(u1.id)).body;
  const second = (await postErrand(u1.id)).body;
  const messages = await getMessages(u1.id);
  const firstIndex = messages.findIndex((message) => message.errandId === first.id);
  const secondIndex = messages.findIndex((message) => message.errandId === second.id);
  assert.ok(firstIndex >= 0 && secondIndex >= 0);
  assert.ok(secondIndex < firstIndex);
});

test('站内消息按身份隔离', async () => {
  const created = (await postErrand(u1.id)).body;
  const others = await getMessages(u2.id);
  assert.equal(others.some((message) => message.errandId === created.id), false);
});

test('手动刷新后站内消息仍在', async () => {
  const created = (await postErrand(u3.id)).body;
  assert.ok((await getMessages(u3.id)).some((message) => message.errandId === created.id));
  assert.ok((await getMessages(u3.id)).some((message) => message.errandId === created.id));
});

test('消息内容与代取单当前状态一致', async () => {
  const created = (await postErrand(u3.id)).body;
  const hall = await getList(u1.id, VIEWS.HALL);
  const status = hall.find((row) => row.id === created.id).status;
  const found = (await getMessages(u3.id)).find((message) => message.errandId === created.id);
  assert.ok(found.body.includes(status));
});

test('不提供推送类端点', async () => {
  const response = await fetch(`${base}/api/messages/stream`, as(u3.id));
  assert.equal(response.status, 404);
});

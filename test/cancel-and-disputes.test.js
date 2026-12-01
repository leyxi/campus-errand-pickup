import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROLES, VIEWS } from '../src/contract.js';
import { as, bindTokens, validPayload } from '../scripts/support.mjs';
import { ensureSeedUsers, openDatabase } from '../src/db.js';
import { createAppServer } from '../src/server.js';

let tempDir;
let db;
let server;
let base;
let publisher;
let assignee;
let stranger;
let admin;

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'campus-errand-dispute-'));
  db = openDatabase(join(tempDir, 'test.db'));
  const users = ensureSeedUsers(db);
  bindTokens(db, users);
  [publisher, assignee, stranger] = users.filter((user) => user.role === ROLES.CAMPUS_USER);
  admin = users.find((user) => user.role === ROLES.ADMIN);

  server = createAppServer({ db, defaultUserId: publisher.id });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db) db.close();
  if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => {});
});

async function publish(userId = publisher.id) {
  const response = await fetch(`${base}/api/errands`, as(userId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(validPayload()),
  }));
  return { response, body: await response.json() };
}

async function claim(errandId, userId = assignee.id) {
  return fetch(`${base}/api/errands/${errandId}/claim`, as(userId, { method: 'POST' }));
}

async function cancel(errandId, userId = publisher.id) {
  const response = await fetch(
    `${base}/api/errands/${errandId}/cancel`,
    as(userId, { method: 'POST' }),
  );
  return { response, body: await response.json() };
}

async function raiseDispute(errandId, userId = publisher.id) {
  return fetch(`${base}/api/errands/${errandId}/dispute`, as(userId, { method: 'POST' }));
}

async function getList(userId, view) {
  return fetch(`${base}/api/errands?view=${view}`, as(userId))
    .then((response) => response.json());
}

async function getDisputes(userId = admin.id) {
  return fetch(`${base}/api/disputes`, as(userId));
}

async function resolve(errandId, outcome, note, userId = admin.id) {
  const response = await fetch(
    `${base}/api/disputes/${errandId}/resolve`,
    as(userId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome, note }),
    }),
  );
  return { response, body: await response.json() };
}

async function disable(userId, targetId) {
  return fetch(`${base}/api/users/${targetId}/disable`, as(userId, { method: 'POST' }));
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

async function freshDisputed() {
  const id = await freshClaimed();
  await raiseDispute(id);
  return id;
}

async function createCampusUser(studentNo) {
  const response = await fetch(`${base}/api/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ studentNo, campusEmail: `${studentNo}@campus.edu`, password: 'campus123' }),
  });
  const id = (await response.json()).id;
  bindTokens(db, [{ id }]);
  return id;
}

test('发单人可取消待接单的代取单', async () => {
  const created = (await publish()).body;
  const result = await cancel(created.id);
  assert.equal(result.response.status, 200);
  assert.equal(result.body.status, '已取消');
});

test('取消后的代取单不能再取消', async () => {
  const created = (await publish()).body;
  await cancel(created.id);
  const result = await cancel(created.id);
  assert.equal(result.response.status, 409);
});

test('取消后待接单大厅不再显示该代取单', async () => {
  const created = (await publish()).body;
  await cancel(created.id);
  const hall = await getList(publisher.id, VIEWS.HALL);
  assert.equal(hall.some((row) => row.id === created.id), false);
});

test('接单之后发单人不能取消', async () => {
  const id = await freshClaimed();
  const result = await cancel(id);
  assert.equal(result.response.status, 409);
  assert.ok(result.body.errors.some((error) => error.includes('管理员仲裁')));
});

test('非发单人不能取消', async () => {
  const created = (await publish()).body;
  const result = await cancel(created.id, stranger.id);
  assert.equal(result.response.status, 403);
});

test('当事人可提请纠纷', async () => {
  const id = await freshClaimed();
  const response = await raiseDispute(id);
  assert.equal(response.status, 200);
});

test('非当事人不能提请纠纷', async () => {
  const id = await freshClaimed();
  const response = await raiseDispute(id, stranger.id);
  assert.equal(response.status, 403);
});

test('待接单的代取单不能提请纠纷', async () => {
  const created = (await publish()).body;
  const response = await raiseDispute(created.id);
  assert.equal(response.status, 409);
});

test('纠纷视图列出已提请纠纷的代取单', async () => {
  const id = await freshDisputed();
  const rows = await (await getDisputes()).json();
  assert.ok(rows.some((row) => row.id === id));
});

test('纠纷视图不列未提请纠纷的代取单', async () => {
  const id = await freshClaimed();
  const rows = await (await getDisputes()).json();
  assert.equal(rows.some((row) => row.id === id), false);
});

test('纠纷视图不列待接单的代取单', async () => {
  const created = (await publish()).body;
  const rows = await (await getDisputes()).json();
  assert.equal(rows.some((row) => row.id === created.id), false);
});

test('非管理员不能查看纠纷视图', async () => {
  const response = await getDisputes(publisher.id);
  assert.equal(response.status, 403);
});

test('管理员可把纠纷置为已取消', async () => {
  const id = await freshDisputed();
  const result = await resolve(id, '已取消', '取件信息填错');
  assert.equal(result.response.status, 200);
  assert.equal(result.body.status, '已取消');
});

test('管理员可把纠纷强制完成', async () => {
  const id = await freshDisputed();
  const result = await resolve(id, '已完成', '确认已送达但送达确认码遗失');
  assert.equal(result.response.status, 200);
  assert.equal(result.body.status, '已完成');
});

test('仲裁必须记录备注', async () => {
  const id = await freshDisputed();
  const result = await resolve(id, '已取消', '');
  assert.equal(result.response.status, 400);
  assert.ok(result.body.errors.some((error) => error.includes('note')));
});

test('仲裁备注出现在响应中', async () => {
  const id = await freshDisputed();
  const result = await resolve(id, '已取消', '接单人失联');
  assert.equal(result.body.adminNote, '接单人失联');
});

test('仲裁备注可在发单 tab 回看', async () => {
  const id = await freshDisputed();
  await resolve(id, '已取消', '取件信息填错');
  const row = (await getList(publisher.id, VIEWS.MINE)).find((item) => item.id === id);
  assert.equal(row.adminNote, '取件信息填错');
});

test('仲裁备注可在接单 tab 回看', async () => {
  const id = await freshDisputed();
  await resolve(id, '已完成', '确认已送达');
  const row = (await getList(assignee.id, VIEWS.ASSIGNED)).find((item) => item.id === id);
  assert.equal(row.adminNote, '确认已送达');
});

test('仲裁后代取单从纠纷视图消失', async () => {
  const id = await freshDisputed();
  await resolve(id, '已取消', '取件信息填错');
  const rows = await (await getDisputes()).json();
  assert.equal(rows.some((row) => row.id === id), false);
});

test('未提请纠纷的代取单不能仲裁', async () => {
  const id = await freshClaimed();
  const result = await resolve(id, '已取消', '备注');
  assert.equal(result.response.status, 409);
  assert.ok(result.body.errors.some((error) => error.includes('提请纠纷')));
});

test('非管理员不能仲裁', async () => {
  const id = await freshDisputed();
  const result = await resolve(id, '已取消', '备注', publisher.id);
  assert.equal(result.response.status, 403);
});

test('管理员可禁用校园用户账号', async () => {
  const target = await createCampusUser('20261001');
  const response = await disable(admin.id, target);
  assert.equal(response.status, 200);
});

test('禁用账号后身份响应带 disabled 标记', async () => {
  const target = await createCampusUser('20261004');
  await disable(admin.id, target);
  const users = await fetch(`${base}/api/users`, as(admin.id)).then((response) => response.json());
  assert.equal(users.find((user) => user.id === target).disabled, 1);
});

test('被禁用的校园用户令牌失效，不能发布代取单', async () => {
  const target = await createCampusUser('20261002');
  await disable(admin.id, target);
  const result = await publish(target);
  assert.equal(result.response.status, 401);
});

test('被禁用的校园用户令牌失效，不能抢单', async () => {
  const target = await createCampusUser('20261003');
  await disable(admin.id, target);
  const created = (await publish()).body;
  const response = await claim(created.id, target);
  assert.equal(response.status, 401);
});

test('取消写入站内消息', async () => {
  const created = (await publish()).body;
  await cancel(created.id);
  const messages = (await getMessages(publisher.id))
    .filter((message) => message.errandId === created.id);
  assert.ok(messages.some((message) => message.body.includes('已取消')));
});

test('仲裁写入站内消息', async () => {
  const id = await freshDisputed();
  await resolve(id, '已完成', '确认已送达');
  const messages = (await getMessages(publisher.id))
    .filter((message) => message.errandId === id);
  assert.ok(messages.some((message) => message.body.includes('已完成')));
});

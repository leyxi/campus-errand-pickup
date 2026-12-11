import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signIn, startTestServer } from '../scripts/support.mjs';
import { hashPassword, login } from '../src/auth.js';
import { ensureSeedUsers, openDatabase } from '../src/db.js';

let server;

before(async () => {
  server = await startTestServer('campus-errand-auth-');
});

after(async () => {
  if (server) await server.close();
});

const post = (path, body, token) => fetch(`${server.base}${path}`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify(body),
});

test('预置校园用户用口令登录，响应含令牌且不含敏感字段', async () => {
  const { response, body } = await signIn(server.base, 'aaa');
  assert.equal(response.status, 200);
  assert.equal(typeof body.token, 'string');
  assert.ok(body.token.length >= 32);
  assert.equal(body.user.displayName, '校园用户 U1');
  for (const field of ['password', 'passwordHash', 'token', 'session']) {
    assert.equal(Object.hasOwn(body.user, field), false);
  }

  // 旧库里同学号、旧账号名与旧口令的预置用户，应自动同步到当前口径。
  const dir = await mkdtemp(join(tmpdir(), 'campus-errand-legacy-'));
  const legacyFile = join(dir, 'legacy.db');
  const legacyDb = openDatabase(legacyFile);
  try {
    legacyDb.prepare(`
      INSERT INTO campus_user
        (student_no, campus_email, display_name, password_hash, role, disabled, created_at)
      VALUES ('20260001', 'u1@campus.edu', '校园用户 U1', ?, '校园用户', 0, ?)
    `).run(hashPassword('campus123'), new Date().toISOString());

    const users = ensureSeedUsers(legacyDb);
    const migrated = users.find((user) => user.displayName === '校园用户 U1');
    assert.ok(migrated);
    assert.equal(login(legacyDb, 'u1@campus.edu', 'campus123'), null);
    assert.equal(login(legacyDb, 'aaa', '123').user.id, migrated.id);
  } finally {
    legacyDb.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('错误口令不能登录', async () => {
  const { response, body } = await signIn(server.base, 'aaa', 'wrong-password');
  assert.equal(response.status, 401);
  assert.ok(body.errors.some((error) => error.includes('邮箱或密码')));
});

test('不存在的校园邮箱不能登录', async () => {
  const { response } = await signIn(server.base, 'nobody');
  assert.equal(response.status, 401);
});

test('未登录访问受保护端点返回 401', async () => {
  const response = await fetch(`${server.base}/api/messages`);
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.ok(body.errors.some((error) => error.includes('请先登录')));
});

test('退出后原令牌立即失效', async () => {
  const { body } = await signIn(server.base, 'bbb');
  const before = await fetch(`${server.base}/api/messages`, {
    headers: { Authorization: `Bearer ${body.token}` },
  });
  assert.equal(before.status, 200);

  const out = await post('/api/auth/logout', {}, body.token);
  assert.equal(out.status, 200);

  const afterResponse = await fetch(`${server.base}/api/messages`, {
    headers: { Authorization: `Bearer ${body.token}` },
  });
  assert.equal(afterResponse.status, 401);
});

test('新建账号后可立即用口令登录', async () => {
  const created = await post('/api/users', {
    studentNo: '20269991',
    campusEmail: 'fresh@campus.edu',
    password: 'fresh-pass',
  });
  assert.equal(created.status, 201);
  const { response, body } = await signIn(server.base, 'fresh@campus.edu', 'fresh-pass');
  assert.equal(response.status, 200);
  assert.equal(body.user.id, (await created.json()).id);
});

test('口令不足六位被拒绝且不落库', async () => {
  const created = await post('/api/users', {
    studentNo: '20269992',
    campusEmail: 'short@campus.edu',
    password: '12345',
  });
  assert.equal(created.status, 400);
  assert.ok((await created.json()).errors.some((error) => error.includes('password')));
  const login = await signIn(server.base, 'short@campus.edu', '12345');
  assert.equal(login.response.status, 401);
});

test('被禁用校园用户的既有令牌失效', async () => {
  const credential = server.credentials.find((item) => item.campusEmail === 'ccc');
  const adminToken = server.tokens.get(server.admin.id);
  const disabled = await post(`/api/users/${credential.userId}/disable`, {}, adminToken);
  assert.equal(disabled.status, 200);

  const afterDisable = await fetch(`${server.base}/api/messages`, {
    headers: { Authorization: `Bearer ${server.tokens.get(credential.userId)}` },
  });
  assert.equal(afterDisable.status, 401);
});

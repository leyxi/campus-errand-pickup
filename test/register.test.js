import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLES } from '../src/contract.js';
import { signIn, startTestServer } from '../scripts/support.mjs';

let server;

before(async () => {
  server = await startTestServer('campus-errand-register-');
});

after(async () => {
  if (server) await server.close();
});

function register(body) {
  return fetch(`${server.base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('公开注册创建普通校园用户，注册后可直接登录', async () => {
  const response = await register({
    account: 'newbie', password: 'pass123', confirmPassword: 'pass123',
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.user.role, ROLES.CAMPUS_USER);
  assert.equal(body.user.displayName, 'newbie');
  assert.equal(Object.hasOwn(body.user, 'passwordHash'), false);

  const { response: login, body: session } = await signIn(server.base, 'newbie', 'pass123');
  assert.equal(login.status, 200);
  assert.equal(session.user.id, body.user.id);
});

test('注册不能产生管理员，保留账号被拒绝', async () => {
  const created = await register({
    account: 'admin2', password: 'pass123', confirmPassword: 'pass123',
  });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).user.role, ROLES.CAMPUS_USER);

  const reserved = await register({
    account: 'admin', password: 'pass123', confirmPassword: 'pass123',
  });
  assert.equal(reserved.status, 400);
  assert.ok((await reserved.json()).errors.some((error) => error.includes('保留')));

  const adminLogin = await signIn(server.base, 'admin', 'admin');
  assert.equal(adminLogin.response.status, 200);
  assert.equal(adminLogin.body.user.role, ROLES.ADMIN);
});

test('两次密码不一致或密码过短被拒绝且不落库', async () => {
  const mismatch = await register({
    account: 'mismatch', password: 'pass123', confirmPassword: 'other',
  });
  assert.equal(mismatch.status, 400);
  assert.ok((await mismatch.json()).errors.some((error) => error.includes('不一致')));

  const short = await register({ account: 'shorty', password: 'ab', confirmPassword: 'ab' });
  assert.equal(short.status, 400);
  assert.ok((await short.json()).errors.some((error) => error.includes('password')));

  const login = await signIn(server.base, 'mismatch', 'pass123');
  assert.equal(login.response.status, 401);
});

test('重复账号被拒绝，不会重复创建', async () => {
  const first = await register({ account: 'dupe', password: 'pass123', confirmPassword: 'pass123' });
  assert.equal(first.status, 201);
  const second = await register({ account: 'dupe', password: 'pass123', confirmPassword: 'pass123' });
  assert.equal(second.status, 409);
  assert.ok((await second.json()).errors.some((error) => error.includes('已存在')));

  const { body: admin } = await signIn(server.base, 'admin', 'admin');
  const response = await fetch(`${server.base}/api/users`, {
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  const users = await response.json();
  assert.equal(users.filter((user) => user.displayName === 'dupe').length, 1);
});

test('注册字段白名单拒绝客户端指定角色', async () => {
  const response = await register({
    account: 'rolehack',
    password: 'pass123',
    confirmPassword: 'pass123',
    role: ROLES.ADMIN,
  });
  assert.equal(response.status, 400);
  assert.ok((await response.json()).errors.some((error) => error.includes('未知字段 role')));
});

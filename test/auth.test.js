import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { signIn, startTestServer } from '../scripts/support.mjs';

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
  const { response, body } = await signIn(server.base, 'u1@campus.edu');
  assert.equal(response.status, 200);
  assert.equal(typeof body.token, 'string');
  assert.ok(body.token.length >= 32);
  assert.equal(body.user.displayName, '校园用户 U1');
  for (const field of ['password', 'passwordHash', 'token', 'session']) {
    assert.equal(Object.hasOwn(body.user, field), false);
  }
});

test('错误口令不能登录', async () => {
  const { response, body } = await signIn(server.base, 'u1@campus.edu', 'wrong-password');
  assert.equal(response.status, 401);
  assert.ok(body.errors.some((error) => error.includes('邮箱或密码')));
});

test('不存在的校园邮箱不能登录', async () => {
  const { response } = await signIn(server.base, 'nobody@campus.edu');
  assert.equal(response.status, 401);
});

test('未登录访问受保护端点返回 401', async () => {
  const response = await fetch(`${server.base}/api/messages`);
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.ok(body.errors.some((error) => error.includes('请先登录')));
});

test('退出后原令牌立即失效', async () => {
  const { body } = await signIn(server.base, 'u2@campus.edu');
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
  const credential = server.credentials.find((item) => item.campusEmail === 'u3@campus.edu');
  const adminToken = server.tokens.get(server.admin.id);
  const disabled = await post(`/api/users/${credential.userId}/disable`, {}, adminToken);
  assert.equal(disabled.status, 200);

  const afterDisable = await fetch(`${server.base}/api/messages`, {
    headers: { Authorization: `Bearer ${server.tokens.get(credential.userId)}` },
  });
  assert.equal(afterDisable.status, 401);
});

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { as, startTestServer, validPayload } from '../scripts/support.mjs';

let server;
let u1;
let u2;
let u3;
let admin;

before(async () => {
  server = await startTestServer('campus-errand-reviews-');
  [u1, u2, u3] = server.campusUsers;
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

async function completedErrand() {
  const created = await call('/api/errands', u1.id, validPayload());
  const id = created.body.id;
  await call(`/api/errands/${id}/claim`, u2.id, {});
  await call(`/api/errands/${id}/advance`, u2.id, { toState: '已取件' });
  await call(`/api/errands/${id}/advance`, u2.id, { toState: '已送达' });
  const mine = await call('/api/errands?view=mine', u1.id);
  const code = mine.body.find((row) => row.id === id).deliveryCode;
  await call(`/api/errands/${id}/complete`, u2.id, { code });
  return id;
}

test('未完成的代取单不能评价', async () => {
  const created = await call('/api/errands', u1.id, validPayload());
  const result = await call(`/api/errands/${created.body.id}/reviews`, u1.id, {
    stars: 5, comment: '太快了',
  });
  assert.equal(result.response.status, 409);
  assert.ok(result.body.errors.some((error) => error.includes('已完成')));
});

test('非当事人与管理员不能评价', async () => {
  const id = await completedErrand();
  const stranger = await call(`/api/errands/${id}/reviews`, u3.id, {
    stars: 5, comment: '旁观',
  });
  assert.equal(stranger.response.status, 403);
  const manager = await call(`/api/errands/${id}/reviews`, admin.id, {
    stars: 5, comment: '旁观',
  });
  assert.equal(manager.response.status, 403);
});

test('发单人与接单人各能评价对方一次', async () => {
  const id = await completedErrand();
  const publisher = await call(`/api/errands/${id}/reviews`, u1.id, {
    stars: 5, comment: '沟通顺畅',
  });
  assert.equal(publisher.response.status, 201);
  assert.equal(publisher.body.reviewerId, u1.id);
  assert.equal(publisher.body.revieweeId, u2.id);
  assert.equal(publisher.body.stars, 5);
  assert.equal(Object.hasOwn(publisher.body, 'passwordHash'), false);

  const assignee = await call(`/api/errands/${id}/reviews`, u2.id, {
    stars: 4, comment: '校内交付顺利',
  });
  assert.equal(assignee.response.status, 201);
  assert.equal(assignee.body.revieweeId, u1.id);

  const again = await call(`/api/errands/${id}/reviews`, u1.id, {
    stars: 1, comment: '再评一次',
  });
  assert.equal(again.response.status, 409);
  assert.ok(again.body.errors.some((error) => error.includes('已经评价')));
});

test('星级越界与空内容返回 400', async () => {
  const id = await completedErrand();
  for (const payload of [
    { stars: 0, comment: '低' },
    { stars: 6, comment: '高' },
    { stars: 2.5, comment: '小数' },
    { stars: 3, comment: '' },
  ]) {
    const result = await call(`/api/errands/${id}/reviews`, u1.id, payload);
    assert.equal(result.response.status, 400);
  }
});

test('评价列表区分我发出与我收到', async () => {
  const id = await completedErrand();
  await call(`/api/errands/${id}/reviews`, u1.id, { stars: 5, comment: '谢谢' });
  await call(`/api/errands/${id}/reviews`, u2.id, { stars: 4, comment: '顺利' });

  const mine = (await call('/api/reviews', u1.id)).body;
  const other = (await call('/api/reviews', u2.id)).body;
  const outsider = (await call('/api/reviews', u3.id)).body;
  assert.ok(mine.records.some((row) => row.direction === '我发出' && row.errandId === id));
  assert.ok(mine.records.some((row) => row.direction === '我收到' && row.errandId === id));
  assert.equal(mine.pending.some((row) => row.id === id), false);
  assert.equal(other.records.some((row) => row.direction === '我收到'), true);
  assert.equal(outsider.records.length, 0);
});

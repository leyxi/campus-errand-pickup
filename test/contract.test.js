import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SUMMARY_FIELDS, VIEWS } from '../src/contract.js';
import { ensureDefaultUser, openDatabase } from '../src/db.js';
import { INITIAL_STATE, STATES } from '../src/domain/states.js';
import { createAppServer } from '../src/server.js';

let tempDir;
let dbFile;
let db;
let server;
let publisherId;
let base;

const SENSITIVE_FIELDS = [
  'pickupCode',
  'shelfNo',
  'recipientName',
  'deliveryCode',
  'category',
];

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'campus-errand-'));
  dbFile = join(tempDir, 'test.db');
  db = openDatabase(dbFile);
  publisherId = ensureDefaultUser(db);
  server = createAppServer({ db, publisherId });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db) db.close();
  if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => {});
});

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

async function post(payload) {
  const response = await fetch(`${base}/api/errands`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { response, body: await response.json() };
}

async function getList(view) {
  const response = await fetch(`${base}/api/errands?view=${view}`);
  assert.equal(response.status, 200);
  return response.json();
}

test('发布一条代取单返回 201，且只回摘要字段', async () => {
  const { response, body } = await post(validPayload());
  assert.equal(response.status, 201);
  assert.deepEqual(Object.keys(body).sort(), [...SUMMARY_FIELDS].sort());
  assert.equal(body.status, INITIAL_STATE);
  assert.equal(typeof body.id, 'number');
  assert.equal(body.reward, 3);
});

test('待接单大厅显示待接单', async () => {
  const created = (await post(validPayload())).body;
  const hall = await getList(VIEWS.HALL);
  assert.equal(hall.find((row) => row.id === created.id)?.status, INITIAL_STATE);
});

test('发单 tab 显示待接单', async () => {
  const created = (await post(validPayload())).body;
  const mine = await getList(VIEWS.MINE);
  assert.equal(mine.find((row) => row.id === created.id)?.status, INITIAL_STATE);
});

test('待接单大厅响应不含取件信息与送达确认码', async () => {
  const created = (await post(validPayload())).body;
  const hall = await getList(VIEWS.HALL);
  for (const row of hall) {
    for (const field of SENSITIVE_FIELDS) {
      assert.equal(Object.hasOwn(row, field), false, `大厅响应不应含 ${field}`);
    }
  }
  assert.ok(hall.some((row) => row.id === created.id));
});

test('刷新后仍在：重新打开同一数据库文件仍查得到', async () => {
  const created = (await post(validPayload())).body;
  const secondDb = openDatabase(dbFile);
  const secondServer = createAppServer({ db: secondDb, publisherId });
  await new Promise((resolve) => secondServer.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${secondServer.address().port}/api/errands?view=${VIEWS.HALL}`,
    );
    const rows = await response.json();
    assert.ok(rows.some((row) => row.id === created.id));
  } finally {
    await new Promise((resolve) => secondServer.close(resolve));
    secondDb.close();
  }
});

test('缺字段返回 400 且不落库', async () => {
  const beforeCount = (await getList(VIEWS.HALL)).length;
  const payload = validPayload();
  delete payload.shelfNo;
  const { response, body } = await post(payload);
  assert.equal(response.status, 400);
  assert.ok(body.errors.some((error) => error.includes('shelfNo')));
  assert.equal((await getList(VIEWS.HALL)).length, beforeCount);
});

test('契约守卫：注入状态被拒、无任何流转入口，状态恒为待接单', async () => {
  const injected = await post({ ...validPayload(), status: '已完成' });
  assert.equal(injected.response.status, 400);
  assert.ok(injected.body.errors.some((error) => error.includes('status')));

  const created = (await post(validPayload())).body;
  for (const method of ['PATCH', 'PUT', 'DELETE']) {
    const response = await fetch(`${base}/api/errands/${created.id}`, { method });
    assert.equal(response.status, 404, `${method} 不应提供状态流转入口`);
  }
  const hall = await getList(VIEWS.HALL);
  assert.equal(hall.find((row) => row.id === created.id)?.status, INITIAL_STATE);
  assert.equal(STATES.length, 6);
});

test('报酬必须是非负有限数字', async () => {
  const negative = await post({ ...validPayload(), reward: -1 });
  assert.equal(negative.response.status, 400);
  const notANumber = await post({ ...validPayload(), reward: '3' });
  assert.equal(notANumber.response.status, 400);
});

test('非法 JSON 请求体返回 400', async () => {
  const response = await fetch(`${base}/api/errands`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{not-json',
  });
  assert.equal(response.status, 400);
  assert.ok((await response.json()).errors.length > 0);
});

test('首页可访问，含发布表单与待接单大厅', async () => {
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  const html = await response.text();
  assert.match(html, /发布代取单/);
  assert.match(html, /待接单大厅/);
});

test('契约模块作为静态资源可供前端复用', async () => {
  const response = await fetch(`${base}/contract.js`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /javascript/);
  assert.ok((await response.text()).trim().length > 0);
});

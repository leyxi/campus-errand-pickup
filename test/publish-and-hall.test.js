import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDENTITY_HEADER, ROLES, VIEWS } from '../src/contract.js';
import { ensureSeedUsers, openDatabase } from '../src/db.js';
import { INITIAL_STATE } from '../src/domain/states.js';
import { createAppServer } from '../src/server.js';

const EXPECTED_HALL_FIELDS = [
  'id', 'status', 'pickupPoint', 'deliveryPoint', 'reward', 'createdAt',
];
const EXPECTED_MINE_FIELDS = [
  ...EXPECTED_HALL_FIELDS, 'pickupCode', 'shelfNo', 'recipientName',
];
const HALL_FORBIDDEN_FIELDS = [
  'pickupCode', 'shelfNo', 'recipientName', 'deliveryCode', 'category', 'assigneeId',
];

let tempDir;
let db;
let server;
let base;
let u1;
let u2;

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'campus-errand-hall-'));
  db = openDatabase(join(tempDir, 'test.db'));
  const users = ensureSeedUsers(db);
  [u1, u2] = users.filter((user) => user.role === ROLES.CAMPUS_USER);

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

async function post(payload, userId = u1.id) {
  const response = await fetch(`${base}/api/errands`, as(userId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }));
  return { response, body: await response.json() };
}

async function getHall(userId = u1.id, extra = '') {
  return fetch(`${base}/api/errands?view=${VIEWS.HALL}${extra}`, as(userId))
    .then((response) => response.json());
}

async function getMine(userId = u1.id) {
  return fetch(`${base}/api/errands?view=${VIEWS.MINE}`, as(userId))
    .then((response) => response.json());
}

test('发布表单缺项返回明确提示', async () => {
  const payload = validPayload();
  delete payload.recipientName;
  const { response, body } = await post(payload);
  assert.equal(response.status, 400);
  assert.ok(body.errors.some((error) => error.includes('recipientName')));
});

test('提交成功后生成一条待接单代取单', async () => {
  const { response, body } = await post(validPayload());
  assert.equal(response.status, 201);
  assert.equal(body.status, INITIAL_STATE);
  assert.equal(typeof body.id, 'number');
});

test('报酬只是展示数字，不产生账务字段', async () => {
  const { body } = await post(validPayload());
  assert.equal(typeof body.reward, 'number');
  assert.equal(body.reward, 3);
  for (const field of ['balance', 'ledger', 'payment', 'settlement', 'accountBalance']) {
    assert.equal(Object.hasOwn(body, field), false);
  }
});

test('系统不提供结算端点', async () => {
  for (const path of ['/api/payments', '/api/wallet', '/api/settlements']) {
    const response = await fetch(`${base}${path}`, as(u1.id));
    assert.equal(response.status, 404, `${path} 不应存在`);
  }
});

test('待接单大厅按发布时间倒序列出全部待接单', async () => {
  const beforeCount = (await getHall()).length;
  const first = (await post(validPayload())).body;
  const second = (await post(validPayload())).body;
  const third = (await post(validPayload())).body;
  const hall = await getHall();
  assert.equal(hall.length, beforeCount + 3);
  assert.deepEqual(hall.slice(0, 3).map((row) => row.id), [third.id, second.id, first.id]);
});

test('大厅忽略筛选与分页参数，始终返回全量', async () => {
  const plain = await getHall();
  const filtered = await getHall(u1.id, '&q=快递&page=99&category=快递&limit=1');
  assert.deepEqual(filtered.map((row) => row.id), plain.map((row) => row.id));
});

test('系统不提供搜索或推荐端点', async () => {
  for (const path of ['/api/errands/search', '/api/errands/recommend']) {
    const response = await fetch(`${base}${path}`, as(u1.id));
    assert.equal(response.status, 404, `${path} 不应存在`);
  }
});

test('大厅响应只含摘要字段', async () => {
  const created = (await post(validPayload())).body;
  const row = (await getHall()).find((item) => item.id === created.id);
  assert.deepEqual(Object.keys(row).sort(), [...EXPECTED_HALL_FIELDS].sort());
});

test('大厅响应不含取件信息与送达确认码', async () => {
  const created = (await post(validPayload())).body;
  const row = (await getHall(u2.id)).find((item) => item.id === created.id);
  assert.ok(row);
  for (const field of HALL_FORBIDDEN_FIELDS) {
    assert.equal(Object.hasOwn(row, field), false, `大厅不应含 ${field}`);
  }
});

test('发单 tab 字段形状固定', async () => {
  const created = (await post(validPayload())).body;
  const row = (await getMine()).find((item) => item.id === created.id);
  assert.deepEqual(Object.keys(row).sort(), [...EXPECTED_MINE_FIELDS].sort());
});

test('发单 tab 对本人返回完整取件信息', async () => {
  const payload = validPayload();
  const created = (await post(payload)).body;
  const row = (await getMine()).find((item) => item.id === created.id);
  assert.equal(row.pickupCode, payload.pickupCode);
  assert.equal(row.shelfNo, payload.shelfNo);
  assert.equal(row.recipientName, payload.recipientName);
});

test('发单 tab 不返回送达确认码与物品类别', async () => {
  const created = (await post(validPayload())).body;
  const row = (await getMine()).find((item) => item.id === created.id);
  for (const field of ['deliveryCode', 'category']) {
    assert.equal(Object.hasOwn(row, field), false, `发单 tab 不应含 ${field}`);
  }
});

test('未抢单的校园用户在发单 tab 读不到别人的取件信息', async () => {
  const created = (await post(validPayload(), u1.id)).body;
  const other = await getMine(u2.id);
  assert.equal(other.some((row) => row.id === created.id), false);
});

test('发布页说明一单一件与排除物品', async () => {
  const response = await fetch(`${base}/`);
  const html = await response.text();
  for (const phrase of ['一单一件', '校内快递', '贵重', '生鲜', '易碎', '违禁']) {
    assert.ok(html.includes(phrase), `发布页应说明 ${phrase}`);
  }
});

test('客户端不能指定物品类别', async () => {
  const { response, body } = await post({ ...validPayload(), category: '外卖' });
  assert.equal(response.status, 400);
  assert.ok(body.errors.some((error) => error.includes('category')));
});

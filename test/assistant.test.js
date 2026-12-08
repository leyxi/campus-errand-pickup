import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROLES } from '../src/contract.js';
import { openDatabase, ensureSeedUsers } from '../src/db.js';
import { handleMcpMessage } from '../src/mcp/server.js';
import { TOOLS } from '../src/mcp/tools.js';
import { createLlm } from '../src/agent/llm.js';
import { runAgent } from '../src/agent/agent.js';

let tempDir;
let db;
let context;
let events;

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'campus-errand-mcp-'));
  db = openDatabase(join(tempDir, 'test.db'));
  const users = ensureSeedUsers(db);
  const user = users.find((item) => item.role === ROLES.CAMPUS_USER);
  context = { db, user };
  events = [];
});

after(async () => {
  if (db) db.close();
  if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => {});
});

function rpc(method, params) {
  return handleMcpMessage({ jsonrpc: '2.0', id: 1, method, params }, context);
}

test('MCP initialize 返回协议版本和工具能力', () => {
  const response = rpc('initialize', {});
  assert.equal(response.result.protocolVersion, '2024-11-05');
  assert.equal(response.result.capabilities.tools.listChanged, false);
  assert.equal(response.result.serverInfo.name, 'campus-errand-mcp');
});

test('MCP tools/list 暴露全部工具及 JSON Schema', () => {
  const response = rpc('tools/list', {});
  assert.equal(response.result.tools.length, TOOLS.length);
  for (const tool of response.result.tools) {
    assert.equal(typeof tool.name, 'string');
    assert.equal(typeof tool.description, 'string');
    assert.equal(tool.inputSchema.type, 'object');
  }
});

test('MCP tools/call 通过 get_wallet 读取真实数据', () => {
  const response = rpc('tools/call', { name: 'get_wallet', arguments: {} });
  assert.equal(response.result.isError, false);
  const data = JSON.parse(response.result.content[0].text);
  assert.equal(data.balance, 100);
});

test('MCP tools/call 对未知工具返回 isError', () => {
  const response = rpc('tools/call', { name: 'no_such_tool', arguments: {} });
  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /未知工具/);
});

test('MCP ping 与通知消息处理正确', () => {
  assert.deepEqual(rpc('ping', {}).result, {});
  assert.equal(handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, context), null);
});

test('Agent 用离线引擎规划工具并流式输出', async () => {
  const llm = createLlm({ mode: 'offline' });
  assert.equal(llm.mode, 'offline');
  const plan = await llm.plan('我的钱包还有多少钱？', []);
  assert.equal(plan.calls[0].name, 'get_wallet');

  const collected = [];
  await runAgent({
    message: '我的钱包还有多少钱？',
    history: [],
    user: context.user,
    db,
    llm,
    emit: (event) => collected.push(event),
  });
  assert.ok(collected.some((event) => event.type === 'thought'));
  assert.ok(collected.some((event) => event.type === 'tool_call' && event.name === 'get_wallet'));
  assert.ok(collected.some((event) => event.type === 'tool_result' && event.ok));
  assert.ok(collected.filter((event) => event.type === 'delta').length > 1);
  assert.ok(collected.some((event) => event.type === 'done'));
  const answer = collected.filter((event) => event.type === 'delta').map((event) => event.text).join('');
  assert.match(answer, /100\.00/);
});

test('Agent 发布代取单需要完整要素', async () => {
  const llm = createLlm({ mode: 'offline' });
  const plan = await llm.plan('发布代取单，报酬 3', []);
  assert.equal(plan.calls.length, 0);
  assert.match(plan.answer, /缺少/);
});

test('Agent 遇到大模型异常会发出 error 事件', async () => {
  const brokenLlm = {
    mode: 'broken',
    label: 'broken',
    async plan() { throw new Error('模拟故障'); },
  };
  const collected = [];
  await runAgent({
    message: '你好', history: [], user: context.user, db,
    llm: brokenLlm, emit: (event) => collected.push(event),
  });
  assert.ok(collected.some((event) => event.type === 'error' && event.message === '模拟故障'));
  assert.ok(collected.some((event) => event.type === 'done'));
});

test('查询类问句不会被误判为发布代取单', async () => {
  const llm = createLlm({ mode: 'offline' });
  const plan = await llm.plan('我发布的代取单有哪些?', []);
  assert.equal(plan.calls.length, 1);
  assert.equal(plan.calls[0].name, 'list_mine');
});

test('系统单量统计问句匹配 system_overview', async () => {
  const llm = createLlm({ mode: 'offline' });
  const plan = await llm.plan('系统现在有多少代取单?', []);
  assert.equal(plan.calls.length, 1);
  assert.equal(plan.calls[0].name, 'system_overview');
});

test('规划阶段直接给出的答案会流式输出，不再兜底成已处理完成', async () => {
  const llm = createLlm({ mode: 'offline' });
  const collected = [];
  await runAgent({
    message: '发布代取单，报酬 3', history: [], user: context.user, db, llm,
    emit: (event) => collected.push(event),
  });
  const answer = collected.filter((event) => event.type === 'delta').map((event) => event.text).join('');
  assert.match(answer, /缺少/);
  assert.doesNotMatch(answer, /已处理完成/);
});

test('问候类问题输出能力介绍而不是兜底文案', async () => {
  const llm = createLlm({ mode: 'offline' });
  const collected = [];
  await runAgent({
    message: '你好', history: [], user: context.user, db, llm,
    emit: (event) => collected.push(event),
  });
  const answer = collected.filter((event) => event.type === 'delta').map((event) => event.text).join('');
  assert.match(answer, /AI 助手/);
  assert.doesNotMatch(answer, /已处理完成/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { understand, normalize, reflectResults } from '../src/agent/reflection.js';
import { planOffline, composeOfflineAnswer } from '../src/agent/planner.js';
import { createLlm } from '../src/agent/llm.js';
import { runAgent } from '../src/agent/agent.js';
import { ROLES } from '../src/contract.js';
import { openDatabase, ensureSeedUsers } from '../src/db.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('归一化去掉标点、语气词与大小写差异', () => {
  assert.equal(normalize('我兜里还有多少钱啊？'), '我兜里还有多少钱');
  assert.equal(normalize('Hello，World！'), 'helloworld');
});

test('口语化与同义表达能被反思引擎正确理解', () => {
  const cases = [
    ['我兜里还有多少钱啊', 'get_wallet'],
    ['现在有啥活可以接', 'list_hall'],
    ['我下的单在哪看', 'list_mine'],
    ['我接到的单有哪些', 'list_assigned'],
    ['钱都花哪了', 'list_wallet_entries'],
    ['大概多少人注册了', 'list_users'],
    ['有没有人给我发消息', 'list_messages'],
    ['系统跑得怎么样', 'system_overview'],
  ];
  for (const [message, expected] of cases) {
    const result = understand(message);
    assert.equal(result.intent, expected, `「${message}」应识别为 ${expected}，实际 ${result.intent}`);
    assert.ok(result.confidence >= 4);
  }
});

test('疑问语气不会把查询问句误判为发布操作', () => {
  const result = understand('我发布的代取单有哪些?');
  assert.equal(result.intent, 'list_mine');
  const plan = planOffline('我发布的代取单有哪些?');
  assert.equal(plan.calls[0].name, 'list_mine');
});

test('指代追问结合上下文复用上一轮意图', () => {
  const history = [
    { role: 'user', content: '我的钱包还有多少钱？' },
    { role: 'assistant', content: '钱包余额 ¥100.00。' },
  ];
  const result = understand('刚才那个呢', history);
  assert.equal(result.intent, 'get_wallet');
  assert.equal(result.fromHistory, true);
  const plan = planOffline('刚才那个呢', history);
  assert.equal(plan.calls[0].name, 'get_wallet');
});

test('无关问题被识别为能力边界，不强行调用工具', () => {
  const result = understand('今天天气不错');
  assert.equal(result.intent, 'unrelated');
  const plan = planOffline('今天天气不错');
  assert.equal(plan.calls.length, 0);
  assert.match(plan.answer, /没法帮你处理/);
});

test('模糊表达给出澄清而不是猜测', () => {
  // 无任何线索时归为能力边界；有弱线索但不足时归为需澄清。
  const result = understand('我的那个事儿');
  assert.ok(result.intent === null || result.intent === 'unrelated');
  const plan = planOffline('我的那个事儿');
  assert.equal(plan.calls.length, 0);
  assert.match(plan.answer, /没法帮你处理|不太确定/);

  // 直接验证澄清文案列出候选，引导用户说得更具体。
  const ambiguous = understand('订单');
  const clarify = planOffline('订单');
  assert.equal(clarify.calls.length, 0);
  assert.match(clarify.answer, /待接单大厅|我发布的代取单|钱包/);
});

test('结果反思识别空数据并给出可执行建议', () => {
  const reflection = reflectResults('现在有啥活可以接', [{ name: 'list_hall' }], [
    { name: 'list_hall', ok: true, data: [] },
  ]);
  assert.equal(reflection.empty, true);
  assert.match(reflection.note, /返回为空/);
  assert.match(reflection.suggestion, /发布/);

  const answer = composeOfflineAnswer('现在有啥活可以接', [{ name: 'list_hall' }], [
    { name: 'list_hall', ok: true, data: [] },
  ]);
  assert.match(answer, /没有代取单/);
  assert.match(answer, /发布/);
});

test('结果反思对工具失败如实说明', () => {
  const reflection = reflectResults('查钱包', [{ name: 'get_wallet' }], [
    { name: 'get_wallet', ok: false, error: '请先登录' },
  ]);
  assert.equal(reflection.empty, true);
  assert.match(reflection.note, /执行失败/);
});

test('Agent 发出 reflect 事件供前端展示反思过程', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'campus-errand-reflection-'));
  const db = openDatabase(join(tempDir, 'test.db'));
  const users = ensureSeedUsers(db);
  const user = users.find((item) => item.role === ROLES.CAMPUS_USER);
  try {
    const llm = createLlm({ mode: 'offline' });
    const collected = [];
    await runAgent({
      message: '我的钱包还有多少钱？', history: [], user, db, llm,
      emit: (event) => collected.push(event),
    });
    assert.ok(collected.some((event) => event.type === 'reflect'));
    assert.match(collected.find((event) => event.type === 'reflect').text, /真实数据/);
  } finally {
    db.close();
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});

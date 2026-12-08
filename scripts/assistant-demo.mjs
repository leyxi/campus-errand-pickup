import '../src/load-env.js';
import { createLlm } from '../src/agent/llm.js';
import { runAgent } from '../src/agent/agent.js';
import { openDatabase, ensureSeedUsers } from '../src/db.js';
import { ROLES } from '../src/contract.js';

// 命令行演示 Agent + MCP + 流式输出，不启动 HTTP 服务。
// 用法：node scripts/assistant-demo.mjs "我的钱包还有多少钱？"
const message = process.argv.slice(2).join(' ') || '待接单大厅有什么单？';
const db = openDatabase(':memory:');
const users = ensureSeedUsers(db);
const user = users.find((item) => item.role === ROLES.CAMPUS_USER);
const llm = createLlm();

console.log(`助手：${llm.label}`);
console.log(`我：${message}`);
console.log('助手：');
await runAgent({
  message,
  history: [],
  user,
  db,
  llm,
  emit(event) {
    if (event.type === 'thought') console.log(`  [思考] ${event.text}`);
    else if (event.type === 'tool_call') console.log(`  [MCP 调用] ${event.name} ${JSON.stringify(event.arguments)}`);
    else if (event.type === 'tool_result') console.log(`  [MCP 结果] ${event.ok ? '成功' : '失败'} ${String(event.text).slice(0, 100)}`);
    else if (event.type === 'delta') process.stdout.write(event.text);
    else if (event.type === 'error') console.log(`  [错误] ${event.message}`);
    else if (event.type === 'done') console.log('');
  },
});
db.close();

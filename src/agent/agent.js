import { handleMcpMessage } from '../mcp/server.js';
import { reflectResults } from './reflection.js';

/**
 * Agent 循环（带反思）：
 *   1. LLM 反思用户真实意图，规划要调用的 MCP 工具
 *   2. 逐个通过 MCP 协议执行工具，拿到真实数据
 *   3. 反思工具结果是否回答了问题（空数据给建议、失败如实说明）
 *   4. 把工具结果与反思回灌给 LLM，生成最终回答并流式输出
 *
 * emit(event) 推送的事件类型：
 *   thought / tool_call / tool_result / reflect / delta / done / error
 */
export async function runAgent({ message, history, user, db, emit, llm, maxTools = 4 }) {
  const context = { db, user };
  const emitSafe = (event) => {
    try { emit(event); } catch { /* 客户端断开时忽略 */ }
  };

  try {
    const plan = await llm.plan(message, history);
    if (plan.thought) {
      emitSafe({ type: 'thought', text: plan.thought });
    }

    const calls = Array.isArray(plan.calls) ? plan.calls.slice(0, maxTools) : [];
    const results = [];
    for (const call of calls) {
      emitSafe({ type: 'tool_call', name: call.name, arguments: call.arguments });
      const request = {
        jsonrpc: '2.0', id: results.length + 1, method: 'tools/call',
        params: { name: call.name, arguments: call.arguments ?? {} },
      };
      const response = handleMcpMessage(request, context);
      const isError = Boolean(response?.result?.isError);
      const text = response?.result?.content?.[0]?.text ?? response?.error?.message ?? '工具返回为空';
      let parsed = null;
      if (!isError) {
        try { parsed = JSON.parse(text); } catch { parsed = null; }
      }
      const result = {
        name: call.name,
        ok: !isError,
        data: parsed ?? text,
        text,
        error: isError ? text : null,
      };
      results.push(result);
      emitSafe({ type: 'tool_result', name: call.name, ok: result.ok, text });
    }

    // 结果反思：检查工具数据是否真的回答了用户的问题。
    if (calls.length) {
      const reflection = reflectResults(message, calls, results);
      emitSafe({ type: 'reflect', text: reflection.note, empty: reflection.empty });
    }

    await llm.streamAnswer(message, history, calls, results, async (text) => {
      if (text) emitSafe({ type: 'delta', text });
    }, plan);
    emitSafe({ type: 'done' });
  } catch (error) {
    emitSafe({ type: 'error', message: error?.message ?? '助手运行失败' });
    emitSafe({ type: 'done' });
  }
}

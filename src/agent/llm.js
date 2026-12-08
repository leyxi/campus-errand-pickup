import { planOffline, composeOfflineAnswer } from './planner.js';
import { TOOLS } from '../mcp/tools.js';

/**
 * LLM 适配器。
 * - offline（默认）：用本地意图规划器 + 模板生成，零依赖、无需 API Key，适合逐人调试。
 * - openai：调用 OpenAI 兼容的 /chat/completions，支持工具调用与流式返回。
 *   配置环境变量 LLM_MODE=openai、LLM_API_KEY、LLM_BASE_URL（默认 https://api.openai.com/v1）、LLM_MODEL。
 */
export function createLlm(options = {}) {
  const mode = options.mode ?? process.env.LLM_MODE ?? 'offline';
  if (mode === 'openai') return createOpenAiLlm(options);
  return createOfflineLlm();
}

function createOfflineLlm() {
  return {
    mode: 'offline',
    label: '本地离线引擎',
    async plan(message, history) {
      return planOffline(message, history);
    },
    async streamAnswer(message, history, calls, results, onDelta, plan) {
      // 规划阶段直接给出的答案（缺要素提示、能力引导等）要原样输出，
      // 否则会被兜底文案覆盖成空洞的「已处理完成」。
      const text = calls.length === 0 && plan?.answer
        ? plan.answer
        : composeOfflineAnswer(message, calls, results);
      // 分块推送，制造与真实模型一致的流式打字效果
      const chunkSize = 4;
      for (let i = 0; i < text.length; i += chunkSize) {
        await onDelta(text.slice(i, i + chunkSize));
        await delay(12);
      }
    },
  };
}

function createOpenAiLlm(options) {
  const apiKey = options.apiKey ?? process.env.LLM_API_KEY;
  const baseUrl = (options.baseUrl ?? process.env.LLM_BASE_URL ?? 'https://api.deepseek.com/v1').replace(/\/$/, '');
  const model = options.model ?? process.env.LLM_MODEL ?? 'gpt-4o-mini';
  if (!apiKey) throw new Error('openai 模式需要设置 LLM_API_KEY');

  const systemPrompt = [
    '你是校园跑腿代取系统的 AI 助手，只能通过提供的 MCP 工具查询和操作数据，不能编造数据。',
    '当前登录身份由服务端注入，工具不需要用户身份参数。',
    '回答用简体中文，简洁清楚。回答前先用一句话说明你准备做什么。',
  ].join('\n');

  const toolSpecs = TOOLS.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));

  async function request(body) {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, ...body }),
    });
    if (!response.ok) throw new Error(`大模型请求失败：HTTP ${response.status}`);
    return response;
  }

  return {
    mode: 'openai',
    label: `OpenAI 兼容 / ${model}`,
    async plan(message, history) {
      const messages = [
        { role: 'system', content: systemPrompt },
        ...history.map((turn) => ({ role: turn.role, content: turn.content })),
        { role: 'user', content: message },
      ];
      const response = await request({ messages, tools: toolSpecs, tool_choice: 'auto' });
      const data = await response.json();
      const choice = data.choices?.[0]?.message ?? {};
      const calls = (choice.tool_calls ?? []).map((item) => ({
        name: item.function.name,
        arguments: safeJson(item.function.arguments),
      }));
      return { thought: choice.content || '正在使用工具查询真实数据。', calls };
    },
    async streamAnswer(message, history, calls, results, onDelta) {
      const messages = [
        { role: 'system', content: systemPrompt },
        ...history.map((turn) => ({ role: turn.role, content: turn.content })),
        { role: 'user', content: message },
      ];
      const response = await request({ messages, stream: true });
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          const chunk = safeJson(payload);
          const delta = chunk?.choices?.[0]?.delta?.content;
          if (delta) await onDelta(delta);
        }
      }
      if (buffer.trim().startsWith('data:')) {
        const payload = buffer.trim().slice(5).trim();
        const chunk = safeJson(payload);
        const delta = chunk?.choices?.[0]?.delta?.content;
        if (delta) await onDelta(delta);
      }
    },
  };
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

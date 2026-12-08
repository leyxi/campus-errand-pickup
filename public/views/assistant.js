const QUICK_PROMPTS = [
  '我的钱包还有多少钱？',
  '待接单大厅有什么单？',
  '我发布的代取单有哪些？',
  '最近有什么站内消息？',
  '系统现在有多少代取单？',
];

const state = {
  history: [], // 仅当前页面会话有效，切换账号时清空
  sending: false,
  controller: null,
  ready: false,
};

export function setupAssistant({ apiFetch, status }) {
  const form = document.getElementById('assistant-form');
  const input = document.getElementById('assistant-input');
  const thread = document.getElementById('assistant-thread');
  const sendButton = document.getElementById('assistant-send');
  const stopButton = document.getElementById('assistant-stop');
  const clearButton = document.getElementById('assistant-clear');
  const quick = document.getElementById('assistant-quick');

  for (const prompt of QUICK_PROMPTS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quick-prompt';
    button.textContent = prompt;
    button.addEventListener('click', () => {
      input.value = prompt;
      input.focus();
    });
    quick.append(button);
  }

  const loadStatus = async () => {
    try {
      const response = await apiFetch('/api/assistant/status');
      if (!response.ok) return;
      const data = await response.json();
      const badge = document.getElementById('assistant-engine');
      badge.textContent = `${data.label} · ${data.toolCount} 个 MCP 工具 · ${data.protocol}`;
      state.ready = true;
    } catch {
      // 不影响聊天主流程
    }
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || state.sending) return;
    input.value = '';
    await send(message);
  });

  stopButton.addEventListener('click', () => {
    if (state.controller) state.controller.abort();
    setSending(false);
    status('已中止本次回复');
  });

  clearButton.addEventListener('click', () => {
    if (state.sending) return;
    state.history = [];
    resetThread();
    status('对话已清空');
  });

  async function send(message) {
    setSending(true);
    status('助手正在思考…');
    appendMessage('user', message);
    const { bubble, body } = appendMessage('assistant', '');
    const controller = new AbortController();
    state.controller = controller;

    const history = state.history.slice();
    state.history.push({ role: 'user', content: message });

    try {
      const response = await apiFetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        throw new Error('无法连接助手服务');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let answer = '';
      let thoughtNode = null;
      let reflectNode = null;
      let toolSection = null;

      const handleEvent = (event) => {
        if (event.type === 'thought') {
          thoughtNode = document.createElement('div');
          thoughtNode.className = 'assistant-thought';
          thoughtNode.textContent = `思考：${event.text}`;
          bubble.insertBefore(thoughtNode, body);
        } else if (event.type === 'reflect') {
          reflectNode = document.createElement('div');
          reflectNode.className = 'assistant-reflect';
          reflectNode.textContent = `反思：${event.text}`;
          bubble.insertBefore(reflectNode, body);
        } else if (event.type === 'tool_call') {
          if (!toolSection) {
            toolSection = document.createElement('div');
            toolSection.className = 'assistant-tools';
            bubble.insertBefore(toolSection, body);
          }
          const item = document.createElement('div');
          item.className = 'assistant-tool';
          const args = JSON.stringify(event.arguments ?? {});
          item.textContent = `调用 MCP 工具 ${event.name}（${args}）`;
          toolSection.append(item);
        } else if (event.type === 'tool_result') {
          if (!toolSection) {
            toolSection = document.createElement('div');
            toolSection.className = 'assistant-tools';
            bubble.insertBefore(toolSection, body);
          }
          const item = document.createElement('div');
          item.className = `assistant-tool ${event.ok ? 'is-ok' : 'is-error'}`;
          const preview = String(event.text ?? '').slice(0, 120).replace(/\s+/g, ' ');
          item.textContent = `${event.ok ? '✓' : '✗'} ${event.name}：${preview}`;
          toolSection.append(item);
        } else if (event.type === 'delta') {
          answer += event.text;
          body.textContent = answer;
          thread.scrollTop = thread.scrollHeight;
        } else if (event.type === 'error') {
          body.textContent = `出错了：${event.message}`;
        } else if (event.type === 'done') {
          if (!answer) body.textContent = '（本次没有生成回答）';
        }
      };

      const processChunk = (text) => {
        buffer += text;
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';
        for (const block of blocks) {
          const line = block.split('\n').find((item) => item.startsWith('data:'));
          if (!line) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          try {
            handleEvent(JSON.parse(payload));
          } catch {
            // 忽略无法解析的事件
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        processChunk(decoder.decode(value, { stream: true }));
      }
      processChunk(decoder.decode());

      if (answer) state.history.push({ role: 'assistant', content: answer });
      status('回复完成');
    } catch (error) {
      body.textContent = error?.name === 'AbortError' ? '已中止' : '连接失败，请稍后重试';
      status('助手请求失败');
    } finally {
      state.controller = null;
      setSending(false);
    }
  }

  function resetThread() {
    if (state.controller) state.controller.abort();
    state.controller = null;
    state.sending = false;
    state.history = [];
    setSending(false);
    thread.replaceChildren();
    appendWelcome();
  }

  function setSending(sending) {
    state.sending = sending;
    sendButton.disabled = sending;
    stopButton.disabled = !sending;
    input.disabled = sending;
  }

  function appendMessage(role, text) {
    const row = document.createElement('div');
    row.className = `chat-row is-${role}`;
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble';
    const body = document.createElement('div');
    body.className = 'chat-body';
    body.textContent = text;
    bubble.append(body);
    row.append(bubble);
    thread.append(row);
    thread.scrollTop = thread.scrollHeight;
    return { row, bubble, body };
  }

  function appendWelcome() {
    const { body } = appendMessage('assistant', '');
    body.textContent = '你好，我是校园跑腿代取系统的 AI 助手。我的每一次回答都通过 MCP 工具读取真实数据，支持流式输出。你可以点上面的快捷问题，或直接输入你的问题。';
  }

  resetThread();
  loadStatus();
  return { refreshStatus: loadStatus, resetThread };
}

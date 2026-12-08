# AI 助手：Agent 与 MCP 服务

本项目在「校园跑腿代取系统」基础上增加了 AI 助手，重点演示**Agent 循环**、**MCP 服务**与**流式对话**。所有数据仍来自同一份 `data/errand.db`，助手不编造业务数据。

## 架构

```
浏览器（AI 助手界面，逐字流式渲染）
   │  POST /api/assistant/chat  (SSE)
   ▼
HTTP 服务 src/server.js
   │  runAgent(...)
   ▼
Agent 引擎 src/agent/agent.js
   ├─ LLM 适配 src/agent/llm.js（offline 本地引擎 / openai 兼容接口）
   ├─ 意图反思 src/agent/reflection.js（语义打分 / 指代消解 / 结果反思）
   ├─ 意图规划 src/agent/planner.js
   └─ MCP 客户端调用 ──► src/mcp/server.js  handleMcpMessage()
                              │  tools/call
                              ▼
                        src/mcp/tools.js（14 个工具）
                              ▼
                   errands / wallet / messages / reviews / users
                              ▼
                        data/errand.db
```

MCP 服务也可以作为**独立进程**运行，供外部 MCP 客户端（如 WorkBuddy、Claude Desktop）连接：

```
外部 MCP 客户端 ◄── stdio / JSON-RPC 2.0 ──► scripts/mcp-stdio.mjs
```

## 三种运行方式

### 1. 网页助手（给最终用户）

```bash
npm start
```

打开 `http://127.0.0.1:3000`，登录后点左侧「AI 助手」。回答以 SSE 流式逐字显示，界面会展示思考过程与每一步 MCP 工具调用及其结果。

### 2. 命令行 Agent（调试 Agent 循环）

```bash
npm run assistant -- "我的钱包还有多少钱？"
npm run assistant -- "发布代取单，取件点：快递驿站A，交付点：3号宿舍楼下，取件码：8-3-2041，货架号：B12-07，收件人：张三，报酬：3"
```

会打印 `[思考]`、`[MCP 调用]`、`[MCP 结果]` 和流式回答，适合逐人核对 Agent 的每一步。

### 3. MCP 服务独立进程（调试 MCP 协议）

```bash
# 无身份：公共只读工具（system_overview / list_hall / list_users）可用
npm run mcp

# 带身份：MCP_TOKEN 是登录后 /api/auth/login 返回的 token
MCP_TOKEN=<token> npm run mcp
```

进程通过 stdin 接收 JSON-RPC 2.0 消息，stdout 返回响应，每行一条 JSON。可发送：

| method | 说明 |
| --- | --- |
| `initialize` | 握手，返回协议版本 `2024-11-05` 与工具能力 |
| `ping` | 心跳 |
| `tools/list` | 列出 14 个工具及 JSON Schema |
| `tools/call` | 按名称调用工具，参数是 `{name, arguments}` |
| `notifications/initialized` | 通知，无返回值 |

示例请求：

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"system_overview","arguments":{}}}
```

## MCP 工具清单

| 工具 | 用途 | 身份要求 |
| --- | --- | --- |
| `list_hall` | 待接单大厅摘要 | 公开 |
| `list_users` | 用户名单 | 公开 |
| `system_overview` | 系统概览（状态统计、人数、钱包总额） | 公开 |
| `get_wallet` | 钱包余额与冻结金额 | 登录 |
| `list_wallet_entries` | 钱包流水 | 登录 |
| `list_mine` / `list_assigned` | 我发布的 / 我接到的代取单 | 校园用户 |
| `list_messages` | 站内消息 | 登录 |
| `list_reviews` | 待评价与评价记录 | 校园用户 |
| `list_topups` | 充值申请 | 登录（管理员看全部） |
| `list_disputes` | 待仲裁纠纷 | 管理员 |
| `publish_errand` | 发布代取单并冻结报酬 | 校园用户 |
| `claim_errand` | 抢单 | 校园用户 |
| `request_topup` | 提交充值申请 | 校园用户 |

工具执行时，用户身份由服务端从会话令牌解析后注入，**不信任模型传入的身份参数**；写操作复用原有的领域函数与校验规则，因此与手工操作共享同一套业务约束。

## Agent 循环（带反思）

`runAgent()` 的步骤：

1. **反思意图**：`reflection.js` 对用户表达做归一化与多线索加权打分，判断真实意图；覆盖同义/口语说法（如「我兜里还有多少钱」「现在有啥活」），并用疑问语气防止「我发布的单有哪些」被误判成发单；遇到「刚才那个」等指代时结合上下文复用上一轮意图。
2. **规划**：LLM 根据反思结论决定调用哪些 MCP 工具（或不调用）。分数不足或意图相近时给出澄清，而不是硬猜；完全无关的问题坦诚说明能力边界。
3. **执行**：每个工具调用都构造标准 JSON-RPC `tools/call` 请求，交给 `handleMcpMessage()`，拿到真实数据或错误信息。
4. **反思结果**：检查工具数据是否真的回答了问题——空数据补一句可执行的建议（如「大厅没单，可以让我帮你发一条」），执行失败如实说明原因，绝不编造。
5. **生成**：工具结果与反思回灌给 LLM，生成回答；通过 `delta` 事件流式推送到浏览器。
6. **展示**：前端把 `thought` / `reflect` / `tool_call` / `tool_result` / `delta` 分别渲染成思考块、反思块、工具调用卡片和回答正文。

事件协议：`thought`、`reflect`、`tool_call`、`tool_result`、`delta`、`error`、`done`。

> 离线引擎的「智能」来自语义线索打分与反思流程，不依赖 API Key，所有判断过程都对外可见（思考块 + 反思块）。若要处理更复杂、开放域的问题，可切到 openai 模式接入真实大模型，Agent 与 MCP 链路不变。

## 会话历史：仅当前页面有效，切换账号即重置

助手对话**不持久化**，只保存在当前页面的内存中（`public/views/assistant.js` 的 `state.history`），用于同一会话内的多轮追问，例如「刚才查的余额是多少」能接上前文。

- 服务端 `/api/assistant/chat` 接收前端传来的 `history`（最近 12 条）作为上下文，**不落库、不跨会话保存**。
- 退出登录时 `showLogin()` 调用 `assistantApi.resetThread()` 清空对话与历史；重新登录（含切换到其他账号再切回）进入的是全新空白界面。刷新页面同理。
- 「清空对话」按钮只清当前页面，无服务端状态。
- 因此管理员与 `aaa` / `bbb` / `ccc` 之间切换账号，AI 助手界面始终重置，不保留之前的消息。

## 接入真实大模型（可选）

默认使用 `offline` 本地引擎，无需 API Key，便于每个组员独立调试。

**填写位置：项目根目录的 `.env` 文件**（仓库已提供；若被误删，从 `.env.example` 复制一份即可）。配置由 `src/load-env.js` 在项目启动时自动读取，`npm start`、`npm run assistant`、`npm run mcp` 全部生效，不需要在命令行敲一长串环境变量。

```ini
# D:\校园跑腿系统\.env
LLM_MODE=openai
LLM_API_KEY=sk-你的真实密钥
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
```

改完保存后**重启服务**（运行中的进程不会自动重载配置）。验证方式：调 `/api/assistant/status`，`mode` 应从 `offline` 变成 `openai`；或运行 `npm run assistant -- "我的钱包还有多少钱？"`，首行应显示 `助手：OpenAI 兼容 / <模型名>`。

常见服务商配置：

| 服务商 | `LLM_BASE_URL` | `LLM_MODEL` |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| 通义千问 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| Moonshot | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |

`openai` 模式使用 OpenAI 兼容的 `/chat/completions` 接口，支持 function calling 与流式返回；两种模式共用同一套 MCP 工具与 Agent 事件协议，切换不需要改业务代码。

安全说明：`.env` 已被 `.gitignore` 忽略，不会提交到仓库，提交前仍建议用 `git status` 确认。若想临时覆盖配置，可直接设置环境变量（优先级高于 `.env`），例如 Windows PowerShell：

```powershell
$env:LLM_MODE="openai"; $env:LLM_API_KEY="sk-xxx"; npm start
```

## 组员分工与调试要点

| 负责部分 | 相关文件 | 调试方式 |
| --- | --- | --- |
| MCP 服务 | `src/mcp/tools.js`、`src/mcp/server.js`、`scripts/mcp-stdio.mjs` | `npm run mcp`，用 JSON-RPC 消息逐个测工具 |
| Agent 引擎 | `src/agent/agent.js`、`llm.js`、`planner.js` | `npm run assistant -- "问题"`，看思考/调用/结果三段 |
| 流式接口 | `src/server.js` 的 `/api/assistant/chat` | 浏览器网络面板看 EventStream 事件 |
| 前端界面 | `public/views/assistant.js`、`public/index.html`、`public/style.css` | 登录后点「AI 助手」逐条试快捷问题 |
| 测试 | `test/assistant.test.js` | `node --test test/assistant.test.js` |

## 回归验证

```bash
npm run check     # 术语 / 测试接缝 / ADR 编号 / 票状态
node --test       # 160 个测试（含 8 个 MCP/Agent 测试）
npm run demo      # 四个业务场景一键演示
```

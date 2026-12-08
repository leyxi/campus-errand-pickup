# 校园跑腿系统 · 2026-12-08 下午修改汇总

> 本文整理 2026-12-08 下午（约 14:44—16:58）对校园跑腿代取系统进行的全部修改，按主题组织，供复盘与答辩准备使用。

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 项目路径 | `D:\校园跑腿系统` |
| 技术栈 | 零依赖 Node.js（`node:http` + `node:sqlite` + ESM），Node ≥ 22.5，当前用 22.22.2 |
| 本地地址 | `http://127.0.0.1:3000` |
| 预置账号 | 普通用户 `aaa` / `bbb` / `ccc`（口令 `123`）；管理员 `admin`（口令 `admin`） |
| 服务启动 | `node src/main.js` |
| 最终验证状态 | `check` 通过，178 个测试全部通过，业务 demo 四场景通过 |

---

## 一、下午工作概览

| 序号 | 时段 | 主题 | 一句话说明 |
| --- | --- | --- | --- |
| 1 | 14:44 | 预置账号简化 | 账号改为 `aaa/bbb/ccc/admin`，口令 `123/admin`，登录框由邮箱改文本 |
| 2 | 14:54 | Agent + MCP + 流式对话 | 新增 14 个 MCP 工具、Agent 循环、SSE 流式助手对话 |
| 3 | 15:13 | `.env` 配置 | 支持接入真实大模型，默认离线引擎零配置可跑 |
| 4 | 15:46 | 离线意图误判修复 | 查询问句不再被误判为发布操作，兜底回答改为有意义引导 |
| 5 | 15:46—16:02 | 聊天历史（先做后回退） | 最终形态：仅当前页面有效，切换账号即重置 |
| 6 | 15:54 | 账号注册迁移到登录页 | 应用内「新建账号」移除，登录页新增蓝色注册入口，管理员唯一 |
| 7 | 16:10 | AI 助手反思机制 | 加权语义理解 + 指代消解 + 结果反思，理解提示词之外的表达 |
| 8 | 16:29 | 前端暗色高级化改版 | 黑色基调 + 香槟金强调，参照 Shed.design 的排版与动效 |
| 9 | 16:51 | 答辩调试四人分工 | 分角色调试脚本 + 调试手册 + 老师提问应答卡 |
| 10 | 16:58 | 断点调试配置 | 创建 `.vscode/launch.json`，四人按接口分工打断点调试 |

---

## 二、逐项改动详情

### 1. 预置账号简化

**需求**：把默认邮箱账号改成简短好记的账号，方便课堂演示。

**改动内容**
- 普通用户 `u1/u2/u3@campus.edu` → `aaa/bbb/ccc`，口令统一 `123`
- 管理员 `admin@campus.edu` → `admin`，口令 `admin`
- 登录字段 `campusEmail` 的校验只要求非空字符串，所以 `aaa` 这类非邮箱账号可直接登录；前端登录框由 `type="email"` 改为 `type="text"`
- 不删库迁移：用一次性脚本按 `student_no` 更新 `campus_email` 与 `password_hash`，保留 `topup_request` 等数据，跑完即删除脚本

**改动文件**：`src/auth.js`、`src/db.js`、`scripts/support.mjs`、`test/auth.test.js`、`scripts/demo.mjs`、`public/index.html`、`README.md`、`docs/DEMO.md`、`docs/PRESENTATION.md`、`docs/PROJECT_INTRO.md`

**验证**：`check` 通过，152 个测试全过，demo 四场景全过，4 个新账号 HTTP 登录均 200、错误密码 401。

---

### 2. Agent + MCP + 流式对话

**需求**：为系统加入可演示完整 Agent → MCP 链路的智能助手，零 API Key 即可本地运行。

**新增能力**
- **MCP 服务**：`src/mcp/tools.js` 定义 14 个工具及 JSON Schema；`src/mcp/server.js` 实现 JSON-RPC 2.0 的 `handleMcpMessage` 与 stdio 通道；`scripts/mcp-stdio.mjs` 供外部客户端连接，用 `MCP_TOKEN` 注入身份
- **Agent 引擎**：`src/agent/planner.js`（离线意图规划）、`src/agent/llm.js`（offline + OpenAI 兼容双模式）、`src/agent/agent.js`（规划 → MCP 工具调用 → 结果回灌 → 流式输出），事件协议为 `thought / tool_call / tool_result / delta / error / done`
- **HTTP 接口**：`src/server.js` 新增 `/api/assistant/chat`（SSE）、`/api/assistant/tools`、`/api/assistant/status`
- **前端**：`public/views/assistant.js` 聊天组件（快捷提问、流式打字、思考块、工具卡片、停止、清空）；`index.html` 加导航与视图；`style.css` 加样式；`app.js` 注册 `setupAssistant`
- **脚本与文档**：`npm run mcp`、`npm run assistant -- "问题"`；`docs/AI_ASSISTANT.md` 记录架构、工具表与调试方式

**验证**：新增 8 个测试，总计 160 个全过。端到端以 `aaa/123` 登录后，SSE 返回 `thought → tool_call(get_wallet) → tool_result → delta → done`，答案 `¥100.00`。

**关键坑**：MCP 返回的 `content[0].text` 是 JSON 字符串，必须 `JSON.parse` 后再传给 `summarize`，否则余额会被算成 0。

---

### 3. `.env` 配置（接入真实大模型）

**改动内容**
- 新增 `src/load-env.js`：用 Node 22 内置 `process.loadEnvFile` 自动加载项目根目录 `.env`（以 `import.meta.url` 定位根目录，任意 cwd 均可，命令行环境变量优先级更高）
- 新增 `.env`（默认 `LLM_MODE=offline`）与 `.env.example`（含 OpenAI / DeepSeek / 通义 / Moonshot 地址示例）；`.gitignore` 忽略 `.env` 但保留 `.env.example`
- 三个入口 `src/main.js`、`scripts/assistant-demo.mjs`、`scripts/mcp-stdio.mjs` 引入 `load-env.js`
- 更新 `docs/AI_ASSISTANT.md` 与 `README.md`

**验证**：临时切到 `openai` 模式后助手首行正确显示厂商/模型，随后自动恢复；`check` 通过，160 个测试全过；服务重启后 `/api/assistant/status` 显示 `mode=offline`、`toolCount=14`。

---

### 4. 离线助手意图误判与空兜底修复

**问题**：「我发布的代取单有哪些?」被误判为发布意图；「系统现在有多少代取单?」没匹配规则；两者正文都显示空洞的「已处理完成。」

**根因与修复**
- `parsePublish` 原只判断「发布」二字 → 改为：带疑问/列举语气且没有带字段标记的发布要素时，跳过发布意图
- `system_overview` 规则漏了「多少.*单」「几单」→ 补上
- `agent.js` 完全没使用 `llm.plan` 返回的 `answer` → 让 `llm.streamAnswer` 接收 `plan`，无工具调用且有 `plan.answer` 时原样输出；`agent.js` 传入 `plan`；`composeOfflineAnswer` 兜底文案也改为有意义的引导

**验证**：新增 4 个测试，总计 164 个全过。端到端两个问句分别调用 `list_mine` / `system_overview`，答案分别为「你还没有发布过代取单。」与「系统概览：暂无代取单；校园用户 3 人；钱包总额 ¥300.00。」

**经验**：离线规则引擎里「动词 + 疑问语气」必须优先判断是否查询，不能只看关键词；规划阶段直接答案要在生成阶段保留。

---

### 5. 聊天历史（先做持久化，后按需求回退）

**过程**
- 先做服务端持久化：`db.js` 新增 `assistant_chat` 表；新增 `src/assistant-history.js`；`server.js` 改为按登录身份读写历史，新增 `/api/assistant/history` 与 `/api/assistant/history/clear`；前端 `assistant.js` 从服务端加载历史
- 用户改需求：切换账号后界面要重置、不保留之前消息 → **完全回退上述持久化**
- 删除 `src/assistant-history.js`、`db.js` 去掉 `assistant_chat` 表（含 DROP）、`server.js` 去掉历史路由改为接收前端 `history` 且不落库
- 前端恢复内存 `state.history`，清空按钮改本地 `resetThread`，`app.js` 在 `showLogin` 里调用 `resetThread`

**最终形态**：会话历史仅当前页面有效，切换账号即重置；同一会话内 `history` 作为上下文仍生效。

**验证**：`check`、164 个测试、demo 全过；端到端确认历史接口 404、数据库无 `assistant_chat` 表、不同账号发言服务端无历史。

**经验**：需求来回改时，先确认「界面重置」是展示层还是数据层——本例只需前端 `resetThread` + 服务端不落库。

---

### 6. 账号注册迁移到登录页

**需求**：管理员和普通成员都不再有应用内「新建账号」功能；登录页底部蓝色「账号注册」链接 → 账号 / 密码 / 确认密码 → 确认注册；注册账号等同普通成员；管理员唯一且不可注册。

**后端**
- `src/contract.js`：新增 `REGISTER_FIELDS` 与 `validateRegister`（账号非空且 ≤32 字符、密码 ≥3 位、两次一致、`admin/administrator/root/管理员` 为保留名、字段白名单）
- `src/users.js`：新增 `registerUser`（自动分配未占用的 `2026xxxx` 学号，复用 `createUser` 固定为校园用户）
- `src/server.js`：新增公开接口 `POST /api/auth/register`（账号或学号重复返回 409，成功返回 201 与用户信息）

**前端**
- `public/index.html`：登录区拆为 `login-panel` / `register-panel`，加蓝色注册链接与表单；删除导航的 `account` 按钮与 `view-account` 区块
- `public/app.js`：`VIEW_IDS` 去掉 `account`、删 `user-form` 监听，抽出 `signInAndEnter` 供登录/注册复用，注册成功自动登录
- `public/style.css`：加 `.auth-link` / `.link-button`

**文档**：`README.md`、`docs/DEMO.md`、`docs/PROJECT_INTRO.md`、`docs/PRESENTATION.md`、`docs/DEFENSE_SCRIPT.md` 中的「九个界面/新建账号」统一改为「八个界面/账号注册（登录页）」。

**验证**：新增 `test/register.test.js` 5 例，总计 169 个全过。端到端确认注册 201 且角色为校园用户、重复 409、`admin` 保留名 400、新账号可登录、管理员仍唯一；验证后删除测试账号，`data/errand.db` 只保留 `aaa/bbb/ccc/admin`。

---

### 7. AI 助手反思机制（理解提示词之外的表达）

**需求**：助手要能「反思」用户说的话，提示词之外的说法也能正确反应。

**根因**：旧 `planner.js` 用 `RULES` 数组首个正则命中，换个说法（「我兜里还有多少钱」「有啥活」）就识别不到；结果为空只回「暂无」。

**新增 `src/agent/reflection.js`**
- `normalize` 归一化：去标点、语气词、大小写
- `INTENT_CLUES` 多线索加权打分：高区分度词权重 5、通用词 2–4，阈值 4
- 疑问语气降低「发布 / 抢单」意图得分
- `REFERENCE` 指代消解：结合 `history` 复用上一轮意图（「刚才那个呢」「继续」）
- 无线索 → `unrelated`（能力边界，坦诚说明）；弱线索不足 → `null`（澄清并列出候选）
- `reflectResults` 结果反思：空数据给下一步建议，工具失败如实说明

**接入改动**
- `planner.js` 改用 `understand()`、删掉 `RULES`；写操作意图才走 `parsePublish` / `planClaims` 提取参数；`composeOfflineAnswer` 空结果拼反思建议
- `llm.js` 的 offline `plan` 把 `history` 传给反思引擎
- `agent.js` 工具循环后 `emit` 新增 `reflect` 事件
- 前端 `public/views/assistant.js` 渲染 `.assistant-reflect`（思考块下、工具卡片上）；`style.css` 加橙黄样式
- `docs/AI_ASSISTANT.md` 更新架构图与 Agent 循环说明

**验证**：新增 `test/reflection.test.js` 9 例，总计 178 个全过，`check` / demo 通过。端到端 SSE 事件链为 `thought → tool_call → tool_result → reflect → delta → done`；口语问句正确调用工具、天气类问题坦诚说明边界、带上下文的「刚才那个呢」复用 `get_wallet`。

**实测效果**

| 用户说的 | 助手理解 |
| --- | --- |
| 我兜里还有多少钱啊 | 查钱包余额 ¥115.00 |
| 现在有啥活可以接 | 查待接单大厅（5 条单） |
| 钱都花哪了 | 查钱包流水 |
| 刚才那个呢（带上下文） | 复用上一轮钱包查询 |
| 今天天气不错 | 说明能力边界，不调工具 |

**经验**：无线索 = 能力边界、弱线索不足 = 需澄清，是合理的两层分层。

---

### 8. 前端暗色高级化改版（参照 Shed.design）

**需求**：整体黑色基调、更精美高级，字体排版与动画参照 Shed.design。

**`public/style.css` 重写**
- 深色设计令牌：`#08080a` 底 / `#101013` 面 / 香槟金 `#d2bd92` 强调
- 字体：Manrope + Noto Sans SC；编辑式排版（大写宽字距 eyebrow、紧字距大标题、细线分隔）
- 玻璃质感侧栏、氛围光晕与网格背景、按钮扫光、视图入场与状态浮层动效、自定义滚动条、响应式与 `prefers-reduced-motion`

**`public/index.html` 改动**
- 加 `.ambient` 背景层、品牌标识
- 登录页双栏叙事：`.auth-aside` / `.auth-main`
- 导航加 01–09 编号与侧栏页脚；9 个视图加 `data-eyebrow` 标识

**两个关键坑**
1. 重写 CSS 时漏掉 `[hidden] { display: none !important; }`，而 `.login-view` / `.layout` 设了 `display: grid`，会覆盖 UA 隐藏规则导致登录页和主界面同显 —— 已补回，勿删
2. eyebrow 写「我的订单」被术语表 `check` 判禁词「订单」，改为「我的代取单」

**验证**：`check` 通过、178 个测试全过、demo 四场景通过；服务 HTTP 200 且新结构已生效。

**经验**：视觉改版先跑术语/编号 `check`，文案里的「订单」等禁词会被静态检查拦下。

---

### 9. 答辩调试四人分工

**需求**：老师要求每人都会调试接口、能答提问。

**四人接口分配（已用真实姓名）**

| 负责人 | 负责接口 | 调试命令 |
| --- | --- | --- |
| **张俊杰（组长）** | 认证会话 `register / login / me / logout`，另负责全局验证命令与跨模块排错 | `node scripts/debug.mjs auth` |
| **吴世渊** | 代取单主流程 `errands` 全部接口（发布、三个视图、抢单、推进、完成、取消、纠纷） | `node scripts/debug.mjs errands` |
| **张浩哲** | 钱包资金与评价：`wallet`、`wallet/entries`、`topups`、充值审批、`reviews` | `node scripts/debug.mjs wallet` |
| **杨颖** | 用户治理、消息、纠纷仲裁、AI 助手（含 SSE 事件链） | `node scripts/debug.mjs ops` |

**新增文件**
- `scripts/debug.mjs`：四种角色在**独立临时数据库**上跑完整接口链，每步打印 HTTP 状态与关键响应，结束自动清理，不改动 `data/errand.db`；失败非零退出。四种角色均实测全部 `[OK]`
- `docs/DEBUG_ASSIGNMENT.md`：共同准备、状态码口径、四人接口表、逐人 curl 与脚本步骤、老师提问应答卡、8 分钟演示顺序、应急速查表
- `README.md` 加入口
- 注：手册/脚本输出里仍用「组员 B / C / D」占位，未替换为真实姓名（当时要求不写入文档）

**验证**：`check` 通过，178 个测试全过，demo 四场景通过。

**易错点**：抢单冲突断言应为 409 而非 200，已给 `claim()` 加 `expect` 参数修正。

---

### 10. 断点调试配置

**新增 `.vscode/launch.json`**（内容已按用户给定配置创建并校验合法）：

```json
{
  "version": "0.2.0",
  "configurations": [{
    "type": "node",
    "request": "launch",
    "name": "调试校园跑腿系统",
    "program": "${workspaceFolder}/src/main.js",
    "cwd": "${workspaceFolder}",
    "console": "integratedTerminal"
  }]
}
```

**使用方式**：VS Code 打开项目 → 在源码行号左侧点红点 → `F5` 启动 → 前端触发请求 → 程序停在断点 → 看「变量 / 监视 / 调用堆栈」，`F10` 单步跳过、`F11` 单步进入、`F5` 继续。备选：`node --inspect-brk src/main.js`，Chrome 打开 `chrome://inspect`。

**注意**：按 `F5` 前先停掉 3000 端口上正在运行的服务，否则端口冲突。

**四人断点位置与观察要点**

| 负责人 | 断点位置 | 重点观察 |
| --- | --- | --- |
| 张俊杰 | `server.js` 四个 auth 路由、`contract.js` 的 `validateRegister/validateLogin`、`auth.js` 的 `login/logout/userForToken` | `parsed.payload`、`errors`、`session.token`、`user.role`、`req.headers.authorization`；答得出「管理员为何注册不了」「退出后旧令牌为何 401」 |
| 吴世渊 | `server.js` 七个 errands 路由、`errands.js` 的 `createErrand/claimErrand/advanceErrand/...`、`domain/states.js`、`messages.js` | `view` 白名单（大厅为何无取件码）、`row.status` 与 `result.outcome`（抢单/非法流转为何 409）、确认码比对 |
| 张浩哲 | `server.js` 的 wallet/topups/review/reviews 路由、`wallet.js`、`reviews.js` | `balance/frozen` 变动、`row.status !== '待审批'`（重复审批 409）、`createReview` 的 `outcome` |
| 杨颖 | `server.js` 用户/消息/纠纷与三个 assistant 路由、`agent/agent.js` 的 `runAgent`、`planner.js`、`reflection.js`、`mcp/server.js` | `user.role`（为何 403）、`insight.intent/confidence/calls`、`emit` 事件顺序、`validateResolve` 的 `note` |

---

## 三、全量验证汇总

| 验证项 | 结果 |
| --- | --- |
| `node scripts/check.mjs` | 通过：术语 / 编号 / 票状态一致 |
| `node --test` | 178 个测试全部通过 |
| `node scripts/demo.mjs` | 业务演示四场景通过 |
| 端到端 HTTP / SSE | 注册 201、重复 409、保留名 400、登录 200；助手事件链完整、口语问句正确调用工具 |
| 数据完整性 | 用户库仅 `aaa/bbb/ccc/admin`；验证用测试账号已清理 |

---

## 四、改动文件总清单

**后端核心**：`src/auth.js`、`src/contract.js`、`src/users.js`、`src/server.js`、`src/db.js`、`src/wallet.js`、`src/reviews.js`、`src/messages.js`、`src/errands.js`、`src/domain/states.js`、`src/load-env.js`

**Agent / MCP**：`src/agent/reflection.js`（新增）、`src/agent/planner.js`、`src/agent/llm.js`、`src/agent/agent.js`、`src/mcp/tools.js`、`src/mcp/server.js`

**前端**：`public/index.html`、`public/style.css`、`public/app.js`、`public/views/assistant.js` 及各视图文件

**脚本**：`scripts/debug.mjs`（新增）、`scripts/demo.mjs`、`scripts/support.mjs`、`scripts/mcp-stdio.mjs`、`scripts/assistant-demo.mjs`

**测试**：`test/register.test.js`（新增）、`test/reflection.test.js`（新增）、`test/assistant.test.js`、`test/auth.test.js` 等

**配置 / 文档**：`.vscode/launch.json`（新增）、`.env`、`.env.example`、`README.md`、`docs/AI_ASSISTANT.md`、`docs/DEBUG_ASSIGNMENT.md`（新增）、`docs/DEMO.md`、`docs/PRESENTATION.md`、`docs/PROJECT_INTRO.md`、`docs/DEFENSE_SCRIPT.md`

---

## 五、待办提醒

1. `docs/DEBUG_ASSIGNMENT.md` 与 `scripts/debug.mjs` 输出中的「组员 B / C / D」仍为占位，如需与真实姓名一致，可替换为吴世渊 / 张浩哲 / 杨颖。
2. 断点调试打的是真实服务，会改动 `data/errand.db`；演示前记得恢复初始数据，或改用 `scripts/debug.mjs` 在临时库演示。
3. 如需真正的开放域理解，可在 `.env` 切到 `LLM_MODE=openai` 接真实大模型，Agent 与 MCP 链路无需改动。

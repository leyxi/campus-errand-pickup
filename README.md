# 校园跑腿代取系统 (Campus Errand Pickup Service)

一个面向校园场景的跑腿代取服务系统。课程设计 / 毕设原型：本地演示一条完整闭环，带账号密码登录、虚拟钱包金额流动与双方互评；不上线、不接真实支付。

## 项目状态

实现票已全部完成（票文件顶部 `Status: done`），设计与实现均已收口。票号、进度与验收清单以 `.scratch/campus-errand/issues/` 目录为准。登录、虚拟钱包与互评的边界放开依据见 `docs/adr/0016-scope-expansion.md`。

## 零安装启动

需要 Node.js **22.5+**。项目只用 Node 内置能力（`node:http`、`node:sqlite`、原生 ES Modules），**没有 npm 依赖**，克隆后不需要 `npm install`：

```bash
git clone https://gitee.com/z-y-t-f/campus-errand-pickup.git
cd campus-errand-pickup
npm start              # 启动本地服务，默认 http://127.0.0.1:3000
npm run demo           # 一键演示：自起内存服务跑完整链路并打印留痕
```

打开页面后先登录。预置校园账号 `aaa` / `bbb` / `ccc`（口令均为 `123`）与管理员账号 `admin`（口令 `admin`）。没有账号可在登录页点蓝色「账号注册」，填写账号、密码与确认密码完成注册，注册后即为普通校园用户并自动登录；管理员账号唯一，不开放注册。口令用 scrypt 加盐哈希存储，登录换取会话令牌；退出后令牌失效。

`npm start` 等价于 `node src/main.js`。数据写入 `data/errand.db`（运行期文件，已被 git 忽略）；首次启动会建表、预置四个账号，并为三个校园用户预置 100 元演示余额。已有旧库在启动时按学号把预置账号同步为当前账号名与口令，保留代取单、消息、钱包等运行数据。可用 `PORT` 改端口、用 `ERRAND_DB` 改数据库路径，例如 `PORT=8080 ERRAND_DB=:memory: npm start` 可在内存里跑一次干净的演示。

首次启动会打印一条 `ExperimentalWarning: SQLite is an experimental feature`，这是 Node 22 内置 `node:sqlite` 的预期行为，不影响功能。

## 功能界面

登录后左侧导航切换九个独立界面，一次只显示一个：待接单大厅、发布代取单、我的代取单、站内消息、评价、AI 助手、虚拟钱包、充值审批（仅管理员）、管理员（仅管理员）。顶部常驻当前身份、钱包余额、刷新与退出；当前界面写入 URL hash，刷新后不丢失位置。管理员入口按身份显隐。

- **核心链路**：U1 发单（冻结报酬）→ U2 抢单（U3 抢同一条失败）→ 已取件 → 已送达 → U1 交出送达确认码 → U2 输码完成（报酬划入接单人钱包）。
- **金额流动**：发单时从发单人钱包冻结报酬；完成后划转给接单人；待接单取消与纠纷置为已取消时原路退回。钱包界面逐笔显示冻结、划转与退回的金额变化，可当场核对。
- **充值申请**：校园用户提交申请，管理员在「充值审批」中批准或拒绝并填写备注；批准才入账，每笔只能审批一次。
- **互评**：已完成代取单的发单人与接单人各可评价对方一次（星级 1–5 + 文字），只展示，不改变接单资格。
- **异常出口**：待接单取消、提请纠纷与管理员仲裁、账号禁用、输错送达确认码后重试。

## 一键演示

`npm run demo` 自起内存数据库服务，按四个场景走完整链路，逐行打印每步 HTTP 状态、状态、送达确认码、钱包余额、站内消息与仲裁备注，结束自动关闭，不需要先 `npm start`，也不会写 `data/errand.db`；任一步不符预期会以非零码退出。场景 D 演示充值审批与互评。点击剧本与验收清单见 [`docs/DEMO.md`](docs/DEMO.md)。

## AI 助手（Agent + MCP + 流式对话）

登录后点左侧「AI 助手」即可使用。助手通过 **MCP 服务**调用系统真实数据，Agent 先规划要用的工具、逐个执行，再把结果以 SSE 流式逐字返回；界面会展示思考过程与每一步工具调用。默认使用本地离线引擎，不需要 API Key；**要接入真实大模型，在项目根目录的 `.env` 文件里填 `LLM_API_KEY` 并把 `LLM_MODE` 改为 `openai`，重启服务即可**。MCP 服务还能作为独立进程运行，供外部 MCP 客户端连接：

```bash
npm run assistant -- "我的钱包还有多少钱？"   # 命令行调试 Agent 循环
npm run mcp                                # 启动 MCP stdio 服务（JSON-RPC 2.0）
```

架构、14 个工具清单、事件协议、真实模型配置与组员分工见 [`docs/AI_ASSISTANT.md`](docs/AI_ASSISTANT.md)。

## 答辩调试分工

老师要求每位组员都能独立调试接口，接口分配、逐人调试步骤与提问应答卡见 [`docs/DEBUG_ASSIGNMENT.md`](docs/DEBUG_ASSIGNMENT.md)。每人可用一条命令在独立数据库上练手，不改动演示数据：

```bash
node scripts/debug.mjs auth      # 组长：认证与会话
node scripts/debug.mjs errands   # 组员 B：代取单主流程
node scripts/debug.mjs wallet    # 组员 C：钱包 / 充值 / 评价
node scripts/debug.mjs ops       # 组员 D：治理 / 消息 / AI 助手
```

## 回归测试

```bash
node --test     # 直接跑，一条命令跑完全部领域规则回归测试
npm test        # 先跑 npm run check 再做同上测试
npm run check   # 术语 / 测试接缝 / ADR 编号 / 票状态的确定性检查
```

`npm run check` 是零依赖脚本（`scripts/check.mjs`），CI 也会跑它；`node --test` 保持纯测试命令不变。测试全部通过真实 HTTP 请求打到临时 SQLite 实例，不依赖浏览器、不需要额外安装；测试通过登录取得令牌，不绕过认证。脚手架见 `scripts/support.mjs`，评审判断项见 `CODING_STANDARDS.md`。

## 设计文档

- 术语表：`GLOSSARY.md`
- 架构决策：`docs/adr/`（以目录为准；边界放开见 ADR-0016）
- 规格说明：`.scratch/campus-errand/spec.md`
- 实现票：`.scratch/campus-errand/issues/`
- 演示剧本：`docs/DEMO.md`
- 答辩说明：`docs/PRESENTATION.md`
- 项目情况介绍：`docs/PROJECT_INTRO.md`
- 讲稿与问答卡：`docs/DEFENSE_SCRIPT.md`
- 交付自查：`docs/DELIVERY.md`
- 项目交接：`PROJECT_HANDOFF.md`

# 答辩调试分工与操作手册

> 老师要求每位组员都能独立调试接口、回答提问。本手册把全部 HTTP 接口分给四个人，每人一份「接口清单 + 调试步骤 + 预期结果 + 提问应答卡」。
>
> **姓名占位说明**：组长为**张俊杰**；另外三位组员姓名未提供，文中暂用「组员 B / C / D」，把这三处替换成实际姓名即可直接用于答辩。分工按接口模块划分，与 `git shortlog -sne` 的文件级分工口径保持一致。

---

## 0. 所有人必须先掌握的共同准备

### 0.1 启动服务

```bash
cd D:/校园跑腿系统
npm start
# 等价于：node src/main.js，默认 http://127.0.0.1:3000
```

确认服务活着：浏览器打开 `http://127.0.0.1:3000/`，或用 `curl.exe -s -o NUL -w "%{http_code}" http://127.0.0.1:3000/` 看到 `200`。

### 0.2 两种调试方式（都要求会）

| 方式 | 命令 | 特点 | 什么时候用 |
| --- | --- | --- | --- |
| **隔离脚本**（推荐先练） | `node scripts/debug.mjs auth`（或 `errands` / `wallet` / `ops`） | 临时数据库、自动清理，**不改 `data/errand.db`**；每步打印 HTTP 状态 | 考前练习、给老师看「我能复现」 |
| **真实服务 + curl** | 见各人章节 | 直接打 3000 端口，数据会真的改变 | 现场演示、排查联调问题 |

浏览器方式：登录后按 F12 → Network，普通接口看 Fetch/XHR 的状态码和 Response；AI 助手的 `/api/assistant/chat` 选 EventStream 看事件流。

### 0.3 预置账号

| 账号 | 口令 | 角色 | 用途 |
| --- | --- | --- | --- |
| `aaa` / `bbb` / `ccc` | `123` | 校园用户 | 发单、接单、钱包、评价 |
| `admin` | `admin` | 管理员 | 审批、仲裁、禁用账号、看纠纷 |

### 0.4 状态码口径（四个人统一背这套）

| 状态 | 含义 | 典型场景 |
| --- | --- | --- |
| 200 | 查询/操作成功 | 登录、查询列表、抢单 |
| 201 | 新建成功 | 注册、发单、提交充值、评价 |
| 400 | 参数不合规则 | 密码太短、金额非法、空备注、确认码错 |
| 401 | 没登录或令牌失效 | 没带 token、退出后、账号被禁用 |
| 403 | 身份/角色不对 | 校园用户调管理员接口、管理员发单、发单人抢自己的单 |
| 409 | 状态冲突/重复 | 重复注册、重复抢单、重复审批、非法流转 |
| 404 | 资源不存在 | 代取单 ID 不存在 |

**排错三步**：① 看 HTTP 状态码 → ② 看响应体 `errors` 数组 → ③ 看服务端终端日志 / 浏览器 Network。

### 0.5 取令牌（所有 curl 的第一步）

```powershell
$login = curl.exe -s -X POST http://127.0.0.1:3000/api/auth/login `
  -H "Content-Type: application/json" `
  -d '{"campusEmail":"aaa","password":"123"}' | ConvertFrom-Json
$token = $login.token
```

之后所有需要登录的接口都带 `-H "Authorization: Bearer $token"`。

---

## 1. 四人接口总分配

| 负责人 | 模块 | 负责接口 | 主要文件 |
| --- | --- | --- | --- |
| **张俊杰（组长）** | 认证与会话 + 全局排错 | `POST /api/auth/register`、`POST /api/auth/login`、`GET /api/auth/me`、`POST /api/auth/logout` | `src/auth.js`、`src/users.js`、`src/server.js` 认证段、`public/app.js` 登录注册流程 |
| **组员 B（待填）** | 代取单主流程 | `POST /api/errands`、`GET /api/errands`、`POST /api/errands/:id/{claim,advance,complete,cancel,dispute}` | `src/errands.js`、`src/domain/states.js`、`src/messages.js`、`public/views/hall.js`、`public/views/mine.js` |
| **组员 C（待填）** | 钱包资金 + 评价 | `GET /api/wallet`、`GET /api/wallet/entries`、`POST/GET /api/topups`、`POST /api/topups/:id/review`、`GET /api/reviews`、`POST /api/errands/:id/reviews` | `src/wallet.js`、`src/reviews.js`、`public/views/wallet.js`、`public/views/approval.js`、`public/views/reviews.js` |
| **组员 D（待填）** | 用户治理 + 消息 + AI 助手 | `GET/POST /api/users`、`POST /api/users/:id/disable`、`GET /api/messages`、`GET /api/disputes`、`POST /api/disputes/:id/resolve`、`GET /api/assistant/tools`、`GET /api/assistant/status`、`POST /api/assistant/chat` | `src/server.js` 管理段、`src/agent/*`、`src/mcp/*`、`public/views/assistant.js`、`public/views/admin.js`、`public/views/messages.js` |

> 组长除自己的接口外，还要会 `npm run check` / `node --test` / `npm run demo` 三条全局验证命令，并能在别人卡住时判断是 401、403 还是 409。

---

## 2. 张俊杰（组长）：认证与会话

### 2.1 调试步骤

**第一步：隔离脚本（安全，不碰真实数据）**

```bash
node scripts/debug.mjs auth
```

预期：登录 200、`me` 带令牌 200 / 不带令牌 401、注册 201、重复注册 409、`admin` 保留名 400、退出 200、退出后旧令牌 401。

**第二步：真实服务 curl**

```powershell
# 登录（公开接口，不用 token）
curl.exe -s -X POST http://127.0.0.1:3000/api/auth/login `
  -H "Content-Type: application/json" -d '{"campusEmail":"aaa","password":"123"}'

# 当前身份（带 token）
curl.exe -s http://127.0.0.1:3000/api/auth/me -H "Authorization: Bearer $token"

# 不带 token → 401
curl.exe -s -i http://127.0.0.1:3000/api/auth/me

# 公开注册普通用户
curl.exe -s -X POST http://127.0.0.1:3000/api/auth/register `
  -H "Content-Type: application/json" `
  -d '{"account":"newuser","password":"pass123","confirmPassword":"pass123"}'

# 重复注册 → 409；注册 admin → 400
# 退出登录 → 200，之后旧 token 调 me → 401
```

### 2.2 老师提问应答卡

| 老师可能问 | 应答要点 |
| --- | --- |
| 管理员账号怎么保证唯一？ | 注册接口固定创建「校园用户」角色，客户端传 `role` 也不认；`admin` / `administrator` / `root` / `管理员` 是保留名直接 400；已有账号重复注册 409。管理员只在预置数据里有一个。 |
| 401 和 403 区别？ | 401 是「没登录或令牌失效」——没带 token、退出后、账号被禁用；403 是「登录了但身份不对」——校园用户访问管理员接口、管理员发单、发单人抢自己的单。 |
| token 怎么传、存哪？ | 登录响应返回 token，前端存 `localStorage`，之后用 `Authorization: Bearer <token>` 请求头；服务端用 `userForToken` 查会话。 |
| 为什么注册完自动进系统？ | 前端 `signInAndEnter` 被登录和注册复用，注册成功后用同一账号密码走登录流程，不需要用户再点一次。 |
| 退出后旧令牌还能用吗？ | 不能。`logout` 删除服务端会话，同一令牌再调 `me` 返回 401。 |
| 全局怎么验证没改坏？ | 三条命令：`npm run check`（术语/编号/票状态）、`node --test`（178 个测试）、`npm run demo`（四个业务场景）。 |

---

## 3. 组员 B：代取单主流程

### 3.1 调试步骤

```bash
node scripts/debug.mjs errands
```

**真实服务 curl（按业务顺序打）**

```powershell
# 1. 发单（aaa，201，返回 id 与状态）
curl.exe -s -X POST http://127.0.0.1:3000/api/errands `
  -H "Authorization: Bearer $token" -H "Content-Type: application/json" `
  -d '{"pickupPoint":"校内快递驿站 A","deliveryPoint":"3 号宿舍楼下","pickupCode":"8-3-2041","shelfNo":"B12-07","recipientName":"张三","reward":3}'

# 2. 三个视图（用 bbb 的 token 看大厅和接单 tab）
curl.exe -s "http://127.0.0.1:3000/api/errands?view=hall" -H "Authorization: Bearer $token2"
curl.exe -s "http://127.0.0.1:3000/api/errands?view=mine" -H "Authorization: Bearer $token"
curl.exe -s "http://127.0.0.1:3000/api/errands?view=assigned" -H "Authorization: Bearer $token2"

# 3. bbb 抢单 → 200；ccc 抢同一条 → 409
curl.exe -s -X POST http://127.0.0.1:3000/api/errands/1/claim -H "Authorization: Bearer $token2"

# 4. 接单人推进状态到「已取件」「已送达」
curl.exe -s -X POST http://127.0.0.1:3000/api/errands/1/advance `
  -H "Authorization: Bearer $token2" -H "Content-Type: application/json" `
  -d '{"toState":"已送达"}'

# 5. 发单 tab 拿到六位送达确认码，接单人输错 → 400，输对 → 200
curl.exe -s -X POST http://127.0.0.1:3000/api/errands/1/complete `
  -H "Authorization: Bearer $token2" -H "Content-Type: application/json" `
  -d '{"code":"123456"}'

# 6. 待接单可取消（200）；接单后取消 → 409；纠纷提请 → 403/200
```

### 3.2 预期与易错点

- 大厅只返回 `id / status / pickupPoint / deliveryPoint / reward / createdAt`，**没有**取件码、货架号、收件人、送达确认码。
- 状态链：`待接单 → 已接单 → 已取件 → 已送达 → 已完成`。
- 抢单冲突 409、非接单人推进 403、非当事人提请纠纷 403、接单后取消 409。

### 3.3 老师提问应答卡

| 老师可能问 | 应答要点 |
| --- | --- |
| 大厅为什么不暴露取件信息？ | 服务端按视图白名单投影，`listErrands(HALL)` 只返回摘要字段，不是前端隐藏；用 curl 直接打接口也拿不到，测试里也断言了敏感字段不存在。 |
| 两个人同时抢单怎么办？ | 抢单接口先查当前状态并使用事务，已被接单返回 409「该代取单已被接单」；不是靠前端禁用按钮。 |
| 完成为什么需要送达确认码？ | 六位码只在发单 tab 显示，接单人线下拿到后回填；输错返回 400 且状态不变，防止虚假完成。 |
| 取消和仲裁有什么区别？ | 待接单阶段发单人可自行取消并退回冻结报酬；一旦被接单，取消返回 409，只能提请纠纷由管理员仲裁收场。 |
| 状态改了钱包会跟着变吗？ | 会。发布冻结报酬、完成划转给接单人、取消或仲裁退回，钱包流水逐笔留痕。 |
| 消息留痕在哪看？ | `GET /api/messages`，每次状态变化都写入当前当事人可见的站内消息；按代取单分组可按时间正序回看。 |

---

## 4. 组员 C：钱包、充值与评价

### 4.1 调试步骤

```bash
node scripts/debug.mjs wallet
```

**真实服务 curl**

```powershell
# 1. 钱包与流水
curl.exe -s http://127.0.0.1:3000/api/wallet -H "Authorization: Bearer $token"
curl.exe -s http://127.0.0.1:3000/api/wallet/entries -H "Authorization: Bearer $token"

# 2. 校园用户提交充值申请 → 201
curl.exe -s -X POST http://127.0.0.1:3000/api/topups `
  -H "Authorization: Bearer $token" -H "Content-Type: application/json" `
  -d '{"amount":20}'

# 3. 管理员用 admin token 批准 → 200；重复审批 → 409
curl.exe -s -X POST http://127.0.0.1:3000/api/topups/1/review `
  -H "Authorization: Bearer $adminToken" -H "Content-Type: application/json" `
  -d '{"outcome":"已批准","note":"调试审批"}'

# 4. 再看余额应增加；管理员自己提交充值 → 403
# 5. 已完成的代取单评价 → 201；重复评价 → 409
curl.exe -s -X POST http://127.0.0.1:3000/api/errands/1/reviews `
  -H "Authorization: Bearer $token" -H "Content-Type: application/json" `
  -d '{"stars":5,"comment":"交付顺利"}'
curl.exe -s http://127.0.0.1:3000/api/reviews -H "Authorization: Bearer $token"
```

### 4.2 老师提问应答卡

| 老师可能问 | 应答要点 |
| --- | --- |
| 充值为什么不是直接加钱？ | 流程是「校园用户提交申请 → 管理员审批 → 入账并写流水」。每笔申请只能审批一次，重复审批返回 409，金额和备注都有校验，审批留痕可追溯。 |
| 冻结金额和余额什么关系？ | 发单时从余额冻结报酬，完成时划转给接单人，取消/仲裁时退回；`GET /api/wallet` 同时返回 balance 和 frozen，可以对账。 |
| 管理员能发单或充值吗？ | 不能，返回 403「管理员不参与正常代取流程」，避免出现既当裁判又当运动员的情况。 |
| 评价会影响接单资格吗？ | 不会，星级和文字只用于展示；一单一方只能评价一次，不能评价自己，未完成的单不能评价。 |
| 流水记录了什么？ | 冻结、划转、退回、充值四类变动逐笔留痕，含金额、时间、关联代取单和备注，可在钱包界面核对。 |
| 金额怎么保证不出错？ | 金额走 `number` 校验与步长 0.01，资金变动在事务内同时更新钱包和写流水，失败会回滚。 |

---

## 5. 组员 D：用户治理、消息与 AI 助手

### 5.1 调试步骤

```bash
node scripts/debug.mjs ops
```

**真实服务 curl**

```powershell
# 1. 用户名单 / 消息 / 纠纷视图的权限边界
curl.exe -s http://127.0.0.1:3000/api/users -H "Authorization: Bearer $token"
curl.exe -s http://127.0.0.1:3000/api/messages -H "Authorization: Bearer $token"
curl.exe -s -i http://127.0.0.1:3000/api/disputes -H "Authorization: Bearer $token"   # 校园用户 → 403
curl.exe -s http://127.0.0.1:3000/api/disputes -H "Authorization: Bearer $adminToken"

# 2. 仲裁必须填备注；空备注 400，带备注 200
curl.exe -s -X POST http://127.0.0.1:3000/api/disputes/1/resolve `
  -H "Authorization: Bearer $adminToken" -H "Content-Type: application/json" `
  -d '{"outcome":"已完成","note":"确认已送达但确认码遗失"}'

# 3. 禁用账号 → 200，之后该账号发单 → 401
curl.exe -s -X POST http://127.0.0.1:3000/api/users/3/disable -H "Authorization: Bearer $adminToken"

# 4. AI 助手接口
curl.exe -s http://127.0.0.1:3000/api/assistant/tools -H "Authorization: Bearer $token"
curl.exe -s http://127.0.0.1:3000/api/assistant/status -H "Authorization: Bearer $token"
curl.exe -s -N -X POST http://127.0.0.1:3000/api/assistant/chat `
  -H "Authorization: Bearer $token" -H "Content-Type: application/json" `
  -d '{"message":"我兜里还有多少钱啊","history":[]}'
```

### 5.2 AI 助手要看的事件链

```
thought → tool_call → tool_result → reflect → delta → done
```

`tools` 接口返回 14 个 MCP 工具；`status` 返回引擎模式（默认 `offline`）与协议 `MCP / JSON-RPC 2.0`。

### 5.3 老师提问应答卡

| 老师可能问 | 应答要点 |
| --- | --- |
| AI 助手怎么拿到真实数据？ | 不靠编造。Agent 规划出工具调用后，用标准 JSON-RPC `tools/call` 请求交给 MCP 服务执行，结果再回灌生成回答；所有工具按当前登录身份过滤数据。 |
| 为什么换个说法也能听懂？ | 意图规划用多线索加权打分和指代消解，不是单个关键词匹配；分数不够会反问澄清，完全无关的问题会说明能力边界，不硬猜。 |
| 聊天记录会保存吗？ | 不落库，只存在当前页面内存中，切换账号或刷新即重置；服务端 `chat` 只接收本次会话的 history 作为上下文。 |
| SSE 事件顺序能说清吗？ | `thought`（思考）→ `tool_call`（调用）→ `tool_result`（结果）→ `reflect`（反思）→ `delta`（流式回答）→ `done`（结束），浏览器 Network 的 EventStream 可以直接看到。 |
| 离线和真实大模型怎么切换？ | `.env` 里 `LLM_MODE=offline` 默认零配置；改成 `openai` 填 API Key 即走兼容接口，Agent 和 MCP 链路不用动。 |
| 纠纷仲裁有什么约束？ | 只有管理员能看纠纷视图和仲裁；空备注 400；仲裁后该单离开纠纷视图，结果写入代取单备注和钱包流水。 |
| 禁用账号后会发生什么？ | 服务端令牌失效，该账号发单、抢单都返回 401，前端也会提示已禁用。 |

---

## 6. 现场演示分工顺序（建议 8 分钟）

1. **张俊杰**：打开首页 → 登录 `aaa` → 演示 `me` 与 401/403 口径 → 一句话介绍全局三条验证命令。
2. **组员 B**：发单 → 大厅脱敏 → `bbb` 抢单 → 推进到已送达 → 输错确认码 400 → 输对完成。
3. **组员 C**：展示发单冻结与完成划转 → `aaa` 充值申请 → `admin` 审批 → 余额变化 → 双向评价。
4. **组员 D**：`admin` 看纠纷与禁用账号 → 切回 `aaa` 打开 AI 助手 → 用口语问句演示 SSE 事件链。

> 演示前把所有账号数据恢复初始状态；或者直接用 `node scripts/debug.mjs <角色>` 在独立数据库里演示，绝不破坏 `data/errand.db`。

---

## 7. 现场应急速查

| 现象 | 先查什么 |
| --- | --- |
| 接口全 401 | 令牌是否过期/退出过；重新登录拿新 token |
| 管理员接口 403 | 是不是用了 `aaa` 的 token；换 `admin` |
| 抢单 409 | 该单已被接单，换一条待接单 |
| 完成 400 | 送达确认码输错，去发单 tab 重新取码 |
| 充值审批 409 | 该申请已审批过，换一条新申请 |
| 空备注仲裁 400 | 备注必填，写清楚仲裁依据 |
| AI 助手没反应 | 看 `/api/assistant/status` 的 mode 与 `/api/assistant/chat` 的 EventStream |
| 页面白屏 | 看浏览器 Console 与 Network，确认 `/style.css`、`/app.js` 返回 200 |

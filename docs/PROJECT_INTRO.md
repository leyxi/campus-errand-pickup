# 校园跑腿代取系统 · 项目情况介绍

> 对应期末大作业提交材料中的「项目情况介绍，包括功能模块、分工等等」。本文只写仓库里能核查的事实与决策依据；**成员姓名、学号、分工认领、AI 参与中「本人判断」的部分是占位，必须由小组按实际情况填写后再提交**。评分判据与材料清单见 `docs/DELIVERY.md`，汇报口径见 `docs/DEFENSE_SCRIPT.md`。

## 一、题目与一句话定位

| 项 | 内容 |
| --- | --- |
| 中文题目 | 校园跑腿代取系统 |
| 英文题目 | Campus Errand Pickup Service |
| 课程 | 期末大作业（小组模式；作品 75 分 + 现场答辩 25 分） |
| 仓库 | `https://gitee.com/z-y-t-f/campus-errand-pickup.git`（主，默认分支 `main`；GitHub 镜像 `git@github.com:leyxi/campus-errand-pickup.git`，提交前确认链接可访问） |
| 运行要求 | Node.js **22.5+**；零 npm 依赖，克隆后不需要 `npm install` |
| 交付形态 | 本地可跑的全栈 Web 原型，现场真实运行，不上线 |

**一句话说清「给谁解决什么问题」**：在校学生有一件快递放在校内取件点、自己不方便取，另一位校园用户愿意顺路代取；系统把「谁去取、取哪一件、送到哪里、怎么算送达」写成一条可核查的闭环，并让每次状态变化都留下站内消息。

定位是**课程设计 / 毕设原型**：本地演示一条完整闭环并留痕，不是要上线运营、承担真实交易与责任认定的服务。刻意不做的部分属于边界，不是未完成（依据见 ADR-0001，复审结论见 ADR-0014）。

## 二、完成度

- **五项材料齐备**：需求文档（`.scratch/campus-errand/spec.md` 与 42 条用户故事）、技术规范（同文件 Implementation / Testing Decisions 与 `docs/adr/` 的决策记录）、代码仓库（`src/`、`public/`、`scripts/`、`test/`）、测试说明（`CODING_STANDARDS.md`、`docs/DEMO.md`）、安全说明（`docs/PRESENTATION.md` 的「安全合规」口径与本节第六部分）。
- **主干闭环可用**：发单 → 抢单（唯一胜者）→ 已取件 → 已送达 → 交付六位送达确认码 → 已完成；另有待接单取消、提请纠纷与管理员仲裁、账号禁用、输错送达确认码重试等异常出口。
- **实现票全部完成**：票号与状态以 `.scratch/campus-errand/issues/` 目录为准，票文件顶部均为 `Status: done`。
- **演示与回归**：`npm run demo` 自起内存服务跑四个场景并逐行打印 HTTP 状态与留痕；`npm test` 先跑 `npm run check` 再跑 178 条回归测试；CI（`.github/workflows/check.yml`）执行同样两步。
- **刻意不做**（答辩高频提问）：真实支付与结算、真实登录、自动超时与补偿、评价与信用分、系统派单、代买 / 跨校区 / 预约时段 / 多件、图片上传 / 聊天 / 推送 / 搜索、公网部署。逐项理由见 `docs/PRESENTATION.md` 的「为什么不做这些」，定位复审见 ADR-0014。

## 三、功能模块

先登录再进入界面；页面由左侧导航切换九个独立界面，一次只显示一个；当前身份、钱包余额、刷新、退出与操作反馈在顶部常驻，当前界面写入 URL hash，刷新后不丢位置（ADR-0015、ADR-0016）。

| 界面 | 主要能力 | 代码位置 | 现场可核查 |
| --- | --- | --- | --- |
| 待接单大厅 | 按发布时间倒序展示待接单摘要、抢单；响应只含六个摘要字段，不含取件信息与送达确认码 | `public/views/hall.js`、`src/server.js`、`src/contract.js` | `docs/DEMO.md` 场景 A 第 2–4 步 |
| 发布代取单 | 填写校内取件点、校内交付点、取件信息（取件码 / 货架号 / 收件人姓名）与报酬数字；一单一件 | `public/index.html`、`public/app.js`、`src/errands.js` | 场景 A 第 1 步 |
| 我的代取单 | 发单 / 接单双 tab；发单 tab 可见送达确认码与仲裁备注，接单 tab 可推进状态、录入送达确认码、提请纠纷 | `public/views/mine.js`、`src/errands.js` | 场景 A 第 5–9 步；场景 B、C |
| 站内消息 | 按身份隔离的状态变化留痕，另有「按代取单回看」的折叠时间线 | `public/views/messages.js`、`src/messages.js` | 场景 A 第 10 步 |
| 评价 | 已完成代取单双方各评一次，星级 1–5 与文字，区分「我发出 / 我收到」，只展示 | `public/views/reviews.js`、`src/reviews.js` | 场景 D 第 5–6 步 |
| 账号注册 | 登录页蓝色入口；账号、密码、确认密码三项校验，注册即普通校园用户，管理员账号唯一且保留 | `public/index.html`、`public/app.js`、`src/users.js` | `docs/DEMO.md`「其它异常出口」 |
| 虚拟钱包 | 显示余额、冻结金额与钱包流水；提交充值申请并查看审批结果 | `public/views/wallet.js`、`src/wallet.js` | 场景 D 第 1、4 步 |
| 充值审批 | 仅管理员可见；批准或拒绝充值申请并留备注，批准才入账、每笔只能审批一次 | `public/views/approval.js`、`src/wallet.js` | 场景 D 第 2–3 步 |
| 管理员 | 仅管理员可见；纠纷列表（只列已提请且未收场）、置为已取消 / 强制完成 + 必填备注、禁用账号 | `public/views/admin.js`、`src/server.js` | 场景 C 第 3–7 步 |

支撑模块：`public/ui.js` 负责通用渲染，`public/app.js` 负责身份状态、HTTP 动作与刷新调度；`src/domain/states.js` 定义六状态与合法流转；`src/db.js` 定义八张表与预置身份；`src/agent/` 与 `src/mcp/` 实现 AI 助手；静态资源走 `src/server.js` 的显式白名单，不开放目录遍历。

## 四、技术与数据

| 选择 | 说明 | 依据 |
| --- | --- | --- |
| Node 22 `node:http` + `node:sqlite` + 原生 ES Modules | 零第三方依赖、克隆即跑；无框架、无构建步骤 | ADR-0005 |
| 八张表 | 前三张 `campus_user`、`errand_order`、`message` 之外，还有 `session`、`wallet_account`、`topup_request`、`wallet_entry`、`review` | `src/db.js`、ADR-0011、ADR-0016 |
| 账号密码认证 | scrypt 加盐哈希 + 数据库会话令牌；退出删令牌，禁用账号后旧令牌失效 | `src/auth.js`、ADR-0016 |
| 金额同事务 | 冻结、划转、退回与状态更新在同一 SQLite 事务内完成，失败整体回滚 | `src/errands.js`、`src/wallet.js` |
| 六状态单向流转 | 待接单 → 已接单 → 已取件 → 已送达 → 已完成；待接单可取消到终态「已取消」；接单之后的异常先提请纠纷再由管理员收场 | ADR-0004、ADR-0012 |
| 两阶段凭证 | 发单人提供的取件信息（抢到单后才可见）＋ 服务端生成、只在发单 tab 可见的六位送达确认码 | ADR-0002、ADR-0010 |
| 抢单唯一性 | 服务端带状态条件的单条 UPDATE 以受影响行数判定胜者，不用先查后写 | ADR-0009 |
| 唯一测试接缝 | 全部测试通过真实 HTTP 请求打到临时 SQLite 实例，只断言外部可观察行为，不测页面渲染 | `spec.md` Testing Decisions |
| 术语与护栏 | `GLOSSARY.md` 统一用词；`scripts/check.mjs` 机械检查术语、测试接缝、ADR 编号、票状态 | `CODING_STANDARDS.md` |

报酬在虚拟钱包内冻结、划转与退回并逐笔留下钱包流水，但不接真实支付；纠纷不另建表，用两列承载。

## 五、如何运行与验证

| 目的 | 命令 | 期望 |
| --- | --- | --- |
| 启动 | `npm start` | `http://127.0.0.1:3000`；数据写 `data/errand.db`（已被 git 忽略） |
| 干净状态重来 | `ERRAND_DB=:memory: npm start` | 内存数据库，退出即清空 |
| 一键演示 | `npm run demo` | 场景 A / B / C / D 全部 `[OK]`，逐行打印 HTTP 状态、钱包余额与留痕，退出码 0 |
| 静态检查 | `npm run check` | 术语 / 接缝 / ADR / 票状态一致 |
| 回归测试 | `npm test` | 先 check 再 `node --test`，全部通过；原始输出需随 zip 附上 |

手工点击剧本、异常出口与验收清单见 `docs/DEMO.md`；现场 8 分钟演示的分镜见 `docs/DEFENSE_SCRIPT.md`。

## 六、安全与合规

- 无第三方密钥：口令用 `node:crypto` 的 scrypt 随机盐哈希存储，登录签发随机会话令牌并存 `session` 表；退出即删令牌，禁用账号后旧令牌立即失效。没有硬编码密钥或 token（ADR-0016）。
- 零第三方依赖：只用 Node 内置能力；`docs/adr/` 与 `GLOSSARY.md` 记录决策来源与术语来源，不存在来源不明的依赖或技能。
- 演示数据脱敏：预置身份是「校园用户 U1 / U2 / U3」与「管理员」，登录账号为 `aaa` / `bbb` / `ccc` / `admin`，学号为虚构样例（`src/db.js` 的 `SEED_USERS`），不含真实姓名与学号。
- 凭证可见范围由服务端投影层按视图白名单控制：待接单大厅与接单 tab 拿不到送达确认码，取件信息只对当事双方可见。
- 运行期数据库文件不入库（`.gitignore`）；`.env`、私钥类文件也在忽略规则内。

## 七、团队分工与 Git 协作

> **如实填写，不要照抄占位。** 课程说明写的是小组模式（单人成队需申请），且判据要求「分工写到文件级且与 `git shortlog` 一致」。逐票提交、分支统一为 `main`；截至 2026-12-01，本仓库 `git shortlog -sne` 的作者构成与提交数请以现场命令输出为准，**提交前请重新执行 `git shortlog -sne` 并按实际小组情况填写下表**。若确为单人成队，请按课程要求先申请，并在本表写明，不要编造零提交的成员。

| 成员（占位） | 认领文件 / 目录（文件级） | 对应票 | 可核对的提交 |
| --- | --- | --- | --- |
| 成员 1（待填） | 待填，例如 `src/errands.js`、`test/*.test.js` | 待填 | 待填 |
| 成员 2（待填） | 待填 | 待填 | 待填 |
| 成员 3（待填） | 待填 | 待填 | 待填 |
| 成员 4（待填） | 待填 | 待填 | 待填 |

- 分支策略：单一主干 `main`，逐票提交，提交信息写明票号与改动内容；不压缩成一条 `update`。
- 需求、决策与代码同仓版本化：`spec.md`、`docs/adr/`、实现票都是评审可当场打开的依据。
- 提交过程与提交信息以 `git log --oneline` 为准，本文件不手写会过期的节点列表。

## 八、AI 参与说明

> 本节是**待本人核对的口径模板**，不要原样照读；判据要求能说清「哪些由 AI 生成、哪些由本人改写与判断」，并至少举出一个「把它拉回来」的实例及判据。

- **AI 生成的部分**：需求文档与规格的草稿、ADR 与实现票的初稿、代码与测试的主体实现（含票 17–20 的登录、钱包、金额流转与互评）、演示脚本、答辩 PPT 与本文等交付文档的文字组织。
- **需本人填写的部分**：最终采纳了哪些改写、哪些判断由本人做出、本小组实际如何分工、下面每个实例当时由谁发现与如何决定。**这些不能由 AI 代填或编造。**
- **仓库内可核查的「拉回来」实例**（汇报前按 `git log` 与对应提交核对，选择与本人实际参与相符的一条）：
  1. 一键演示脚本最初在异常路径没有 `finally` 关闭服务、失败也可能以 0 退出 → 审查后重写 `scripts/demo.mjs`；判据是「异常时非零退出且服务一定关闭」，可用人为制造失败复现。
  2. 早期测试从实现模块导入常量、断言页面 HTML 文案，越出了「唯一测试接缝是 HTTP API」 → 审查后改为「必需字段存在 + 敏感字段不存在」，并把规则写进 `scripts/check.mjs`；判据是 `npm run check` 能机械拦截同类回退。
  3. 旧 ADR 中被后续票细化的句子没有显式声明 → 新增 ADR-0014 逐份对照，声明两处旧句失效而**不改旧 ADR 原文**；判据是「历史记录完整保留 + 新读法有单一出处」。

问答时的展开口径与当场定位路径见 `docs/DEFENSE_SCRIPT.md` 与 `docs/PRESENTATION.md`。

## 九、提交材料

课程要求的清单与逐项自查见 `docs/DELIVERY.md`：四份实验、按规则命名的 zip（含完整项目文件夹）、可访问的 git 链接、汇报 PPT、本「项目情况介绍」。zip 内另需附 `npm test` 的原始输出，不接受只写「已测试通过」。

## 关联文档

- 术语表：`GLOSSARY.md`
- 规格说明：`.scratch/campus-errand/spec.md`
- 架构决策：`docs/adr/`（以目录为准）
- 实现票：`.scratch/campus-errand/issues/`（以目录为准）
- 演示剧本：`docs/DEMO.md`
- 答辩说明：`docs/PRESENTATION.md`
- 讲稿与问答卡：`docs/DEFENSE_SCRIPT.md`
- 交付自查：`docs/DELIVERY.md`
- 项目交接：`PROJECT_HANDOFF.md`

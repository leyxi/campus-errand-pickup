# 校园跑腿代取系统 (Campus Errand Pickup Service)

一个面向校园场景的跑腿代取服务系统。课程设计 / 毕设原型：本地演示一条完整闭环，不上线、不接真实支付。

## 项目状态

实现票已全部完成（票文件顶部 `Status: done`），设计与实现均已收口。票号、进度与验收清单以 `.scratch/campus-errand/issues/` 目录为准。

## 零安装启动

需要 Node.js **22.5+**。项目只用 Node 内置能力（`node:http`、`node:sqlite`、原生 ES Modules），**没有 npm 依赖**，克隆后不需要 `npm install`：

```bash
git clone git@github.com:leyxi/campus-errand-pickup.git
cd campus-errand-pickup
npm start              # 启动本地服务，默认 http://127.0.0.1:3000
npm run demo           # 一键演示：自起内存服务跑完整条链路并打印留痕
```

`npm start` 等价于 `node src/main.js`。数据写入 `data/errand.db`（运行期文件，已被 git 忽略）；首次启动会自动建表并预置三个校园用户与一个管理员。可用 `PORT` 改端口、用 `ERRAND_DB` 改数据库路径，例如 `PORT=8080 ERRAND_DB=:memory: npm start` 可在内存里跑一次干净的演示。

首次启动会打印一条 `ExperimentalWarning: SQLite is an experimental feature`，这是 Node 22 内置 `node:sqlite` 的预期行为，不影响功能。

## 回归测试

```bash
node --test     # 直接跑，一条命令跑完全部领域规则回归测试
npm test        # 先跑 npm run check 再做同上测试
npm run check   # 术语 / 测试接缝 / ADR 编号 / 票状态的确定性检查
```

`npm run check` 是零依赖脚本（`scripts/check.mjs`），CI 也会跑它；`node --test` 保持纯测试命令不变。测试全部通过真实 HTTP 请求打到临时 SQLite 实例，不依赖浏览器、不需要额外安装；测试脚手架见 `test/`，评审判断项见 `CODING_STANDARDS.md`。

## 如何演示

想先看一遍结果，直接跑 `npm run demo`：它自起一个内存数据库的服务，按三个场景走完整条链路，逐行打印每步 HTTP 状态、送达确认码、站内消息与仲裁备注，结束自动关闭，不需要先 `npm start`，也不会写 `data/errand.db`；任一步不符预期会以非零码退出。

页面用左侧导航切换六个独立界面（待接单大厅、发布代取单、我的代取单、站内消息、新建账号、管理员），身份切换、刷新与操作反馈在顶部常驻；当前界面写入 URL hash，刷新后不丢失位置。完整的点击剧本、异常出口与验收清单见 [`docs/DEMO.md`](docs/DEMO.md)。核心链路是

> U1 发单 → U2 抢单（U3 抢同一条失败）→ 已取件 → 已送达 → U1 交出送达确认码 → U2 输码完成

另外包含一次待接单取消、一次提请纠纷与管理员仲裁、账号禁用，以及输错送达确认码后的重试。

## 设计文档

- 术语表：`GLOSSARY.md`
- 架构决策：`docs/adr/`（以目录为准）
- 规格说明：`.scratch/campus-errand/spec.md`
- 实现票：`.scratch/campus-errand/issues/`
- 演示剧本：`docs/DEMO.md`
- 答辩说明：`docs/PRESENTATION.md`
- 项目情况介绍：`docs/PROJECT_INTRO.md`
- 讲稿与问答卡：`docs/DEFENSE_SCRIPT.md`
- 交付自查：`docs/DELIVERY.md`
- 项目交接：`PROJECT_HANDOFF.md`

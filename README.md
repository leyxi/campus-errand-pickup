# 校园跑腿代取系统 (Campus Errand Pickup Service)

一个面向校园场景的跑腿代取服务系统。

## 项目状态

设计阶段已收口，实现按 `.scratch/campus-errand/issues/` 里的票逐步推进。当前已完成 01（契约冻结与最小闭环）、02（演示用身份切换）、03（完整发布与待接单大厅摘要）、04（站内消息）、05（抢单与状态推进）、06（送达确认码与完成）、07（取消与管理员纠纷仲裁）。下一张是 08（演示剧本与全量回归收口）。

## 快速开始

需要 Node.js 22.5+，无需安装任何依赖：

```bash
npm start        # 启动本地服务，默认 http://127.0.0.1:3000
npm test         # 跑领域规则回归测试（node --test）
```

启动后打开首页即可发布代取单，并在「待接单大厅」与「我的代取单 · 发单」看到它。数据存于 `data/errand.db`，该文件已被 git 忽略。可用 `PORT` 与 `ERRAND_DB` 环境变量改端口和数据库路径。

首次启动会打印一条 `ExperimentalWarning: SQLite is an experimental feature`，这是 Node 22 内置 `node:sqlite` 的预期行为，不影响功能。

## 设计文档

- 术语表：`GLOSSARY.md`
- 架构决策：`docs/adr/`
- 规格说明：`.scratch/campus-errand/spec.md`
- 实现票：`.scratch/campus-errand/issues/`
- 项目交接：`PROJECT_HANDOFF.md`

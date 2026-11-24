# 项目交接：校园跑腿代取系统

## 身份

- 中文名：校园跑腿代取系统
- 英文名：Campus Errand Pickup Service
- 本地路径：`G:/workbuddy/campus-errand-pickup/`
- GitHub 仓库：`git@github.com:leyxi/campus-errand-pickup.git`
- 默认分支：`main`

## 当前状态（截至 2026-11-24 16:00）

设计阶段已收口并提交推送，实现按票推进中。主要提交：`73cd79c` 骨架 → `c346930` 交接文档 → `0f84207` 术语 / ADR / 规格 / 实现票（最新状态以 `git log` 为准）。

已完成（设计层）：
- `GLOSSARY.md`：11 个规范术语，代码与文档统一用词
- `docs/adr/0001-0011`：定位、角色模型、范围、状态机、技术栈、不做清单、已确认的刻意偏离、发单 tab 形状演进、流转端点、送达确认码形状、取消与纠纷仲裁
- `.scratch/campus-errand/spec.md`：问题陈述、42 条用户故事、实现决策、测试决策、范围外清单
- `.scratch/campus-errand/issues/01-08`：垂直切片票，一票一文件，`Blocked by:` 记依赖
- `.gitignore`：忽略运行期 SQLite 文件

已定案（不再是待决策项）：
- 定位：课程设计/毕设原型，本地演示一条完整闭环，不上线、不接真实支付
- 范围：校内快递单件代取，一单一件；不做代买、跨校区、预约时段
- 技术栈：Node 22 `node:http` + `node:sqlite` + 原生 ES Modules，**零 npm 依赖**
- 流程：五状态 + 抢单 + 两阶段凭证；异常收敛为管理员人工仲裁

进行中：
- 01（契约冻结与最小闭环）、02（演示用身份切换）、03（完整发布与待接单大厅摘要）、04（站内消息）、05（抢单与状态推进）、06（送达确认码与完成）、07（取消与管理员纠纷仲裁）已完成；当前前沿为 08（演示剧本与全量回归收口）。
- 票文件顶部 `Status:` 记录完成状态（`done` / `ready-for-agent`），按此计算前沿。

## 开发环境（已配置，无需重做）

- git：`2.55.0.windows.3`，全局身份 `leyxi` / `2253794455@qq.com`
- Node：`v22.22.2`，npm `10.9.7`；`node:sqlite` 实测无需 flag 即可用（仅打印 `ExperimentalWarning`，属预期）
- GitHub 认证：ed25519 SSH key，走 `ssh.github.com:443`（避开 22 端口被封）
- `~/.ssh/config` 已配置 443 转发，认证已验证通过
- `gh` CLI 未安装，也不需要（仓库在网页创建）

## 网络注意事项

国内访问 `ssh.github.com:443` 偶发 `Connection reset`。遇到时给 git 加 SSH 保活参数重试：

```bash
GIT_SSH_COMMAND="ssh -o ServerAliveInterval=30 -o ConnectTimeout=20" git push
```

另注：`raw.githubusercontent.com` 用 `curl` / PowerShell `Invoke-WebRequest` 直连会 TLS 握手失败；拉上游文件走服务端抓取或 git（SSH 443）。

## 新会话如何接手

1. 打开工作区 `G:/workbuddy`（不是子目录），这样能读到 `AGENTS.md` 和 `.workbuddy/memory/`。
2. 告诉新助手：「继续校园跑腿代取系统项目，先读 `G:/workbuddy/campus-errand-pickup/PROJECT_HANDOFF.md`」。
3. **设计已定案，不要重新拷问需求**。先读 `GLOSSARY.md`、`docs/adr/`、`.scratch/campus-errand/spec.md`，再看 `issues/` 里 `Status: ready-for-agent` 且 `Blocked by` 已完成的票。
4. 实现票用 `/implement`，完成后跑 `/code-review`；`/implement` 会提交到当前分支但**不会 push**，需要单独推送。

## 关联文档

- 术语表：`campus-errand-pickup/GLOSSARY.md`
- 架构决策：`campus-errand-pickup/docs/adr/`
- 规格说明：`campus-errand-pickup/.scratch/campus-errand/spec.md`
- 实现票：`campus-errand-pickup/.scratch/campus-errand/issues/`
- 工作区配置：`G:/workbuddy/AGENTS.md`、`G:/workbuddy/docs/agents/`
- 历史决策日志：`G:/workbuddy/.workbuddy/memory/2026-11-24.md`
- （另一个独立项目「数独」的票在 `G:/workbuddy/docs/TICKETS.md`，与本项目无关）

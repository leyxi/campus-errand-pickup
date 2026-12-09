# 项目交接：校园跑腿代取系统

## 身份

- 中文名：校园跑腿代取系统
- 英文名：Campus Errand Pickup Service
- 本地路径：`G:/workbuddy/campus-errand-pickup/`
- Gitee 仓库（主）：`https://gitee.com/z-y-t-f/campus-errand-pickup.git`
- GitHub 仓库（镜像）：`git@github.com:leyxi/campus-errand-pickup.git`
- 默认分支：`main`；本地 `origin` 指向 GitHub，`gitee` 远端指向 Gitee，两边进度保持一致

## 当前状态（截至 2026-12-01）

设计与实现均已收口，实现票全部完成（以 `issues/` 的 `Status:` 行为准）。提交节点以 `git log --oneline` 为准（手写节点列表会过期，不再维护）。

已完成（设计层）：
- `GLOSSARY.md`：11 个规范术语，代码与文档统一用词
- `docs/adr/`：定位、角色模型、范围、状态机、技术栈、不做清单、已确认的刻意偏离、发单 tab 形状演进、流转端点、送达确认码形状、取消与纠纷仲裁、文档口径收口、身份响应的禁用标记、定位复审维持原型边界、导航式界面拆分；编号以目录为准
- `.scratch/campus-errand/spec.md`：问题陈述、42 条用户故事、实现决策、测试决策、范围外清单
- `.scratch/campus-errand/issues/`：垂直切片票，一票一文件，`Blocked by:` 记依赖，票号以目录为准
- `public/`：左侧导航 + 六个独立界面；渲染拆到 `ui.js` 与 `views/`，新增静态资源逐条登记进白名单（ADR-0015）
- `docs/`：演示剧本、答辩说明、项目情况介绍、讲稿与问答卡、交付自查；成员姓名 / 文件级分工 / 本人判断在交付文档中留占位，需由小组填写
- `.gitignore`：忽略运行期 SQLite 文件

已定案（不再是待决策项）：
- 定位：课程设计/毕设原型，本地演示一条完整闭环，不上线、不接真实支付；ADR-0014 复审曾维持原边界，随后按 ADR-0016 放开了账号密码登录、虚拟钱包与充值审批、金额冻结结算退款、双方互评（仅展示、不计信用）
- 范围：校内快递单件代取，一单一件；不做代买、跨校区、预约时段
- 技术栈：Node 22 `node:http` + `node:sqlite` + 原生 ES Modules，**零 npm 依赖**
- 流程：六状态（正常路径五步 + 终止态「已取消」）+ 抢单 + 两阶段凭证；接单之后的异常需先显式提请纠纷，再由管理员人工仲裁

已收口：
- 实现票全部完成，**没有未完成的前沿票**。票文件顶部 `Status: done` 且验收清单全部勾选。
- 演示剧本与验收清单在 `docs/DEMO.md`；回归测试一条命令 `node --test`（等价 `npm test`）。
- 期末交付文档已补齐（票 16）：`docs/PROJECT_INTRO.md`、`docs/DELIVERY.md`、`docs/DEFENSE_SCRIPT.md`；提交前仍需按 `docs/DELIVERY.md` 第六节人工填写占位项。
- 票 17–20 已完成：真实账号密码认证、虚拟钱包与充值审批、金额冻结结算退款、双方互评；数据模型从三张表扩到八张表，九个导航界面，所有写操作带令牌，金额与状态同事务。详见 ADR-0016 与各票。
- 新会话接手时先看 `docs/DEMO.md` 与 `README.md`，不要重新拷问需求。

## 开发环境（已配置，无需重做）

- git：`2.55.0.windows.3`，全局身份 `leyxi` / `2253794455@qq.com`
- Node：`v22.22.2`，npm `10.9.7`；`node:sqlite` 实测无需 flag 即可用（仅打印 `ExperimentalWarning`，属预期）
- Gitee 认证：HTTPS 地址克隆与推送；已配置 `gitee` 远端指向主仓库
- GitHub 认证：ed25519 SSH key，走 `ssh.github.com:443`（避开 22 端口被封）
- `~/.ssh/config` 已配置 443 转发，认证已验证通过
- `gh` CLI 未安装，也不需要（仓库在网页创建）

## 网络注意事项

Gitee 走 HTTPS，国内直连通常稳定；GitHub 走 `ssh.github.com:443`，偶发 `Connection reset`。遇到时给 git 加 SSH 保活参数重试：

```bash
GIT_SSH_COMMAND="ssh -o ServerAliveInterval=30 -o ConnectTimeout=20" git push origin main
```

另注：`raw.githubusercontent.com` 用 `curl` / PowerShell `Invoke-WebRequest` 直连会 TLS 握手失败；拉上游文件走服务端抓取或 git（SSH 443）。

## 新会话如何接手

1. 打开工作区 `G:/workbuddy`（不是子目录），这样能读到 `AGENTS.md` 和 `.workbuddy/memory/`。
2. 告诉新助手：「继续校园跑腿代取系统项目，先读 `G:/workbuddy/campus-errand-pickup/PROJECT_HANDOFF.md`」。
3. **设计与实现均已收口，定位已复审并维持，接手时不必再拷问需求**（复审结论见 `docs/adr/` 的定位复审记录，ADR-0014）。先读 `GLOSSARY.md`、`docs/adr/`、`.scratch/campus-errand/spec.md` 与 `docs/DEMO.md`；`issues/` 里全部票都是 `Status: done`，没有待认领的前沿票。
4. 实现票用 `/implement`，完成后跑 `/code-review`；`/implement` 会提交到当前分支但**不会 push**，需要单独推送。

## 关联文档

- 术语表：`campus-errand-pickup/GLOSSARY.md`
- 架构决策：`campus-errand-pickup/docs/adr/`
- 规格说明：`campus-errand-pickup/.scratch/campus-errand/spec.md`
- 实现票：`campus-errand-pickup/.scratch/campus-errand/issues/`
- 演示剧本：`campus-errand-pickup/docs/DEMO.md`
- 答辩说明：`campus-errand-pickup/docs/PRESENTATION.md`
- 项目情况介绍：`campus-errand-pickup/docs/PROJECT_INTRO.md`
- 讲稿与问答卡：`campus-errand-pickup/docs/DEFENSE_SCRIPT.md`
- 交付自查：`campus-errand-pickup/docs/DELIVERY.md`
- 工作区配置：`G:/workbuddy/AGENTS.md`、`G:/workbuddy/docs/agents/`
- 历史决策日志：`G:/workbuddy/.workbuddy/memory/2026-11-24.md`
- （另一个独立项目「数独」的票在 `G:/workbuddy/docs/TICKETS.md`，与本项目无关）

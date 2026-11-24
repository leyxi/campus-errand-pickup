# 项目交接：校园跑腿代取系统

## 身份

- 中文名：校园跑腿代取系统
- 英文名：Campus Errand Pickup Service
- 本地路径：`G:/workbuddy/campus-errand-pickup/`
- GitHub 仓库：`git@github.com:leyxi/campus-errand-pickup.git`
- 默认分支：`main`

## 当前状态（截至 2026-11-24）

项目已初始化并推送到 GitHub，首次提交 `73cd79c chore: 初始化项目骨架`。

已完成：
- git 初始化（`git init -b main`）
- 通用 `.gitignore`（覆盖 Node / Python / Java / .NET / 编辑器 / 环境变量 / 构建产物）
- `README.md`（项目名 + 占位说明）
- 远端关联并首次推送成功

未完成 / 待决策：
- **技术栈未定**（Web 全栈 / 微信小程序 / 课程设计单体，需用户拍板）
- 功能范围未定（用户注册登录、发单接单、订单状态、支付、位置、通知等）
- 业务代码尚未开始

## 开发环境（已配置，无需重做）

- git：`2.55.0.windows.3`，全局身份 `leyxi` / `2253794455@qq.com`
- GitHub 认证：ed25519 SSH key，走 `ssh.github.com:443`（避开 22 端口被封）
- `~/.ssh/config` 已配置 443 转发，认证已验证通过
- `gh` CLI 未安装，也不需要（仓库在网页创建）

## 网络注意事项

国内访问 `ssh.github.com:443` 偶发 `Connection reset`。遇到时给 git 加 SSH 保活参数重试：

```bash
GIT_SSH_COMMAND="ssh -o ServerAliveInterval=30 -o ConnectTimeout=20" git push
```

## 新会话如何接手

1. 打开工作区 `G:/workbuddy`（不是子目录），这样能读到 `AGENTS.md` 和 `.workbuddy/memory/`。
2. 告诉新助手：「继续校园跑腿代取系统项目，先读 `G:/workbuddy/campus-errand-pickup/PROJECT_HANDOFF.md`」。
3. 下一步是确定技术栈和功能范围，然后按 ticket 逐步开发。

## 关联文档

- 工作区配置：`G:/workbuddy/AGENTS.md`、`G:/workbuddy/docs/agents/`
- 历史决策日志：`G:/workbuddy/.workbuddy/memory/2026-11-24.md`
- （另一个独立项目「数独」的票在 `G:/workbuddy/docs/TICKETS.md`，与本项目无关）

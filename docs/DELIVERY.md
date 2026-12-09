# 期末交付自查

> 依据 `期末大作业说明.docx`：以小组为单位打包 zip、需要提交完整项目文件夹、可访问的 git 链接、汇报 PPT、项目情况介绍，另有四份实验；现场 8 分钟演示 + 5 分钟问答。本文是**提交前的逐项核对表**，不替代任何材料本身。凡标注「待填」的项不得由 AI 代填或编造。

## 一、交付清单

| 材料 | 仓库 / 本地位置 | 状态 | 备注 |
| --- | --- | --- | --- |
| 四份实验 | 按课程平台要求单独提交 | 待本人确认 | 不在本仓库内，打包前核对平台要求 |
| 完整项目文件夹 | 本仓库全部受版本控制文件 | 已具备 | 打包范围见第三节 |
| 可访问的 git 链接 | `https://gitee.com/z-y-t-f/campus-errand-pickup.git` | 待本人确认 | 主仓库在 Gitee；GitHub 镜像 `git@github.com:leyxi/campus-errand-pickup.git` 与其实时同步。提交前用另一台设备 / 无凭据环境确认网页端可见性与权限；不要把私有仓库链接写进提交表 |
| 汇报 PPT | `G:/workbuddy/期末答辩材料/校园跑腿代取系统-期末答辩/校园跑腿代取系统-期末答辩.pptx` | 已具备，待修订 | 16 页；P7 的视图组成仍是拆分前口径，需按 ADR-0015 更新；封面成员 / 分工表为占位；AI 实例需本人核对 |
| 项目情况介绍 | `docs/PROJECT_INTRO.md` | 已具备，待填成员与分工 | 课程要求「包括功能模块、分工等等」，与实验四有重复也仍需单独提交 |
| 汇报讲稿与问答卡 | `docs/DEFENSE_SCRIPT.md` | 已具备，待本人核对 | 服务于组长 8–10 分钟汇报、8 分钟演示、5 分钟问答 |
| 原始测试输出 | 现场生成后随 zip 附上 | 待生成 | 见第二节命令；判据明确「不接受转述」 |
| 需求文档 / 技术规范 | `.scratch/campus-errand/spec.md`、`docs/adr/` | 已具备 | 需求、数据模型、模块划分、接口约定、错误处理与改动记录同仓 |
| 代码仓库 | `src/`、`public/`、`scripts/`、`test/` | 已具备 | HTTP API 是唯一测试接缝 |
| 测试与安全说明 | `CODING_STANDARDS.md`、`docs/DEMO.md`、`docs/PRESENTATION.md` | 已具备 | 覆盖测试判断项、手工验收、安全合规口径 |

## 二、现场前 10 分钟自查

在仓库根目录依次执行；任一失败先修再上台。

```bash
npm run check     # 术语 / 测试接缝 / ADR 编号 / 票状态
npm test          # 先 check 再跑全部回归测试
npm run demo      # 四个场景全部检查项 [OK]，退出码 0
npm start         # http://127.0.0.1:3000 真实运行，现场演示用
```

- 生成随 zip 附上的**原始测试输出**（保留 TAP 的通过 / 失败状态，不要只贴结论）：

```bash
npm test > npm-test-output.txt 2>&1
```

  PowerShell 亦可：`npm test *> npm-test-output.txt`。生成的文件放 zip 顶层，并在提交表注明对应提交号。
- 现场演示前用干净状态：删掉 `data/errand.db` 再 `npm start`，或用 `ERRAND_DB=:memory: npm start`；确认预置身份 U1 / U2 / U3 / 管理员都在。
- 确认 Node 版本 ≥ 22.5、端口 3000 未被占用、无需 `npm install`、无网络也能跑通。
- 确认 CI（`.github/workflows/check.yml`）在 `main` 上是绿灯；`npm run check` 与 `node --test` 就是 CI 的两步。
- 确认 PPT 能打开、讲稿在手、问答卡的定位路径（`docs/`、`src/`、`test/`）都能当场找到。
- 确认仓库内没有 `.env`、私钥、token 或真实姓名学号；`src/db.js` 的预置身份是虚构样例。

## 三、zip 打包规则

命名（课程原文）：

```text
期末大作业-成员1-成员2-成员3-成员4-题目.zip
```

- 成员名与题目**按实际小组填写**，不要保留「成员1」占位；单人成队需按课程要求申请。
- 顶层放入完整项目文件夹（含 `docs/`、`.scratch/`、`src/`、`public/`、`scripts/`、`test/`、`.github/`、`README.md`、`GLOSSARY.md`、`package.json` 等），以及 PPT、「项目情况介绍」的独立副本（可直接用 `docs/PROJECT_INTRO.md` 或按要求转成 Word）、`npm-test-output.txt`。
- 建议排除：`data/*.db*` 运行期数据库、`.git/`（git 链接另行提交）、编辑器与系统临时文件。若课程要求「完整仓库」，可保留 `.git/`，但不要把运行期数据库放进去。
- 打包后**在另一台机器解压一次**，按第二节命令重跑，确认不依赖本机路径、本机数据库或本机全局配置。

## 四、评分判据 ↔ 可核查证据

作品 75 分七项；本表用于被问到时当场指路，不用于自评打分。

| 分项 | 证据位置 | 现场动作 |
| --- | --- | --- |
| ① 选题与需求文档 | `.scratch/campus-errand/spec.md` 的 Problem Statement、42 条用户故事、Out of Scope；`docs/PROJECT_INTRO.md` 第一节 | 打开一句话定位与范围外清单 |
| ② 技术规范（SPEC） | `spec.md` Implementation / Testing Decisions、`docs/adr/`、`src/db.js`、`src/contract.js` | 对照八张表与接口投影；改动记录看 ADR-0016 与票 17–20 |
| ③ 功能实现与可运行性 | `npm start`、`npm run demo`、`docs/DEMO.md` 场景 A/B/C 与「其它异常出口」 | 现场真实运行；故意输错送达确认码、让第三个校园用户抢同一条 |
| ④ 代码质量与结构 | `public/app.js` 与 `public/views/`、`src/server.js` 的 `sendOutcome`、`scripts/support.mjs`、`CODING_STANDARDS.md` | 指出分层、共享脚手架与「为什么」类注释 |
| ⑤ 测试与验证证据 | `npm test` 原始输出、`test/`、`scripts/check.mjs`、`.github/workflows/check.yml` | 展示 TAP 通过 / 失败状态与 ≥3 类边界用例 |
| ⑥ 安全与合规 | `docs/PROJECT_INTRO.md` 第六节、`docs/PRESENTATION.md`「送达确认码放数据库里安全吗」、`src/db.js` 的 `SEED_USERS`、`.gitignore` | 说明无密钥、零第三方依赖、预置身份脱敏、凭证按视图白名单输出 |
| ⑦ 团队分工与 Git 协作 | `docs/PROJECT_INTRO.md` 第七节、`git shortlog -sne`、`git log --oneline` | **先按实际填写文件级分工表**，再展示逐票提交 |

答辩 25 分：「演示与讲述」用 `docs/DEFENSE_SCRIPT.md` 的 8 分钟分镜；「设计与取舍问答」用其问答卡与 `docs/PRESENTATION.md` 的「可能被问到」；「AI 参与说明与反思」用 `docs/PROJECT_INTRO.md` 第八节，需本人核对并补充本人判断；「同伴互评」按课程平台按时提交，不在本仓库内。

## 五、时间盒

| 环节 | 时长 | 依据 |
| --- | --- | --- |
| 组长总体汇报（题目 / 完成度 / 演示，需要 PPT） | 8–10 分钟，含组员各自简短汇报 | `docs/DEFENSE_SCRIPT.md` 逐段讲稿 |
| 现场演示 | 8 分钟 | `docs/DEMO.md` 场景 A/B/C、`docs/DEFENSE_SCRIPT.md` 分镜 |
| 问答 | 5 分钟 | `docs/DEFENSE_SCRIPT.md` 问答卡 |

## 六、提交前仍需人工完成

- [ ] `docs/PROJECT_INTRO.md` 第七节分工表、成员姓名与学号、单人成队申请情况。
- [ ] `docs/PROJECT_INTRO.md` 第八节：哪些由本人改写与判断、选哪一条「拉回来」实例、判据怎么讲。
- [ ] PPT 封面 / 分工表占位、P7 视图组成按 ADR-0015 更新（现为九个界面）；P4 / P6 / P11 / P14 按 ADR-0016 更新不做清单、八张表、登录与钱包口径；P13 AI 实例与本人核对。
- [ ] zip 命名中的成员名、`npm-test-output.txt`、git 链接可访问性、另一台机器解压复跑。
- [ ] 四份实验与同伴互评表按课程平台要求提交。

## 关联文档

- 项目情况介绍：`docs/PROJECT_INTRO.md`
- 讲稿与问答卡：`docs/DEFENSE_SCRIPT.md`
- 答辩说明：`docs/PRESENTATION.md`
- 演示剧本：`docs/DEMO.md`
- 项目交接：`PROJECT_HANDOFF.md`

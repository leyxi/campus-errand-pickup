# 09: 收口文档口径与补齐双 tab

**What to build:** 新增一份 ADR 一次性说明 ADR-0004 / 0008 / 0009 / 0010 里哪些句子已失效、哪些只是作用域不同，不改既有 ADR 原文；把「我的代取单」的两个并列 section 改成 spec 要求的发单 / 接单双 tab；把 02 票遗留的过时测试名与臆造端点断言换成真实规则。遵循 `CODING_STANDARDS.md`。

**Blocked by:** 08

**Status:** done

- [x] ADR-0012 显式声明失效句与作用域，既有 ADR 原文保持历史记录
- [x] 发单 / 接单双 tab 可切换，默认显示发单，两个列表仍各自渲染
- [x] 过时测试名与 `/api/admin` 臆造端点断言换成「管理员不参与正常代取流程」的真实断言
- [x] `npm test`（含 pretest 的 check）全绿

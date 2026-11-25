# 14: 内部重构（命名与重复映射）

**What to build:** 把「无身份头时回退的默认校园用户 id」从 `publisherId` 改名为 `defaultUserId`；把 server.js 各端点重复的 `outcome → 状态码 / 文案` if 链收成端点级映射表；把 errands.js 各变更函数重复的「读行 → 写消息 → 投影」收成小 helper。本票的内部重构部分不改任何 API 的请求 / 响应形状，不改行为（同批次的票 13 另行演进身份响应形状，已由 ADR-0013 记录）。

**Blocked by:** 10

**Status:** done

- [x] 改名只作用于真正的「默认身份」语境，发单人相关的 `publisherId` 保持不变
- [x] outcome 映射表化后错误码与文案逐条不变
- [x] `settled()` 只多一个投影函数参数，不引入条件分支或额外抽象层，各函数仍保留自己的条件 UPDATE 与错误分类
- [x] `npm test` 全绿、`npm run demo` 全 `[OK]`

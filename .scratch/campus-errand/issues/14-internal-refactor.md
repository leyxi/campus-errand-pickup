# 14: 内部重构（命名与重复映射）

**What to build:** 把「无身份头时回退的默认校园用户 id」从 `publisherId` 改名为 `defaultUserId`；把 server.js 各端点重复的 `outcome → 状态码 / 文案` if 链收成端点级映射表；把 errands.js 各变更函数重复的「读行 → 写消息 → 投影」收成小 helper。不改任何 API 的请求 / 响应形状，不改行为。

**Blocked by:** 10

**Status:** done

- [x] 改名只作用于真正的「默认身份」语境，发单人相关的 `publisherId` 保持不变
- [x] outcome 映射表化后错误码与文案逐条不变
- [x] `settled()` helper 不引入回调或条件分支，各函数仍保留自己的条件 UPDATE 与错误分类
- [x] `npm test` 122 条全绿、`npm run demo` 全 `[OK]`

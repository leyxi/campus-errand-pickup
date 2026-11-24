# 首版用 Node 22 内置能力，零第三方依赖

后端用 `node:http` + `node:sqlite`，前端是原生 ES Modules + HTML/CSS，项目不装任何 npm 包；本机已有 Node v22.22.2 与 Python 3.13.14，但没有 Maven/Gradle，Java 方案要先补构建工具。排除纯前端 localStorage 方案是因为多账号与抢单需要服务端判定唯一胜者，排除微信小程序是因为首版只做本地演示。代价是没有框架自带的路由、ORM 与迁移工具，这些要自己写薄薄一层；换来的是 clone 下来无需安装即可运行。

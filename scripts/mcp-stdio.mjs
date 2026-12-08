import '../src/load-env.js';
import { startStdioServer } from '../src/mcp/server.js';

// MCP 服务独立进程入口：JSON-RPC 2.0 over stdio。
// 配置：ERRAND_DB 指定数据库路径，MCP_TOKEN 指定会话令牌（用于带身份的工具调用）。
const server = startStdioServer();
process.on('SIGINT', () => {
  server.close();
  process.exit(0);
});

import { createInterface } from 'node:readline';
import { TOOLS, executeTool } from './tools.js';
import { openDatabase } from '../db.js';
import { userForToken } from '../auth.js';

export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const SERVER_INFO = Object.freeze({ name: 'campus-errand-mcp', version: '1.0.0' });

/**
 * 处理一条 MCP JSON-RPC 2.0 消息。
 * 支持的 method：initialize / notifications/initialized / ping / tools/list / tools/call
 * 通知类消息（无 id）返回 null，表示不需要回包。
 */
export function handleMcpMessage(message, context) {
  if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0') {
    return rpcError(null, -32600, 'Invalid Request');
  }
  const { id, method, params } = message;
  const isNotification = id === undefined || id === null;

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return isNotification ? null : rpcResult(id, {});
  }

  switch (method) {
    case 'initialize':
      return rpcResult(id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
      });
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: TOOLS });
    case 'tools/call': {
      const name = params?.name;
      const args = params?.arguments ?? {};
      if (typeof name !== 'string') return rpcError(id, -32602, 'Invalid params: name 必须是字符串');
      if (!args || typeof args !== 'object' || Array.isArray(args)) {
        return rpcError(id, -32602, 'Invalid params: arguments 必须是对象');
      }
      const result = executeTool(name, args, context);
      if (!result.ok) {
        return rpcResult(id, {
          content: [{ type: 'text', text: result.error }],
          isError: true,
        });
      }
      return rpcResult(id, {
        content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
        isError: false,
      });
    }
    default:
      return isNotification ? null : rpcError(id, -32601, `Method not found: ${method}`);
  }
}

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

/**
 * 以 stdio 传输运行 MCP server，供外部 MCP 客户端（如 WorkBuddy / Claude Desktop）连接。
 * 身份通过环境变量 MCP_TOKEN 传入会话令牌；未提供时用一个最小上下文，只读工具仍可用。
 */
export function startStdioServer({ dbFile = process.env.ERRAND_DB ?? 'data/errand.db' } = {}) {
  const db = openDatabase(dbFile);
  const token = process.env.MCP_TOKEN;
  const user = token ? userForToken(db, token) : null;
  const context = { db, user };
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      process.stdout.write(`${JSON.stringify(rpcError(null, -32700, 'Parse error'))}\n`);
      return;
    }
    const response = handleMcpMessage(message, context);
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  });

  return {
    close() {
      rl.close();
      db.close();
    },
  };
}

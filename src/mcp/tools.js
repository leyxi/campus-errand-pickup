import {
  ROLES,
  VIEWS,
  validateCreate,
  validateTopup,
} from '../contract.js';
import { listErrands, createErrand, claimErrand } from '../errands.js';
import { getWallet, listEntries, listMyTopups, requestTopup } from '../wallet.js';
import { listMessages } from '../messages.js';
import { listReviewables, listReviewsForUser } from '../reviews.js';
import { listUsers } from '../users.js';
import { listDisputes } from '../errands.js';

/**
 * MCP 工具目录：每个工具都有 name / description / inputSchema（JSON Schema），
 * 由 MCP server 通过 tools/list 暴露，Agent 通过 tools/call 调用。
 * 所有工具都针对"当前登录身份"执行，userId 由请求上下文注入，不信任模型传参。
 */

export const TOOLS = Object.freeze([
  {
    name: 'list_hall',
    description: '查看待接单大厅里所有待接单的代取单，只返回摘要字段，不含取件信息与送达确认码。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_mine',
    description: '查看当前校园用户发布的代取单（发单视角），含取件信息与送达确认码。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_assigned',
    description: '查看当前校园用户抢到的代取单（接单视角）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_wallet',
    description: '查询当前身份的虚拟钱包余额与冻结金额。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_wallet_entries',
    description: '查询当前身份的钱包流水（充值、冻结、划转、退回逐笔记录）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_topups',
    description: '查询充值申请。校园用户只看自己的；管理员可看全部申请。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_messages',
    description: '查看当前身份的站内消息，含代取单状态变化的留痕。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_reviews',
    description: '查看当前身份的评价：待我评价的代取单，以及我发出和收到的评价记录。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_users',
    description: '查看系统中的校园用户与管理员名单。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_disputes',
    description: '查看待仲裁的纠纷代取单，仅管理员可用。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'publish_errand',
    description: '发布代取单：从钱包冻结报酬并写入待接单大厅。仅校园用户可用。',
    inputSchema: {
      type: 'object',
      properties: {
        pickupPoint: { type: 'string', description: '校内取件点' },
        deliveryPoint: { type: 'string', description: '校内交付点' },
        pickupCode: { type: 'string', description: '取件码' },
        shelfNo: { type: 'string', description: '货架号' },
        recipientName: { type: 'string', description: '收件人姓名' },
        reward: { type: 'number', minimum: 0, description: '报酬（元）' },
      },
      required: ['pickupPoint', 'deliveryPoint', 'pickupCode', 'shelfNo', 'recipientName', 'reward'],
      additionalProperties: false,
    },
  },
  {
    name: 'claim_errand',
    description: '抢一条待接单的代取单。仅校园用户可用，不能抢自己发布的单。',
    inputSchema: {
      type: 'object',
      properties: { errandId: { type: 'integer', minimum: 1, description: '代取单编号' } },
      required: ['errandId'],
      additionalProperties: false,
    },
  },
  {
    name: 'request_topup',
    description: '提交充值申请，需管理员审批后才入账。仅校园用户可用。',
    inputSchema: {
      type: 'object',
      properties: { amount: { type: 'number', exclusiveMinimum: 0, description: '充值金额（元）' } },
      required: ['amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'system_overview',
    description: '查看系统概览：各类状态的代取单数量、校园用户数量与钱包总额，适合回答"有多少单/多少人"这类问题。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
]);

const TOOL_NAMES = new Set(TOOLS.map((tool) => tool.name));
export const isKnownTool = (name) => TOOL_NAMES.has(name);

function requireCampus(user) {
  return user?.role === ROLES.CAMPUS_USER;
}

function requireAdmin(user) {
  return user?.role === ROLES.ADMIN;
}

/**
 * 执行一个 MCP 工具。context 由服务端注入：{ db, user }。
 * 返回 { ok, data } 或 { ok:false, error }，不抛异常给协议层。
 */
const PUBLIC_TOOLS = new Set(['list_hall', 'list_users', 'system_overview']);

export function executeTool(name, args, context) {
  if (!isKnownTool(name)) return { ok: false, error: `未知工具：${name}` };
  const { db, user } = context;
  if (!user && !PUBLIC_TOOLS.has(name)) {
    return { ok: false, error: '请先登录后再使用助手' };
  }

  switch (name) {
    case 'list_hall':
      return { ok: true, data: listErrands({ db }, VIEWS.HALL, user?.id) };
    case 'list_mine':
      return requireCampus(user)
        ? { ok: true, data: listErrands({ db }, VIEWS.MINE, user.id) }
        : { ok: false, error: '管理员不参与正常代取流程' };
    case 'list_assigned':
      return requireCampus(user)
        ? { ok: true, data: listErrands({ db }, VIEWS.ASSIGNED, user.id) }
        : { ok: false, error: '管理员不参与正常代取流程' };
    case 'get_wallet':
      return { ok: true, data: getWallet(db, user.id) };
    case 'list_wallet_entries':
      return { ok: true, data: listEntries(db, user.id) };
    case 'list_topups':
      return { ok: true, data: listMyTopups(db, user.id, user.role) };
    case 'list_messages':
      return { ok: true, data: listMessages(db, user.id) };
    case 'list_reviews':
      return requireCampus(user)
        ? { ok: true, data: { pending: listReviewables(db, user.id), records: listReviewsForUser(db, user.id) } }
        : { ok: false, error: '管理员不参与正常代取流程' };
    case 'list_users':
      return { ok: true, data: listUsers(db) };
    case 'list_disputes':
      return requireAdmin(user)
        ? { ok: true, data: listDisputes({ db }) }
        : { ok: false, error: '只有管理员可以执行此操作' };
    case 'publish_errand': {
      if (!requireCampus(user)) return { ok: false, error: '管理员不参与正常代取流程' };
      const { value, errors } = validateCreate(args);
      if (errors.length) return { ok: false, error: errors.join('；') };
      const result = createErrand({ db }, value, user.id);
      if (result.outcome === 'insufficient-balance') {
        return { ok: false, error: '钱包余额不足，请先提交充值申请' };
      }
      return { ok: true, data: result };
    }
    case 'claim_errand': {
      if (!requireCampus(user)) return { ok: false, error: '管理员不参与正常代取流程' };
      if (!Number.isInteger(args.errandId) || args.errandId < 1) {
        return { ok: false, error: 'errandId 必须是正整数' };
      }
      const result = claimErrand({ db }, args.errandId, user.id);
      if (result.outcome !== 'ok') {
        const messages = {
          missing: '代取单不存在', own: '不能抢自己发布的代取单', taken: '该代取单已被接单',
        };
        return { ok: false, error: messages[result.outcome] ?? '抢单失败' };
      }
      return { ok: true, data: result.detail };
    }
    case 'request_topup': {
      if (!requireCampus(user)) return { ok: false, error: '管理员不参与正常代取流程' };
      const { value, errors } = validateTopup(args);
      if (errors.length) return { ok: false, error: errors.join('；') };
      return { ok: true, data: requestTopup(db, user.id, value.amount) };
    }
    case 'system_overview': {
      const byStatus = db.prepare(
        'SELECT status, COUNT(*) AS count FROM errand_order GROUP BY status ORDER BY status',
      ).all();
      const userCount = db.prepare(
        'SELECT COUNT(*) AS count FROM campus_user WHERE role = ? AND disabled = 0',
      ).get(ROLES.CAMPUS_USER).count;
      const walletSum = db.prepare('SELECT COALESCE(SUM(balance), 0) AS total FROM wallet_account').get().total;
      return { ok: true, data: { byStatus, campusUserCount: userCount, walletTotal: walletSum } };
    }
    default:
      return { ok: false, error: `未知工具：${name}` };
  }
}

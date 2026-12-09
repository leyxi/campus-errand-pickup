import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROLES,
  VIEWS,
  validateAdvance,
  validateComplete,
  validateCreate,
  validateCreateUser,
  validateLogin,
  validateRegister,
  validateResolve,
  validateReview,
  validateTopup,
  validateTopupReview,
} from './contract.js';
import { login, logout, userForToken } from './auth.js';
import {
  advanceErrand,
  cancelErrand,
  claimErrand,
  completeErrand,
  createErrand,
  listDisputes,
  listErrands,
  raiseDispute,
  resolveDispute,
} from './errands.js';
import { listMessages } from './messages.js';
import { getWallet, listEntries, listMyTopups, requestTopup, reviewTopup } from './wallet.js';
import { createReview, listReviewables, listReviewsForUser } from './reviews.js';
import { createUser, disableUser, listUsers, registerUser, userExists } from './users.js';
import { TOOLS } from './mcp/tools.js';
import { createLlm } from './agent/llm.js';
import { runAgent } from './agent/agent.js';

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(SRC_DIR, '..', 'public');
const STATIC_FILES = new Map([
  ['/app.js', join(PUBLIC_DIR, 'app.js')],
  ['/ui.js', join(PUBLIC_DIR, 'ui.js')],
  ['/views/hall.js', join(PUBLIC_DIR, 'views', 'hall.js')],
  ['/views/mine.js', join(PUBLIC_DIR, 'views', 'mine.js')],
  ['/views/messages.js', join(PUBLIC_DIR, 'views', 'messages.js')],
  ['/views/admin.js', join(PUBLIC_DIR, 'views', 'admin.js')],
  ['/views/wallet.js', join(PUBLIC_DIR, 'views', 'wallet.js')],
  ['/views/approval.js', join(PUBLIC_DIR, 'views', 'approval.js')],
  ['/views/reviews.js', join(PUBLIC_DIR, 'views', 'reviews.js')],
  ['/views/assistant.js', join(PUBLIC_DIR, 'views', 'assistant.js')],
  ['/style.css', join(PUBLIC_DIR, 'style.css')],
  ['/assets/login-guardian.jpg', join(PUBLIC_DIR, 'assets', 'login-guardian.jpg')],
  ['/assets/guardian-cutout.png', join(PUBLIC_DIR, 'assets', 'guardian-cutout.png')],
  ['/assets/guardian-right.png', join(PUBLIC_DIR, 'assets', 'guardian-right.png')],
  ['/assets/sakura-bg.jpg', join(PUBLIC_DIR, 'assets', 'sakura-bg.jpg')],
  ['/contract.js', join(SRC_DIR, 'contract.js')],
  ['/states.js', join(SRC_DIR, 'domain', 'states.js')],
]);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
};
const MAX_BODY_BYTES = 64 * 1024;
const INVALID_BODY_ERRORS = ['请求体不是合法 JSON 或超过大小限制'];
const UNAUTHORIZED_ERRORS = ['请先登录'];
const INVALID_LOGIN_ERRORS = ['校园邮箱或密码不正确'];
const ADMIN_BLOCKED_ERRORS = ['管理员不参与正常代取流程'];
const ADMIN_ONLY_ERRORS = ['只有管理员可以执行此操作'];
const CLAIM_PATH = /^\/api\/errands\/(\d+)\/claim$/;
const ADVANCE_PATH = /^\/api\/errands\/(\d+)\/advance$/;
const COMPLETE_PATH = /^\/api\/errands\/(\d+)\/complete$/;
const CANCEL_PATH = /^\/api\/errands\/(\d+)\/cancel$/;
const DISPUTE_PATH = /^\/api\/errands\/(\d+)\/dispute$/;
const RESOLVE_PATH = /^\/api\/disputes\/(\d+)\/resolve$/;
const DISABLE_PATH = /^\/api\/users\/(\d+)\/disable$/;
const REVIEW_TOPUP_PATH = /^\/api\/topups\/(\d+)\/review$/;
const REVIEW_PATH = /^\/api\/errands\/(\d+)\/reviews$/;

const NOT_FOUND = Object.freeze({ status: 404, error: 'Not found' });
const STALE = Object.freeze({ status: 409, error: '状态已变化，请刷新后重试' });

const OUTCOME_MESSAGES = Object.freeze({
  claim: Object.freeze({
    missing: NOT_FOUND,
    own: { status: 403, error: '发单人不能抢自己的代取单' },
    taken: { status: 409, error: '该代取单已被接单' },
  }),
  advance: Object.freeze({
    missing: NOT_FOUND,
    'not-assignee': { status: 403, error: '只有接单人可以推进状态' },
    illegal: { status: 409, error: '非法状态流转' },
    stale: STALE,
  }),
  complete: Object.freeze({
    missing: NOT_FOUND,
    'not-assignee': { status: 403, error: '只有接单人可以确认完成' },
    'not-delivered': { status: 409, error: '只有已送达的代取单可以确认完成' },
    'wrong-code': { status: 400, error: '送达确认码不正确，请重试' },
    stale: STALE,
  }),
  dispute: Object.freeze({
    missing: NOT_FOUND,
    'not-party': { status: 403, error: '只有该代取单的发单人或接单人可以提请纠纷' },
    'already-settled': { status: 409, error: '该代取单不在可提请纠纷的状态' },
  }),
  cancel: Object.freeze({
    missing: NOT_FOUND,
    'not-publisher': { status: 403, error: '只有发单人可以取消代取单' },
    'already-settled': { status: 409, error: '接单之后不能自行取消，请提请管理员仲裁' },
  }),
  resolve: Object.freeze({
    missing: NOT_FOUND,
    'not-flagged': { status: 409, error: '该代取单尚未提请纠纷' },
    'already-settled': { status: 409, error: '该代取单已收场，无需仲裁' },
    stale: STALE,
  }),
  review: Object.freeze({
    missing: NOT_FOUND,
    'already-reviewed': { status: 409, error: '该充值申请已审批，不能重复处理' },
  }),
  reviewErrand: Object.freeze({
    missing: NOT_FOUND,
    'not-completed': { status: 409, error: '只有已完成的代取单可以评价' },
    'not-party': { status: 403, error: '只有该代取单的当事人可以评价' },
    self: { status: 403, error: '不能评价自己' },
    duplicate: { status: 409, error: '该代取单已经评价过对方' },
  }),
});

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendErrors(res, status, errors) {
  sendJson(res, status, { errors });
}

function sendOutcome(res, result, endpoint) {
  if (result.outcome === 'ok') return false;
  const entry = OUTCOME_MESSAGES[endpoint][result.outcome];
  if (!entry) throw new Error(`未处理的 outcome：${endpoint}/${result.outcome}`);
  if (entry.status === 404) sendJson(res, 404, { error: 'Not found' });
  else sendErrors(res, entry.status, [entry.error]);
  return true;
}

async function sendStatic(res, filePath) {
  const body = await readFile(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream',
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('payload too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text.trim() === '' ? {} : JSON.parse(text);
}

async function parseBody(req, res) {
  try {
    return { ok: true, payload: await readJson(req) };
  } catch {
    sendErrors(res, 400, INVALID_BODY_ERRORS);
    return { ok: false };
  }
}

function tokenFromRequest(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim() || null;
}

function requireUser(req, res, context) {
  const user = userForToken(context.db, tokenFromRequest(req));
  if (!user) sendErrors(res, 401, UNAUTHORIZED_ERRORS);
  return user;
}

function requireCampusUser(req, res, context) {
  const user = requireUser(req, res, context);
  if (!user) return null;
  if (user.role !== ROLES.CAMPUS_USER) {
    sendErrors(res, 403, ADMIN_BLOCKED_ERRORS);
    return null;
  }
  return user;
}

function requireAdmin(req, res, context) {
  const user = requireUser(req, res, context);
  if (!user) return null;
  if (user.role !== ROLES.ADMIN) {
    sendErrors(res, 403, ADMIN_ONLY_ERRORS);
    return null;
  }
  return user;
}

export function createAppServer(context) {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'POST' && url.pathname === '/api/auth/register') {
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateRegister(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        const taken = context.db.prepare(
          'SELECT 1 FROM campus_user WHERE campus_email = ? OR student_no = ?',
        ).get(value.account, value.account);
        if (taken) return sendErrors(res, 409, ['账号已存在，请更换后重试']);
        return sendJson(res, 201, { user: registerUser(context.db, value) });
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/login') {
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateLogin(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        const session = login(context.db, value.campusEmail, value.password);
        if (!session) return sendErrors(res, 401, INVALID_LOGIN_ERRORS);
        return sendJson(res, 200, session);
      }

      if (req.method === 'GET' && url.pathname === '/api/auth/me') {
        const user = requireUser(req, res, context);
        if (!user) return;
        return sendJson(res, 200, user);
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
        if (!requireUser(req, res, context)) return;
        logout(context.db, tokenFromRequest(req));
        return sendJson(res, 200, { loggedOut: true });
      }

      if (req.method === 'GET' && url.pathname === '/api/wallet/entries') {
        const user = requireUser(req, res, context);
        if (!user) return;
        return sendJson(res, 200, listEntries(context.db, user.id));
      }

      if (req.method === 'GET' && url.pathname === '/api/wallet') {
        const user = requireUser(req, res, context);
        if (!user) return;
        return sendJson(res, 200, getWallet(context.db, user.id));
      }

      if (req.method === 'POST' && url.pathname === '/api/topups') {
        const user = requireUser(req, res, context);
        if (!user) return;
        if (user.role !== ROLES.CAMPUS_USER) {
          return sendErrors(res, 403, ADMIN_BLOCKED_ERRORS);
        }
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateTopup(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        return sendJson(res, 201, requestTopup(context.db, user.id, value.amount));
      }

      if (req.method === 'GET' && url.pathname === '/api/topups') {
        const user = requireUser(req, res, context);
        if (!user) return;
        return sendJson(res, 200, listMyTopups(context.db, user.id, user.role));
      }

      const review = req.method === 'POST' && REVIEW_TOPUP_PATH.exec(url.pathname);
      if (review) {
        if (!requireAdmin(req, res, context)) return;
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateTopupReview(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        const result = reviewTopup(context.db, Number(review[1]), value.outcome, value.note);
        if (sendOutcome(res, result, 'review')) return;
        return sendJson(res, 200, result.detail);
      }

      if (req.method === 'GET' && url.pathname === '/api/reviews') {
        const user = requireUser(req, res, context);
        if (!user) return;
        return sendJson(res, 200, {
          pending: listReviewables(context.db, user.id),
          records: listReviewsForUser(context.db, user.id),
        });
      }

      const reviewErrand = req.method === 'POST' && REVIEW_PATH.exec(url.pathname);
      if (reviewErrand) {
        const user = requireCampusUser(req, res, context);
        if (!user) return;
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateReview(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        const result = createReview(
          context.db, Number(reviewErrand[1]), user.id, value.stars, value.comment,
        );
        if (sendOutcome(res, result, 'reviewErrand')) return;
        return sendJson(res, 201, result.detail);
      }

      if (req.method === 'GET' && url.pathname === '/api/users') {
        if (!requireUser(req, res, context)) return;
        return sendJson(res, 200, listUsers(context.db));
      }

      if (req.method === 'POST' && url.pathname === '/api/users') {
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateCreateUser(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        if (userExists(context.db, value)) {
          return sendErrors(res, 400, ['学号或校园邮箱已存在']);
        }
        return sendJson(res, 201, createUser(context.db, value));
      }

      const disable = req.method === 'POST' && DISABLE_PATH.exec(url.pathname);
      if (disable) {
        if (!requireAdmin(req, res, context)) return;
        if (!disableUser(context.db, Number(disable[1]))) {
          return sendErrors(res, 409, ['账号不存在、不是校园用户或已被禁用']);
        }
        return sendJson(res, 200, { disabled: true });
      }

      if (req.method === 'GET' && url.pathname === '/api/messages') {
        const user = requireUser(req, res, context);
        if (!user) return;
        return sendJson(res, 200, listMessages(context.db, user.id));
      }

      if (req.method === 'GET' && url.pathname === '/api/disputes') {
        if (!requireAdmin(req, res, context)) return;
        return sendJson(res, 200, listDisputes(context));
      }

      const resolve = req.method === 'POST' && RESOLVE_PATH.exec(url.pathname);
      if (resolve) {
        if (!requireAdmin(req, res, context)) return;
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateResolve(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        const result = resolveDispute(context, Number(resolve[1]), value.outcome, value.note);
        if (sendOutcome(res, result, 'resolve')) return;
        return sendJson(res, 200, result.detail);
      }

      if (req.method === 'POST' && url.pathname === '/api/errands') {
        const user = requireCampusUser(req, res, context);
        if (!user) return;
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateCreate(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        const result = createErrand(context, value, user.id);
        if (result.outcome === 'insufficient-balance') {
          return sendErrors(res, 400, ['钱包余额不足，请先提交充值申请']);
        }
        return sendJson(res, 201, result);
      }

      if (req.method === 'GET' && url.pathname === '/api/errands') {
        const user = requireUser(req, res, context);
        if (!user) return;
        const requested = url.searchParams.get('view');
        const view = requested === VIEWS.MINE || requested === VIEWS.ASSIGNED
          ? requested : VIEWS.HALL;
        return sendJson(res, 200, listErrands(context, view, user.id));
      }

      const claim = req.method === 'POST' && CLAIM_PATH.exec(url.pathname);
      if (claim) {
        const user = requireCampusUser(req, res, context);
        if (!user) return;
        const result = claimErrand(context, Number(claim[1]), user.id);
        if (sendOutcome(res, result, 'claim')) return;
        return sendJson(res, 200, result.detail);
      }

      const advance = req.method === 'POST' && ADVANCE_PATH.exec(url.pathname);
      if (advance) {
        const user = requireCampusUser(req, res, context);
        if (!user) return;
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateAdvance(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        const result = advanceErrand(context, Number(advance[1]), user.id, value.toState);
        if (sendOutcome(res, result, 'advance')) return;
        return sendJson(res, 200, result.detail);
      }

      const complete = req.method === 'POST' && COMPLETE_PATH.exec(url.pathname);
      if (complete) {
        const user = requireCampusUser(req, res, context);
        if (!user) return;
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateComplete(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        const result = completeErrand(context, Number(complete[1]), user.id, value.code);
        if (sendOutcome(res, result, 'complete')) return;
        return sendJson(res, 200, result.detail);
      }

      const dispute = req.method === 'POST' && DISPUTE_PATH.exec(url.pathname);
      if (dispute) {
        const user = requireCampusUser(req, res, context);
        if (!user) return;
        const result = raiseDispute(context, Number(dispute[1]), user.id);
        if (sendOutcome(res, result, 'dispute')) return;
        return sendJson(res, 200, result.detail);
      }

      const cancel = req.method === 'POST' && CANCEL_PATH.exec(url.pathname);
      if (cancel) {
        const user = requireCampusUser(req, res, context);
        if (!user) return;
        const result = cancelErrand(context, Number(cancel[1]), user.id);
        if (sendOutcome(res, result, 'cancel')) return;
        return sendJson(res, 200, result.detail);
      }

      if (req.method === 'GET' && url.pathname === '/api/assistant/tools') {
        if (!requireUser(req, res, context)) return;
        return sendJson(res, 200, { tools: TOOLS });
      }

      if (req.method === 'GET' && url.pathname === '/api/assistant/status') {
        if (!requireUser(req, res, context)) return;
        let llm;
        try {
          llm = createLlm();
        } catch {
          llm = { mode: 'offline', label: '本地离线引擎（回退）' };
        }
        return sendJson(res, 200, {
          mode: llm.mode,
          label: llm.label,
          toolCount: TOOLS.length,
          protocol: 'MCP / JSON-RPC 2.0',
        });
      }

      if (req.method === 'POST' && url.pathname === '/api/assistant/chat') {
        const user = requireUser(req, res, context);
        if (!user) return;
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const message = typeof parsed.payload.message === 'string'
          ? parsed.payload.message.trim().slice(0, 2000) : '';
        if (!message) return sendErrors(res, 400, ['消息不能为空']);

        const history = Array.isArray(parsed.payload.history)
          ? parsed.payload.history.filter((turn) => (
            turn && (turn.role === 'user' || turn.role === 'assistant')
            && typeof turn.content === 'string'
          )).slice(-12).map((turn) => ({ role: turn.role, content: turn.content.slice(0, 2000) }))
          : [];

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        const send = (event) => {
          res.write(`data: ${JSON.stringify(event)}\n\n`);
        };
        let llm;
        try {
          llm = createLlm();
        } catch (error) {
          return sendErrors(res, 500, [error.message]);
        }

        // 对话只在当前页面会话内存在，不落库；切换账号后界面重置为空白。
        await runAgent({ message, history, user, db: context.db, emit: send, llm });
        return res.end();
      }

      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        return await sendStatic(res, join(PUBLIC_DIR, 'index.html'));
      }

      if (req.method === 'GET' && STATIC_FILES.has(url.pathname)) {
        return await sendStatic(res, STATIC_FILES.get(url.pathname));
      }

      return sendJson(res, 404, { error: 'Not found' });
    } catch {
      return sendJson(res, 500, { error: 'Internal error' });
    }
  });
}

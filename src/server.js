import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  IDENTITY_HEADER,
  ROLES,
  VIEWS,
  validateAdvance,
  validateComplete,
  validateCreate,
  validateCreateUser,
  validateResolve,
} from './contract.js';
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
import { createUser, disableUser, findActiveUser, listUsers, userExists } from './users.js';

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(SRC_DIR, '..', 'public');
const STATIC_FILES = new Map([
  ['/app.js', join(PUBLIC_DIR, 'app.js')],
  ['/style.css', join(PUBLIC_DIR, 'style.css')],
  ['/contract.js', join(SRC_DIR, 'contract.js')],
  ['/states.js', join(SRC_DIR, 'domain', 'states.js')],
]);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};
const MAX_BODY_BYTES = 64 * 1024;
const INVALID_BODY_ERRORS = ['请求体不是合法 JSON 或超过大小限制'];
const INVALID_IDENTITY_ERRORS = ['当前身份无效'];
const ADMIN_BLOCKED_ERRORS = ['管理员不参与正常代取流程'];
const ADMIN_ONLY_ERRORS = ['只有管理员可以执行此操作'];
const CLAIM_PATH = /^\/api\/errands\/(\d+)\/claim$/;
const ADVANCE_PATH = /^\/api\/errands\/(\d+)\/advance$/;
const COMPLETE_PATH = /^\/api\/errands\/(\d+)\/complete$/;
const CANCEL_PATH = /^\/api\/errands\/(\d+)\/cancel$/;
const DISPUTE_PATH = /^\/api\/errands\/(\d+)\/dispute$/;
const RESOLVE_PATH = /^\/api\/disputes\/(\d+)\/resolve$/;
const DISABLE_PATH = /^\/api\/users\/(\d+)\/disable$/;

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

function resolveUser(req, { db, publisherId }) {
  const raw = req.headers[IDENTITY_HEADER];
  if (raw === undefined) return findActiveUser(db, publisherId);
  const id = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  return findActiveUser(db, id);
}

function requireUser(req, res, context) {
  const user = resolveUser(req, context);
  if (!user) sendErrors(res, 400, INVALID_IDENTITY_ERRORS);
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
      if (req.method === 'GET' && url.pathname === '/api/users') {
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
        if (result.outcome === 'missing') return sendJson(res, 404, { error: 'Not found' });
        if (result.outcome === 'not-flagged') {
          return sendErrors(res, 409, ['该代取单尚未提请纠纷']);
        }
        if (result.outcome === 'already-settled') {
          return sendErrors(res, 409, ['该代取单已收场，无需仲裁']);
        }
        if (result.outcome === 'stale') {
          return sendErrors(res, 409, ['状态已变化，请刷新后重试']);
        }
        return sendJson(res, 200, result.detail);
      }

      if (req.method === 'POST' && url.pathname === '/api/errands') {
        const user = requireCampusUser(req, res, context);
        if (!user) return;
        const parsed = await parseBody(req, res);
        if (!parsed.ok) return;
        const { value, errors } = validateCreate(parsed.payload);
        if (errors.length) return sendErrors(res, 400, errors);
        return sendJson(res, 201, createErrand(context, value, user.id));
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
        if (result.outcome === 'missing') return sendJson(res, 404, { error: 'Not found' });
        if (result.outcome === 'own') {
          return sendErrors(res, 403, ['发单人不能抢自己的代取单']);
        }
        if (result.outcome === 'taken') return sendErrors(res, 409, ['该代取单已被接单']);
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
        if (result.outcome === 'missing') return sendJson(res, 404, { error: 'Not found' });
        if (result.outcome === 'not-assignee') {
          return sendErrors(res, 403, ['只有接单人可以推进状态']);
        }
        if (result.outcome === 'illegal') return sendErrors(res, 409, ['非法状态流转']);
        if (result.outcome === 'stale') {
          return sendErrors(res, 409, ['状态已变化，请刷新后重试']);
        }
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
        if (result.outcome === 'missing') return sendJson(res, 404, { error: 'Not found' });
        if (result.outcome === 'not-assignee') {
          return sendErrors(res, 403, ['只有接单人可以确认完成']);
        }
        if (result.outcome === 'not-delivered') {
          return sendErrors(res, 409, ['只有已送达的代取单可以确认完成']);
        }
        if (result.outcome === 'wrong-code') {
          return sendErrors(res, 400, ['送达确认码不正确，请重试']);
        }
        if (result.outcome === 'stale') {
          return sendErrors(res, 409, ['状态已变化，请刷新后重试']);
        }
        return sendJson(res, 200, result.detail);
      }

      const dispute = req.method === 'POST' && DISPUTE_PATH.exec(url.pathname);
      if (dispute) {
        const user = requireCampusUser(req, res, context);
        if (!user) return;
        const result = raiseDispute(context, Number(dispute[1]), user.id);
        if (result.outcome === 'missing') return sendJson(res, 404, { error: 'Not found' });
        if (result.outcome === 'not-party') {
          return sendErrors(res, 403, ['只有该代取单的发单人或接单人可以提请纠纷']);
        }
        if (result.outcome === 'already-settled') {
          return sendErrors(res, 409, ['该代取单不在可提请纠纷的状态']);
        }
        return sendJson(res, 200, result.detail);
      }

      const cancel = req.method === 'POST' && CANCEL_PATH.exec(url.pathname);
      if (cancel) {
        const user = requireCampusUser(req, res, context);
        if (!user) return;
        const result = cancelErrand(context, Number(cancel[1]), user.id);
        if (result.outcome === 'missing') return sendJson(res, 404, { error: 'Not found' });
        if (result.outcome === 'not-publisher') {
          return sendErrors(res, 403, ['只有发单人可以取消代取单']);
        }
        if (result.outcome === 'already-settled') {
          return sendErrors(res, 409, ['接单之后不能自行取消，请提请管理员仲裁']);
        }
        return sendJson(res, 200, result.detail);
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

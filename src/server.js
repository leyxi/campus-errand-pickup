import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  IDENTITY_HEADER,
  ROLES,
  VIEWS,
  validateCreate,
  validateCreateUser,
} from './contract.js';
import { createErrand, listErrands } from './errands.js';
import { listMessages } from './messages.js';
import { createUser, findActiveUser, listUsers, userExists } from './users.js';

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(SRC_DIR, '..', 'public');
const STATIC_FILES = new Map([
  ['/app.js', join(PUBLIC_DIR, 'app.js')],
  ['/style.css', join(PUBLIC_DIR, 'style.css')],
  ['/contract.js', join(SRC_DIR, 'contract.js')],
]);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};
const MAX_BODY_BYTES = 64 * 1024;

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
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

function resolveUser(req, { db, publisherId }) {
  const raw = req.headers[IDENTITY_HEADER];
  if (raw === undefined) return findActiveUser(db, publisherId);
  const id = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  return findActiveUser(db, id);
}

export function createAppServer(context) {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/api/users') {
        return sendJson(res, 200, listUsers(context.db));
      }

      if (req.method === 'POST' && url.pathname === '/api/users') {
        let payload;
        try {
          payload = await readJson(req);
        } catch {
          return sendJson(res, 400, { errors: ['请求体不是合法 JSON 或超过大小限制'] });
        }
        const { value, errors } = validateCreateUser(payload);
        if (errors.length) return sendJson(res, 400, { errors });
        if (userExists(context.db, value)) {
          return sendJson(res, 400, { errors: ['学号或校园邮箱已存在'] });
        }
        return sendJson(res, 201, createUser(context.db, value));
      }

      if (req.method === 'GET' && url.pathname === '/api/messages') {
        const user = resolveUser(req, context);
        if (!user) return sendJson(res, 400, { errors: ['当前身份无效'] });
        return sendJson(res, 200, listMessages(context.db, user.id));
      }

      if (req.method === 'POST' && url.pathname === '/api/errands') {
        const user = resolveUser(req, context);
        if (!user) return sendJson(res, 400, { errors: ['当前身份无效'] });
        if (user.role !== ROLES.CAMPUS_USER) {
          return sendJson(res, 403, { errors: ['管理员不参与正常代取流程'] });
        }
        let payload;
        try {
          payload = await readJson(req);
        } catch {
          return sendJson(res, 400, { errors: ['请求体不是合法 JSON 或超过大小限制'] });
        }
        const { value, errors } = validateCreate(payload);
        if (errors.length) return sendJson(res, 400, { errors });
        return sendJson(res, 201, createErrand(context, value, user.id));
      }

      if (req.method === 'GET' && url.pathname === '/api/errands') {
        const user = resolveUser(req, context);
        if (!user) return sendJson(res, 400, { errors: ['当前身份无效'] });
        const view = url.searchParams.get('view') === VIEWS.MINE ? VIEWS.MINE : VIEWS.HALL;
        return sendJson(res, 200, listErrands(context, view, user.id));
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

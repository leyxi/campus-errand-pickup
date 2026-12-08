import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_PASSWORD, issueTokenForUser } from '../src/auth.js';
import { ROLES } from '../src/contract.js';
import { ensureSeedUsers, openDatabase, SEED_USERS } from '../src/db.js';
import { createAppServer } from '../src/server.js';

let tokenByUser = new Map();

export function bindTokens(db, users) {
  for (const user of users) tokenByUser.set(user.id, issueTokenForUser(db, user.id));
  return tokenByUser;
}

export function as(userId, options = {}) {
  const token = tokenByUser.get(Number(userId));
  return {
    ...options,
    headers: {
      ...(options.headers ?? {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  };
}

export async function signIn(base, campusEmail, password = DEFAULT_PASSWORD) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ campusEmail, password }),
  });
  return { response, body: await response.json() };
}

export function validPayload() {
  return {
    pickupPoint: '校内快递驿站 A',
    deliveryPoint: '3 号宿舍楼下',
    pickupCode: '8-3-2041',
    shelfNo: 'B12-07',
    recipientName: '张三',
    reward: 3,
  };
}

export async function startTestServer(prefix = 'campus-errand-') {
  const tempDir = await mkdtemp(join(tmpdir(), prefix));
  const dbFile = join(tempDir, 'test.db');
  const db = openDatabase(dbFile);
  const users = ensureSeedUsers(db);
  const campusUsers = users.filter((user) => user.role === ROLES.CAMPUS_USER);
  const admin = users.find((user) => user.role === ROLES.ADMIN);
  const tokens = bindTokens(db, users);
  const server = createAppServer({ db, defaultUserId: campusUsers[0].id });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    base: `http://127.0.0.1:${server.address().port}`,
    db,
    dbFile,
    users,
    campusUsers,
    admin,
    tokens: tokenByUser,
    credentials: users.map((user, index) => ({
      userId: user.id,
      campusEmail: SEED_USERS[index].campusEmail,
      password: SEED_USERS[index].password ?? DEFAULT_PASSWORD,
    })),
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

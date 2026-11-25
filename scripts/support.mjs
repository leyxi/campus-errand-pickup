import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDENTITY_HEADER, ROLES } from '../src/contract.js';
import { ensureSeedUsers, openDatabase } from '../src/db.js';
import { createAppServer } from '../src/server.js';

export function as(userId, options = {}) {
  return {
    ...options,
    headers: { ...(options.headers ?? {}), [IDENTITY_HEADER]: String(userId) },
  };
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
  const server = createAppServer({ db, defaultUserId: campusUsers[0].id });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    base: `http://127.0.0.1:${server.address().port}`,
    db,
    dbFile,
    users,
    campusUsers,
    admin,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

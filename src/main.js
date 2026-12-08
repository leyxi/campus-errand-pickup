import './load-env.js';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ensureDefaultUser, openDatabase } from './db.js';
import { createAppServer } from './server.js';

const dbPath = process.env.ERRAND_DB ?? join(process.cwd(), 'data', 'errand.db');
mkdirSync(dirname(dbPath), { recursive: true });

const db = openDatabase(dbPath);
const defaultUserId = ensureDefaultUser(db);
const port = Number(process.env.PORT ?? 3000);

createAppServer({ db, defaultUserId }).listen(port, '127.0.0.1', () => {
  console.log(`校园跑腿代取系统已启动：http://127.0.0.1:${port}`);
});

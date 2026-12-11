import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_PASSWORD, hashPassword } from './auth.js';
import { ROLES, toUserSummary } from './contract.js';
import { ensureSeedBalances, ensureWallets } from './wallet.js';

export const SEED_USERS = Object.freeze([
  Object.freeze({ studentNo: '20260001', campusEmail: 'aaa', displayName: '校园用户 U1', role: ROLES.CAMPUS_USER, password: '123' }),
  Object.freeze({ studentNo: '20260002', campusEmail: 'bbb', displayName: '校园用户 U2', role: ROLES.CAMPUS_USER, password: '123' }),
  Object.freeze({ studentNo: '20260003', campusEmail: 'ccc', displayName: '校园用户 U3', role: ROLES.CAMPUS_USER, password: '123' }),
  Object.freeze({ studentNo: '90000001', campusEmail: 'admin', displayName: '管理员', role: ROLES.ADMIN, password: 'admin' }),
]);

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS campus_user (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  student_no    TEXT    NOT NULL UNIQUE,
  campus_email  TEXT    NOT NULL UNIQUE,
  display_name  TEXT    NOT NULL,
  password_hash TEXT,
  role          TEXT    NOT NULL DEFAULT '校园用户' CHECK (role IN ('校园用户', '管理员')),
  disabled      INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  created_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS session (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES campus_user(id),
  created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS errand_order (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  publisher_id    INTEGER NOT NULL REFERENCES campus_user(id),
  assignee_id     INTEGER REFERENCES campus_user(id),
  status          TEXT    NOT NULL DEFAULT '待接单',
  pickup_point    TEXT    NOT NULL,
  delivery_point  TEXT    NOT NULL,
  pickup_code     TEXT    NOT NULL,
  shelf_no        TEXT    NOT NULL,
  recipient_name  TEXT    NOT NULL,
  reward          REAL    NOT NULL DEFAULT 0 CHECK (reward >= 0),
  delivery_code   TEXT    NOT NULL,
  category        TEXT    NOT NULL DEFAULT '快递',
  admin_note      TEXT,
  dispute_flag    INTEGER NOT NULL DEFAULT 0,
  frozen_amount   REAL    NOT NULL DEFAULT 0 CHECK (frozen_amount >= 0),
  settled         INTEGER NOT NULL DEFAULT 0 CHECK (settled IN (0, 1)),
  created_at      TEXT    NOT NULL,
  updated_at      TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS message (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES campus_user(id),
  errand_id   INTEGER REFERENCES errand_order(id),
  body        TEXT    NOT NULL,
  created_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS wallet_account (
  user_id    INTEGER PRIMARY KEY REFERENCES campus_user(id),
  balance    REAL    NOT NULL DEFAULT 0 CHECK (balance >= 0),
  frozen     REAL    NOT NULL DEFAULT 0 CHECK (frozen >= 0),
  updated_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS topup_request (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES campus_user(id),
  amount      REAL    NOT NULL CHECK (amount > 0),
  status      TEXT    NOT NULL DEFAULT '待审批' CHECK (status IN ('待审批', '已批准', '已拒绝')),
  review_note TEXT,
  created_at  TEXT    NOT NULL,
  reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS wallet_entry (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES campus_user(id),
  amount        REAL    NOT NULL,
  kind          TEXT    NOT NULL CHECK (kind IN ('充值', '冻结', '解冻', '划转', '退回')),
  errand_id     INTEGER REFERENCES errand_order(id),
  balance_after REAL    NOT NULL,
  note          TEXT,
  created_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS review (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  errand_id   INTEGER NOT NULL REFERENCES errand_order(id),
  reviewer_id INTEGER NOT NULL REFERENCES campus_user(id),
  reviewee_id INTEGER NOT NULL REFERENCES campus_user(id),
  stars       INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment     TEXT    NOT NULL,
  created_at  TEXT    NOT NULL,
  UNIQUE (errand_id, reviewer_id)
);
`;

const ADDED_COLUMNS = Object.freeze([
  { table: 'errand_order', name: 'admin_note', statement: 'ALTER TABLE errand_order ADD COLUMN admin_note TEXT' },
  { table: 'errand_order', name: 'dispute_flag', statement: 'ALTER TABLE errand_order ADD COLUMN dispute_flag INTEGER NOT NULL DEFAULT 0' },
  { table: 'campus_user', name: 'password_hash', statement: 'ALTER TABLE campus_user ADD COLUMN password_hash TEXT' },
  { table: 'errand_order', name: 'frozen_amount', statement: 'ALTER TABLE errand_order ADD COLUMN frozen_amount REAL NOT NULL DEFAULT 0' },
  { table: 'errand_order', name: 'settled', statement: 'ALTER TABLE errand_order ADD COLUMN settled INTEGER NOT NULL DEFAULT 0' },
]);

function ensureAddedColumns(db) {
  for (const { table, name, statement } of ADDED_COLUMNS) {
    const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name));
    if (!existing.has(name)) db.exec(statement);
  }
}

export function openDatabase(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  ensureAddedColumns(db);
  ensureWallets(db);
  return db;
}

export function ensureSeedUsers(db) {
  const now = new Date().toISOString();
  const insert = db.prepare(`
    INSERT OR IGNORE INTO campus_user
      (student_no, campus_email, display_name, password_hash, role, disabled, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `);
  const fillMissingHash = db.prepare(`
    UPDATE campus_user SET password_hash = ?
     WHERE campus_email = ? AND password_hash IS NULL
  `);
  const findByStudentNo = db.prepare('SELECT * FROM campus_user WHERE student_no = ?');
  const findByEmail = db.prepare('SELECT id FROM campus_user WHERE campus_email = ?');
  const syncLegacySeed = db.prepare(`
    UPDATE campus_user SET campus_email = ?, password_hash = ?, display_name = ?, role = ?
     WHERE id = ?
  `);
  for (const user of SEED_USERS) {
    const hash = hashPassword(user.password ?? DEFAULT_PASSWORD);
    const existing = findByStudentNo.get(user.studentNo);
    if (existing) {
      if (existing.campus_email === user.campusEmail) {
        fillMissingHash.run(hash, user.campusEmail);
      } else {
        const conflict = findByEmail.get(user.campusEmail);
        if (!conflict || conflict.id === existing.id) {
          syncLegacySeed.run(user.campusEmail, hash, user.displayName, user.role, existing.id);
        }
      }
      continue;
    }
    insert.run(user.studentNo, user.campusEmail, user.displayName, hash, user.role, now);
    fillMissingHash.run(hash, user.campusEmail);
  }
  ensureWallets(db);
  ensureSeedBalances(db, listUserRows(db).filter((user) => user.role === ROLES.CAMPUS_USER));
  return listUserRows(db).map(toUserSummary);
}

export function ensureDefaultUser(db) {
  return ensureSeedUsers(db).find((user) => user.role === ROLES.CAMPUS_USER).id;
}

export function listUserRows(db) {
  return db.prepare('SELECT * FROM campus_user ORDER BY id').all();
}

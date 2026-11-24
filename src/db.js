import { DatabaseSync } from 'node:sqlite';
import { ROLES, toUserSummary } from './contract.js';

export const SEED_USERS = Object.freeze([
  Object.freeze({ studentNo: '20260001', campusEmail: 'u1@campus.edu', displayName: '校园用户 U1', role: ROLES.CAMPUS_USER }),
  Object.freeze({ studentNo: '20260002', campusEmail: 'u2@campus.edu', displayName: '校园用户 U2', role: ROLES.CAMPUS_USER }),
  Object.freeze({ studentNo: '20260003', campusEmail: 'u3@campus.edu', displayName: '校园用户 U3', role: ROLES.CAMPUS_USER }),
  Object.freeze({ studentNo: '90000001', campusEmail: 'admin@campus.edu', displayName: '管理员', role: ROLES.ADMIN }),
]);

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS campus_user (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  student_no    TEXT    NOT NULL UNIQUE,
  campus_email  TEXT    NOT NULL UNIQUE,
  display_name  TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT '校园用户' CHECK (role IN ('校园用户', '管理员')),
  disabled      INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  created_at    TEXT    NOT NULL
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
`;

const ADDED_COLUMNS = Object.freeze({
  admin_note: 'ALTER TABLE errand_order ADD COLUMN admin_note TEXT',
  dispute_flag: 'ALTER TABLE errand_order ADD COLUMN dispute_flag INTEGER NOT NULL DEFAULT 0',
});

function ensureErrandColumns(db) {
  const existing = new Set(
    db.prepare('PRAGMA table_info(errand_order)').all().map((row) => row.name),
  );
  for (const [name, statement] of Object.entries(ADDED_COLUMNS)) {
    if (!existing.has(name)) db.exec(statement);
  }
}

export function openDatabase(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  ensureErrandColumns(db);
  return db;
}

export function ensureSeedUsers(db) {
  const now = new Date().toISOString();
  const insert = db.prepare(`
    INSERT OR IGNORE INTO campus_user
      (student_no, campus_email, display_name, role, disabled, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
  `);
  for (const user of SEED_USERS) {
    insert.run(user.studentNo, user.campusEmail, user.displayName, user.role, now);
  }
  return listUserRows(db).map(toUserSummary);
}

export function ensureDefaultUser(db) {
  return ensureSeedUsers(db).find((user) => user.role === ROLES.CAMPUS_USER).id;
}

export function listUserRows(db) {
  return db.prepare('SELECT * FROM campus_user ORDER BY id').all();
}

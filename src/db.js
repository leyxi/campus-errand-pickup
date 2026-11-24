import { DatabaseSync } from 'node:sqlite';

export const DEFAULT_USER = Object.freeze({
  studentNo: '20260001',
  campusEmail: 'demo@campus.edu',
  displayName: '校园用户 U1',
});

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

export function openDatabase(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

export function ensureDefaultUser(db) {
  const existing = db
    .prepare('SELECT id FROM campus_user WHERE student_no = ?')
    .get(DEFAULT_USER.studentNo);
  if (existing) return existing.id;

  const result = db
    .prepare(`
      INSERT INTO campus_user
        (student_no, campus_email, display_name, role, disabled, created_at)
      VALUES (?, ?, ?, '校园用户', 0, ?)
    `)
    .run(
      DEFAULT_USER.studentNo,
      DEFAULT_USER.campusEmail,
      DEFAULT_USER.displayName,
      new Date().toISOString(),
    );
  return Number(result.lastInsertRowid);
}

import { hashPassword } from './auth.js';
import { ROLES, toUserSummary } from './contract.js';
import { listUserRows } from './db.js';
import { ensureWallets } from './wallet.js';

export function listUsers(db) {
  return listUserRows(db).map(toUserSummary);
}

export function findActiveUser(db, id) {
  const row = db
    .prepare('SELECT * FROM campus_user WHERE id = ? AND disabled = 0')
    .get(id);
  return row ? toUserSummary(row) : null;
}

export function userExists(db, value) {
  return Boolean(
    db.prepare('SELECT 1 FROM campus_user WHERE student_no = ? OR campus_email = ?')
      .get(value.studentNo, value.campusEmail),
  );
}

export function createUser(db, value) {
  const result = db.prepare(`
    INSERT INTO campus_user
      (student_no, campus_email, display_name, password_hash, role, disabled, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `).run(
    value.studentNo,
    value.campusEmail,
    value.displayName,
    hashPassword(value.password),
    ROLES.CAMPUS_USER,
    new Date().toISOString(),
  );
  ensureWallets(db);
  return findActiveUser(db, Number(result.lastInsertRowid));
}

export function registerUser(db, value) {
  let studentNo = 20260001;
  while (db.prepare('SELECT 1 FROM campus_user WHERE student_no = ?').get(String(studentNo))) {
    studentNo += 1;
  }
  return createUser(db, {
    studentNo: String(studentNo),
    campusEmail: value.account,
    displayName: value.account,
    password: value.password,
  });
}

export function disableUser(db, id) {
  const result = db.prepare(`
    UPDATE campus_user SET disabled = 1
     WHERE id = ? AND role = ? AND disabled = 0
  `).run(id, ROLES.CAMPUS_USER);
  return result.changes > 0;
}

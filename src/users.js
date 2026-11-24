import { ROLES, toUserSummary } from './contract.js';
import { listUserRows } from './db.js';

export function listUsers(db) {
  return listUserRows(db)
    .filter((row) => row.disabled === 0)
    .map(toUserSummary);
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
      (student_no, campus_email, display_name, role, disabled, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
  `).run(
    value.studentNo,
    value.campusEmail,
    value.displayName,
    ROLES.CAMPUS_USER,
    new Date().toISOString(),
  );
  return findActiveUser(db, Number(result.lastInsertRowid));
}

export function disableUser(db, id) {
  const result = db.prepare(`
    UPDATE campus_user SET disabled = 1
     WHERE id = ? AND role = ? AND disabled = 0
  `).run(id, ROLES.CAMPUS_USER);
  return result.changes > 0;
}

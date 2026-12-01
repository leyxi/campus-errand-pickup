import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { toUserSummary } from './contract.js';

export const DEFAULT_PASSWORD = 'campus123';

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length === 0) return false;
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function login(db, campusEmail, password) {
  const row = db.prepare(
    'SELECT * FROM campus_user WHERE campus_email = ? AND disabled = 0',
  ).get(campusEmail);
  if (!row || !verifyPassword(password, row.password_hash)) return null;

  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO session (token, user_id, created_at) VALUES (?, ?, ?)')
    .run(token, row.id, new Date().toISOString());
  return { token, user: toUserSummary(row) };
}

export function issueTokenForUser(db, userId) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO session (token, user_id, created_at) VALUES (?, ?, ?)')
    .run(token, userId, new Date().toISOString());
  return token;
}

export function userForToken(db, token) {
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.* FROM session s JOIN campus_user u ON u.id = s.user_id
     WHERE s.token = ? AND u.disabled = 0
  `).get(token);
  return row ? toUserSummary(row) : null;
}

export function logout(db, token) {
  return db.prepare('DELETE FROM session WHERE token = ?').run(token).changes > 0;
}

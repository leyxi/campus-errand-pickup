import { toMessageSummary } from './contract.js';

export function recordMessage(db, userId, errandId, body) {
  db.prepare(`
    INSERT INTO message (user_id, errand_id, body, created_at)
    VALUES (?, ?, ?, ?)
  `).run(userId, errandId, body, new Date().toISOString());
}

export function listMessages(db, userId) {
  return db.prepare(`
    SELECT * FROM message WHERE user_id = ? ORDER BY created_at DESC, id DESC
  `).all(userId).map(toMessageSummary);
}

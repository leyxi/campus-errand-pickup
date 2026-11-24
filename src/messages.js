import { toMessageSummary } from './contract.js';
import { STATES } from './domain/states.js';

export function recordStatusChange(db, { userId, errandId, fromState = null, toState }) {
  if (!STATES.includes(toState)) {
    throw new RangeError(`未知状态：${toState}`);
  }
  const body = `代取单 #${errandId} 状态变化：${fromState ?? '新建'} → ${toState}`;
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

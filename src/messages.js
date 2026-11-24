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

export function notifyStatusChange(db, {
  publisherId,
  assigneeId = null,
  errandId,
  fromState = null,
  toState,
}) {
  const recipients = new Set([publisherId]);
  if (assigneeId !== null) recipients.add(assigneeId);
  for (const userId of recipients) {
    recordStatusChange(db, { userId, errandId, fromState, toState });
  }
}

export function listMessages(db, userId) {
  return db.prepare(`
    SELECT * FROM message WHERE user_id = ? ORDER BY created_at DESC, id DESC
  `).all(userId).map(toMessageSummary);
}

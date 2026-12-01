import { toReviewSummary } from './contract.js';
import { COMPLETED_STATE } from './domain/states.js';

export function createReview(db, errandId, reviewerId, stars, comment) {
  const row = db.prepare('SELECT * FROM errand_order WHERE id = ?').get(errandId);
  if (!row) return { outcome: 'missing' };
  if (row.status !== COMPLETED_STATE) return { outcome: 'not-completed' };
  if (row.publisher_id !== reviewerId && row.assignee_id !== reviewerId) {
    return { outcome: 'not-party' };
  }
  const revieweeId = row.publisher_id === reviewerId ? row.assignee_id : row.publisher_id;
  if (revieweeId === null || revieweeId === reviewerId) return { outcome: 'self' };

  const duplicate = db.prepare(
    'SELECT 1 FROM review WHERE errand_id = ? AND reviewer_id = ?',
  ).get(errandId, reviewerId);
  if (duplicate) return { outcome: 'duplicate' };

  const now = new Date().toISOString();
  const result = db.prepare(`
    INSERT INTO review (errand_id, reviewer_id, reviewee_id, stars, comment, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(errandId, reviewerId, revieweeId, stars, comment, now);
  const created = db.prepare('SELECT * FROM review WHERE id = ?')
    .get(Number(result.lastInsertRowid));
  return { outcome: 'ok', detail: toReviewSummary(created) };
}

export function listReviewables(db, userId) {
  const rows = db.prepare(`
    SELECT o.* FROM errand_order o
     WHERE o.status = ? AND (o.publisher_id = ? OR o.assignee_id = ?)
       AND NOT EXISTS (
         SELECT 1 FROM review r WHERE r.errand_id = o.id AND r.reviewer_id = ?
       )
     ORDER BY o.updated_at DESC, o.id DESC
  `).all(COMPLETED_STATE, userId, userId, userId);
  return rows.map((row) => ({
    id: row.id,
    counterpartyId: row.publisher_id === userId ? row.assignee_id : row.publisher_id,
    status: row.status,
  }));
}

export function listReviewsForUser(db, userId) {
  const rows = db.prepare(`
    SELECT r.*, CASE WHEN r.reviewer_id = ? THEN '我发出' ELSE '我收到' END AS direction
      FROM review r
     WHERE r.reviewer_id = ? OR r.reviewee_id = ?
     ORDER BY r.created_at DESC, r.id DESC
  `).all(userId, userId, userId);
  return rows.map((row) => ({ ...toReviewSummary(row), direction: row.direction }));
}

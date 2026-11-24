import { randomInt } from 'node:crypto';
import { toSummary } from './contract.js';
import { STATES } from './domain/states.js';

const INSERT_SQL = `
  INSERT INTO errand_order
    (publisher_id, status, pickup_point, delivery_point, pickup_code, shelf_no,
     recipient_name, reward, delivery_code, category, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '快递', ?, ?)
`;

function generateDeliveryCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

function rowToSummary(row) {
  return toSummary({
    id: row.id,
    status: row.status,
    pickupPoint: row.pickup_point,
    deliveryPoint: row.delivery_point,
    reward: row.reward,
    createdAt: row.created_at,
  });
}

export function createErrand(db, value, publisherId) {
  const now = new Date().toISOString();
  const result = db.prepare(INSERT_SQL).run(
    publisherId,
    STATES[0],
    value.pickupPoint,
    value.deliveryPoint,
    value.pickupCode,
    value.shelfNo,
    value.recipientName,
    value.reward,
    generateDeliveryCode(),
    now,
    now,
  );
  const row = db
    .prepare('SELECT * FROM errand_order WHERE id = ?')
    .get(Number(result.lastInsertRowid));
  return rowToSummary(row);
}

export function listErrands(db, view, publisherId) {
  const rows = view === 'mine'
    ? db.prepare(
        'SELECT * FROM errand_order WHERE publisher_id = ? ORDER BY created_at DESC, id DESC',
      ).all(publisherId)
    : db.prepare(
        "SELECT * FROM errand_order WHERE status = '待接单' ORDER BY created_at DESC, id DESC",
      ).all();
  return rows.map(rowToSummary);
}

import { randomInt } from 'node:crypto';
import { toMineDetail, toSummary, VIEWS } from './contract.js';
import { INITIAL_STATE } from './domain/states.js';
import { recordStatusChange } from './messages.js';

const INSERT_SQL = `
  INSERT INTO errand_order
    (publisher_id, status, pickup_point, delivery_point, pickup_code, shelf_no,
     recipient_name, reward, delivery_code, category, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '快递', ?, ?)
`;

function generateDeliveryCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function createErrand({ db }, value, publisherId) {
  const now = new Date().toISOString();
  const result = db.prepare(INSERT_SQL).run(
    publisherId,
    INITIAL_STATE,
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
  const summary = toSummary(row);

  recordStatusChange(db, {
    userId: publisherId,
    errandId: summary.id,
    fromState: null,
    toState: summary.status,
  });
  return summary;
}

export function listErrands({ db }, view, publisherId) {
  if (view === VIEWS.MINE) {
    return db.prepare(
      'SELECT * FROM errand_order WHERE publisher_id = ? ORDER BY created_at DESC, id DESC',
    ).all(publisherId).map(toMineDetail);
  }
  return db.prepare(
    'SELECT * FROM errand_order WHERE status = ? ORDER BY created_at DESC, id DESC',
  ).all(INITIAL_STATE).map(toSummary);
}

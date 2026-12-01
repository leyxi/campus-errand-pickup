import { randomInt } from 'node:crypto';
import {
  toDisputeSummary,
  toErrandDetail,
  toMineDetail,
  toSummary,
  VIEWS,
} from './contract.js';
import {
  ADVANCE_TARGETS,
  canTransition,
  CANCELLED_STATE,
  CLAIMED_STATE,
  COMPLETED_STATE,
  DELIVERED_STATE,
  DISPUTE_STATES,
  INITIAL_STATE,
} from './domain/states.js';
import { notifyStatusChange } from './messages.js';
import { freezeReward, getWallet, releaseFrozen, settleReward } from './wallet.js';

const INSERT_SQL = `
  INSERT INTO errand_order
    (publisher_id, status, pickup_point, delivery_point, pickup_code, shelf_no,
     recipient_name, reward, frozen_amount, settled, delivery_code, category, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, '快递', ?, ?)
`;

const CLAIM_SQL = `
  UPDATE errand_order
     SET assignee_id = ?, status = ?, updated_at = ?
   WHERE id = ? AND status = ? AND assignee_id IS NULL AND publisher_id <> ?
`;

const ADVANCE_SQL = `
  UPDATE errand_order
     SET status = ?, updated_at = ?
   WHERE id = ? AND status = ? AND assignee_id = ?
`;

const COMPLETE_SQL = `
  UPDATE errand_order
     SET status = ?, updated_at = ?
   WHERE id = ? AND status = ? AND assignee_id = ? AND delivery_code = ?
`;

const CANCEL_SQL = `
  UPDATE errand_order
     SET status = ?, updated_at = ?
   WHERE id = ? AND status = ? AND publisher_id = ?
`;

const RAISE_DISPUTE_SQL = `
  UPDATE errand_order SET dispute_flag = 1, updated_at = ?
   WHERE id = ? AND assignee_id IS NOT NULL AND status IN (?, ?, ?)
     AND (publisher_id = ? OR assignee_id = ?)
`;

const RESOLVE_SQL = `
  UPDATE errand_order
     SET status = ?, admin_note = ?, updated_at = ?
   WHERE id = ? AND dispute_flag = 1 AND assignee_id IS NOT NULL AND status IN (?, ?, ?)
`;

const VIEW_QUERIES = Object.freeze({
  [VIEWS.HALL]: { where: 'status = ?', param: () => INITIAL_STATE, toResponse: toSummary },
  [VIEWS.MINE]: { where: 'publisher_id = ?', param: (userId) => userId, toResponse: toMineDetail },
  [VIEWS.ASSIGNED]: { where: 'assignee_id = ?', param: (userId) => userId, toResponse: toErrandDetail },
});

function generateDeliveryCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

function findRow(db, id) {
  return db.prepare('SELECT * FROM errand_order WHERE id = ?').get(id);
}

function tx(db, action) {
  db.exec('BEGIN');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function notify(db, row, fromState, toState) {
  notifyStatusChange(db, {
    publisherId: row.publisher_id,
    assigneeId: row.assignee_id,
    errandId: row.id,
    fromState,
    toState,
  });
}

function settled(db, errandId, fromState, toState, project) {
  const updated = findRow(db, errandId);
  notify(db, updated, fromState, toState);
  return { outcome: 'ok', detail: project(updated) };
}

export function createErrand({ db }, value, publisherId) {
  return tx(db, () => {
    const wallet = getWallet(db, publisherId);
    if (!wallet || wallet.balance < value.reward) return { outcome: 'insufficient-balance' };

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
      value.reward,
      generateDeliveryCode(),
      now,
      now,
    );
    const errandId = Number(result.lastInsertRowid);
    freezeReward(db, publisherId, value.reward, errandId);
    const row = findRow(db, errandId);
    notify(db, row, null, INITIAL_STATE);
    return toSummary(row);
  });
}

export function listErrands({ db }, view, userId) {
  const query = VIEW_QUERIES[view] ?? VIEW_QUERIES[VIEWS.HALL];
  const rows = db.prepare(
    `SELECT * FROM errand_order WHERE ${query.where} ORDER BY created_at DESC, id DESC`,
  ).all(query.param(userId));
  return rows.map(query.toResponse);
}

export function claimErrand({ db }, errandId, userId) {
  const result = db.prepare(CLAIM_SQL).run(
    userId,
    CLAIMED_STATE,
    new Date().toISOString(),
    errandId,
    INITIAL_STATE,
    userId,
  );
  if (result.changes === 0) {
    const row = findRow(db, errandId);
    if (!row) return { outcome: 'missing' };
    if (row.publisher_id === userId) return { outcome: 'own' };
    return { outcome: 'taken' };
  }

  return settled(db, errandId, INITIAL_STATE, CLAIMED_STATE, toErrandDetail);
}

export function advanceErrand({ db }, errandId, userId, toState) {
  const row = findRow(db, errandId);
  if (!row) return { outcome: 'missing' };
  if (row.assignee_id !== userId) return { outcome: 'not-assignee' };
  if (!ADVANCE_TARGETS.includes(toState) || !canTransition(row.status, toState)) {
    return { outcome: 'illegal' };
  }

  const result = db.prepare(ADVANCE_SQL).run(
    toState,
    new Date().toISOString(),
    errandId,
    row.status,
    userId,
  );
  if (result.changes === 0) return { outcome: 'stale' };

  return settled(db, errandId, row.status, toState, toErrandDetail);
}

export function completeErrand({ db }, errandId, userId, code) {
  return tx(db, () => {
    const row = findRow(db, errandId);
    if (!row) return { outcome: 'missing' };
    if (row.assignee_id !== userId) return { outcome: 'not-assignee' };
    if (row.status !== DELIVERED_STATE) return { outcome: 'not-delivered' };
    if (row.delivery_code !== code) return { outcome: 'wrong-code' };

    const result = db.prepare(COMPLETE_SQL).run(
      COMPLETED_STATE,
      new Date().toISOString(),
      errandId,
      DELIVERED_STATE,
      userId,
      code,
    );
    if (result.changes === 0) return { outcome: 'stale' };
    if (row.frozen_amount > 0) {
      settleReward(db, row.publisher_id, row.assignee_id, row.frozen_amount, errandId);
      db.prepare('UPDATE errand_order SET frozen_amount = 0, settled = 1 WHERE id = ?')
        .run(errandId);
    }

    return settled(db, errandId, DELIVERED_STATE, COMPLETED_STATE, toErrandDetail);
  });
}

export function cancelErrand({ db }, errandId, userId) {
  return tx(db, () => {
    const row = findRow(db, errandId);
    const result = db.prepare(CANCEL_SQL).run(
      CANCELLED_STATE,
      new Date().toISOString(),
      errandId,
      INITIAL_STATE,
      userId,
    );
    if (result.changes === 0) {
      if (!row) return { outcome: 'missing' };
      if (row.publisher_id !== userId) return { outcome: 'not-publisher' };
      return { outcome: 'already-settled' };
    }
    if (row.frozen_amount > 0) {
      releaseFrozen(db, row.publisher_id, row.frozen_amount, errandId);
      db.prepare('UPDATE errand_order SET frozen_amount = 0 WHERE id = ?').run(errandId);
    }

    return settled(db, errandId, INITIAL_STATE, CANCELLED_STATE, toErrandDetail);
  });
}

export function raiseDispute({ db }, errandId, userId) {
  const row = findRow(db, errandId);
  if (!row) return { outcome: 'missing' };
  if (row.publisher_id !== userId && row.assignee_id !== userId) {
    return { outcome: 'not-party' };
  }
  if (!DISPUTE_STATES.includes(row.status)) return { outcome: 'already-settled' };
  db.prepare(RAISE_DISPUTE_SQL).run(
    new Date().toISOString(),
    errandId,
    ...DISPUTE_STATES,
    userId,
    userId,
  );
  return { outcome: 'ok', detail: toDisputeSummary(findRow(db, errandId)) };
}

export function listDisputes({ db }) {
  return db.prepare(`
    SELECT * FROM errand_order
     WHERE dispute_flag = 1 AND assignee_id IS NOT NULL AND status IN (?, ?, ?)
     ORDER BY created_at DESC, id DESC
  `).all(...DISPUTE_STATES).map(toDisputeSummary);
}

export function resolveDispute({ db }, errandId, outcome, note) {
  return tx(db, () => {
    const row = findRow(db, errandId);
    if (!row) return { outcome: 'missing' };
    if (row.dispute_flag !== 1) return { outcome: 'not-flagged' };
    if (!DISPUTE_STATES.includes(row.status)) return { outcome: 'already-settled' };

    const result = db.prepare(RESOLVE_SQL).run(
      outcome,
      note,
      new Date().toISOString(),
      errandId,
      ...DISPUTE_STATES,
    );
    if (result.changes === 0) return { outcome: 'stale' };
    if (row.frozen_amount > 0) {
      if (outcome === '已取消') {
        releaseFrozen(db, row.publisher_id, row.frozen_amount, errandId);
      } else {
        settleReward(db, row.publisher_id, row.assignee_id, row.frozen_amount, errandId);
      }
      db.prepare('UPDATE errand_order SET frozen_amount = 0, settled = 1 WHERE id = ?')
        .run(errandId);
    }

    return settled(db, errandId, row.status, outcome, toDisputeSummary);
  });
}

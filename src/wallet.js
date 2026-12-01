import { ROLES, toEntrySummary, toTopupSummary } from './contract.js';

export function ensureWallets(db) {
  db.prepare(`
    INSERT OR IGNORE INTO wallet_account (user_id, balance, frozen, updated_at)
    SELECT id, 0, 0, ? FROM campus_user
  `).run(new Date().toISOString());
}

export function getWallet(db, userId) {
  const row = db.prepare(
    'SELECT balance, frozen FROM wallet_account WHERE user_id = ?',
  ).get(userId);
  return row ? { balance: row.balance, frozen: row.frozen } : null;
}

function addEntry(db, userId, amount, kind, errandId, note) {
  const wallet = getWallet(db, userId);
  if (!wallet) throw new Error('钱包不存在');
  const balance = wallet.balance + amount;
  if (balance < 0) throw new Error('钱包余额不足');
  db.prepare('UPDATE wallet_account SET balance = ?, updated_at = ? WHERE user_id = ?')
    .run(balance, new Date().toISOString(), userId);
  db.prepare(`
    INSERT INTO wallet_entry (user_id, amount, kind, errand_id, balance_after, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, amount, kind, errandId ?? null, balance, note ?? '', new Date().toISOString());
  return balance;
}

export function listEntries(db, userId) {
  const rows = db.prepare(`
    SELECT * FROM wallet_entry WHERE user_id = ?
     ORDER BY created_at DESC, id DESC
  `).all(userId);
  return rows.map(toEntrySummary);
}

export function requestTopup(db, userId, amount) {
  const result = db.prepare(`
    INSERT INTO topup_request (user_id, amount, status, created_at)
    VALUES (?, ?, '待审批', ?)
  `).run(userId, amount, new Date().toISOString());
  return toTopupSummary(db.prepare('SELECT * FROM topup_request WHERE id = ?')
    .get(Number(result.lastInsertRowid)));
}

export function listMyTopups(db, userId, role) {
  const rows = role === ROLES.ADMIN
    ? db.prepare('SELECT * FROM topup_request ORDER BY created_at DESC, id DESC').all()
    : db.prepare('SELECT * FROM topup_request WHERE user_id = ? ORDER BY created_at DESC, id DESC')
      .all(userId);
  return rows.map(toTopupSummary);
}

export function ensureSeedBalances(db, users) {
  for (const user of users) {
    const marked = db.prepare(
      "SELECT 1 FROM wallet_entry WHERE user_id = ? AND note = '预置演示余额'",
    ).get(user.id);
    if (marked) continue;
    const now = new Date().toISOString();
    db.prepare('UPDATE wallet_account SET balance = 100, updated_at = ? WHERE user_id = ?')
      .run(now, user.id);
    db.prepare(`
      INSERT INTO wallet_entry (user_id, amount, kind, errand_id, balance_after, note, created_at)
      VALUES (?, 100, '充值', NULL, 100, '预置演示余额', ?)
    `).run(user.id, now);
  }
}

export function freezeReward(db, userId, amount, errandId) {
  const wallet = getWallet(db, userId);
  if (!wallet || wallet.balance < amount) throw new Error('钱包余额不足');
  const balance = wallet.balance - amount;
  const now = new Date().toISOString();
  db.prepare('UPDATE wallet_account SET balance = ?, frozen = ?, updated_at = ? WHERE user_id = ?')
    .run(balance, wallet.frozen + amount, now, userId);
  db.prepare(`
    INSERT INTO wallet_entry (user_id, amount, kind, errand_id, balance_after, note, created_at)
    VALUES (?, ?, '冻结', ?, ?, '发布代取单冻结报酬', ?)
  `).run(userId, -amount, errandId, balance, now);
}

export function releaseFrozen(db, userId, amount, errandId) {
  const wallet = getWallet(db, userId);
  if (!wallet || wallet.frozen < amount) throw new Error('冻结金额不足');
  const balance = wallet.balance + amount;
  const now = new Date().toISOString();
  db.prepare('UPDATE wallet_account SET balance = ?, frozen = ?, updated_at = ? WHERE user_id = ?')
    .run(balance, wallet.frozen - amount, now, userId);
  db.prepare(`
    INSERT INTO wallet_entry (user_id, amount, kind, errand_id, balance_after, note, created_at)
    VALUES (?, ?, '退回', ?, ?, '代取单收场退回冻结金额', ?)
  `).run(userId, amount, errandId, balance, now);
}

export function settleReward(db, payerId, payeeId, amount, errandId) {
  const payer = getWallet(db, payerId);
  const payee = getWallet(db, payeeId);
  if (!payer || !payee || payer.frozen < amount) throw new Error('冻结金额不足');
  const now = new Date().toISOString();
  db.prepare('UPDATE wallet_account SET frozen = ?, updated_at = ? WHERE user_id = ?')
    .run(payer.frozen - amount, now, payerId);
  db.prepare(`
    INSERT INTO wallet_entry (user_id, amount, kind, errand_id, balance_after, note, created_at)
    VALUES (?, ?, '划转', ?, ?, '代取单完成划出', ?)
  `).run(payerId, -amount, errandId, payer.balance, now);
  const payeeBalance = payee.balance + amount;
  db.prepare('UPDATE wallet_account SET balance = ?, updated_at = ? WHERE user_id = ?')
    .run(payeeBalance, now, payeeId);
  db.prepare(`
    INSERT INTO wallet_entry (user_id, amount, kind, errand_id, balance_after, note, created_at)
    VALUES (?, ?, '划转', ?, ?, '代取单完成划入', ?)
  `).run(payeeId, amount, errandId, payeeBalance, now);
}

export function reviewTopup(db, requestId, outcome, note) {
  const row = db.prepare('SELECT * FROM topup_request WHERE id = ?').get(requestId);
  if (!row) return { outcome: 'missing' };
  if (row.status !== '待审批') return { outcome: 'already-reviewed' };

  db.exec('BEGIN');
  try {
    if (outcome === '已批准') {
      addEntry(db, row.user_id, row.amount, '充值', null, note);
    }
    db.prepare(`
      UPDATE topup_request SET status = ?, review_note = ?, reviewed_at = ? WHERE id = ?
    `).run(outcome, note, new Date().toISOString(), requestId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return {
    outcome: 'ok',
    detail: toTopupSummary(db.prepare('SELECT * FROM topup_request WHERE id = ?').get(requestId)),
  };
}

export const TEXT_FIELDS = Object.freeze([
  'pickupPoint',
  'deliveryPoint',
  'pickupCode',
  'shelfNo',
  'recipientName',
]);

export const CREATE_FIELDS = Object.freeze([...TEXT_FIELDS, 'reward']);

export const FORBIDDEN_CLIENT_FIELDS = Object.freeze([
  'id',
  'status',
  'publisherId',
  'assigneeId',
  'deliveryCode',
  'category',
  'createdAt',
  'updatedAt',
]);

export const SUMMARY_FIELDS = Object.freeze([
  'id',
  'status',
  'pickupPoint',
  'deliveryPoint',
  'reward',
  'createdAt',
]);

export function toSummary(row) {
  const summary = {};
  for (const field of SUMMARY_FIELDS) summary[field] = row[field];
  return summary;
}

export function validateCreate(payload) {
  const errors = [];
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { value: null, errors: ['请求体必须是 JSON 对象'] };
  }

  for (const field of FORBIDDEN_CLIENT_FIELDS) {
    if (Object.hasOwn(payload, field)) errors.push(`不允许由客户端指定 ${field}`);
  }
  for (const key of Object.keys(payload)) {
    if (!CREATE_FIELDS.includes(key) && !FORBIDDEN_CLIENT_FIELDS.includes(key)) {
      errors.push(`未知字段 ${key}`);
    }
  }

  const value = {};
  for (const field of TEXT_FIELDS) {
    const raw = payload[field];
    if (typeof raw !== 'string' || raw.trim() === '') {
      errors.push(`${field} 必须是非空字符串`);
    } else {
      value[field] = raw.trim();
    }
  }

  const { reward } = payload;
  if (typeof reward !== 'number' || !Number.isFinite(reward) || reward < 0) {
    errors.push('reward 必须是非负有限数字');
  } else {
    value.reward = reward;
  }

  return { value: errors.length ? null : value, errors };
}

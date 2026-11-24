export const ROLES = Object.freeze({ CAMPUS_USER: '校园用户', ADMIN: '管理员' });

export const IDENTITY_HEADER = 'x-campus-user-id';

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

export const VIEWS = Object.freeze({
  HALL: 'hall',
  MINE: 'mine',
  ASSIGNED: 'assigned',
});

const ERRAND_ROW_TO_FIELD = Object.freeze({
  id: 'id',
  status: 'status',
  pickupPoint: 'pickup_point',
  deliveryPoint: 'delivery_point',
  reward: 'reward',
  createdAt: 'created_at',
});

const DETAIL_ROW_TO_FIELD = Object.freeze({
  ...ERRAND_ROW_TO_FIELD,
  pickupCode: 'pickup_code',
  shelfNo: 'shelf_no',
  recipientName: 'recipient_name',
});

const MINE_ROW_TO_FIELD = Object.freeze({
  ...DETAIL_ROW_TO_FIELD,
  deliveryCode: 'delivery_code',
});

const USER_ROW_TO_FIELD = Object.freeze({
  id: 'id',
  displayName: 'display_name',
  role: 'role',
});

const MESSAGE_ROW_TO_FIELD = Object.freeze({
  id: 'id',
  errandId: 'errand_id',
  body: 'body',
  createdAt: 'created_at',
});

export const SUMMARY_FIELDS = Object.freeze(Object.keys(ERRAND_ROW_TO_FIELD));
export const DETAIL_FIELDS = Object.freeze(Object.keys(DETAIL_ROW_TO_FIELD));
export const MINE_FIELDS = Object.freeze(Object.keys(MINE_ROW_TO_FIELD));
export const USER_FIELDS = Object.freeze(Object.keys(USER_ROW_TO_FIELD));
export const MESSAGE_FIELDS = Object.freeze(Object.keys(MESSAGE_ROW_TO_FIELD));

function project(row, mapping) {
  const result = {};
  for (const [field, column] of Object.entries(mapping)) result[field] = row[column];
  return result;
}

export const toSummary = (row) => project(row, ERRAND_ROW_TO_FIELD);
export const toErrandDetail = (row) => project(row, DETAIL_ROW_TO_FIELD);
export const toMineDetail = (row) => project(row, MINE_ROW_TO_FIELD);
export const toUserSummary = (row) => project(row, USER_ROW_TO_FIELD);
export const toMessageSummary = (row) => project(row, MESSAGE_ROW_TO_FIELD);

export const CREATE_USER_FIELDS = Object.freeze([
  'studentNo',
  'campusEmail',
  'displayName',
]);

export const ADVANCE_FIELDS = Object.freeze(['toState']);
export const COMPLETE_FIELDS = Object.freeze(['code']);

const STUDENT_NO_PATTERN = /^\d{6,12}$/;
const CAMPUS_EMAIL_PATTERN = /^[^@\s]+@campus\.edu$/;

function isObject(payload) {
  return payload !== null && typeof payload === 'object' && !Array.isArray(payload);
}

function rejectUnknownFields(payload, allowed, errors) {
  for (const key of Object.keys(payload)) {
    if (!allowed.includes(key)) errors.push(`未知字段 ${key}`);
  }
}

function validateSingleString(payload, field, errors) {
  const raw = payload[field];
  if (typeof raw !== 'string' || raw.trim() === '') {
    errors.push(`${field} 必须是非空字符串`);
    return null;
  }
  return raw.trim();
}

export function validateCreate(payload) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };

  for (const field of FORBIDDEN_CLIENT_FIELDS) {
    if (Object.hasOwn(payload, field)) errors.push(`不允许由客户端指定 ${field}`);
  }
  rejectUnknownFields(payload, [...CREATE_FIELDS, ...FORBIDDEN_CLIENT_FIELDS], errors);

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

export function validateCreateUser(payload) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };
  rejectUnknownFields(payload, CREATE_USER_FIELDS, errors);

  const value = {};
  const { studentNo, campusEmail, displayName } = payload;
  if (typeof studentNo !== 'string' || !STUDENT_NO_PATTERN.test(studentNo.trim())) {
    errors.push('studentNo 必须是 6-12 位数字');
  } else {
    value.studentNo = studentNo.trim();
  }
  if (typeof campusEmail !== 'string' || !CAMPUS_EMAIL_PATTERN.test(campusEmail.trim())) {
    errors.push('campusEmail 必须是 @campus.edu 结尾的校园邮箱');
  } else {
    value.campusEmail = campusEmail.trim();
  }
  if (displayName === undefined) {
    value.displayName = `校园用户 ${value.studentNo ?? ''}`;
  } else if (typeof displayName !== 'string' || displayName.trim() === '') {
    errors.push('displayName 必须是非空字符串');
  } else {
    value.displayName = displayName.trim();
  }

  return { value: errors.length ? null : value, errors };
}

export function validateAdvance(payload) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };
  rejectUnknownFields(payload, ADVANCE_FIELDS, errors);
  const toState = validateSingleString(payload, 'toState', errors);
  return { value: toState === null ? null : { toState }, errors };
}

export function validateComplete(payload) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };
  rejectUnknownFields(payload, COMPLETE_FIELDS, errors);
  const code = validateSingleString(payload, 'code', errors);
  return { value: code === null ? null : { code }, errors };
}

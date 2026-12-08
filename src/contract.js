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

export const RESOLVE_OUTCOMES = Object.freeze(['已取消', '已完成']);
export const TOPUP_REVIEW_OUTCOMES = Object.freeze(['已批准', '已拒绝']);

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
  adminNote: 'admin_note',
});

const MINE_ROW_TO_FIELD = Object.freeze({
  ...DETAIL_ROW_TO_FIELD,
  deliveryCode: 'delivery_code',
});

const DISPUTE_ROW_TO_FIELD = Object.freeze({
  ...ERRAND_ROW_TO_FIELD,
  adminNote: 'admin_note',
});

const USER_ROW_TO_FIELD = Object.freeze({
  id: 'id',
  displayName: 'display_name',
  role: 'role',
  disabled: 'disabled',
});

const MESSAGE_ROW_TO_FIELD = Object.freeze({
  id: 'id',
  errandId: 'errand_id',
  body: 'body',
  createdAt: 'created_at',
});

const TOPUP_ROW_TO_FIELD = Object.freeze({
  id: 'id',
  userId: 'user_id',
  amount: 'amount',
  status: 'status',
  note: 'review_note',
  createdAt: 'created_at',
});

const REVIEW_ROW_TO_FIELD = Object.freeze({
  id: 'id',
  errandId: 'errand_id',
  reviewerId: 'reviewer_id',
  revieweeId: 'reviewee_id',
  stars: 'stars',
  comment: 'comment',
  createdAt: 'created_at',
});

const ENTRY_ROW_TO_FIELD = Object.freeze({
  id: 'id',
  amount: 'amount',
  kind: 'kind',
  errandId: 'errand_id',
  balanceAfter: 'balance_after',
  note: 'note',
  createdAt: 'created_at',
});

export const SUMMARY_FIELDS = Object.freeze(Object.keys(ERRAND_ROW_TO_FIELD));
export const DETAIL_FIELDS = Object.freeze(Object.keys(DETAIL_ROW_TO_FIELD));
export const MINE_FIELDS = Object.freeze(Object.keys(MINE_ROW_TO_FIELD));
export const DISPUTE_FIELDS = Object.freeze(Object.keys(DISPUTE_ROW_TO_FIELD));
export const USER_FIELDS = Object.freeze(Object.keys(USER_ROW_TO_FIELD));
export const MESSAGE_FIELDS = Object.freeze(Object.keys(MESSAGE_ROW_TO_FIELD));
export const TOPUP_FIELDS = Object.freeze(Object.keys(TOPUP_ROW_TO_FIELD));
export const REVIEW_FIELDS = Object.freeze(Object.keys(REVIEW_ROW_TO_FIELD));
export const ENTRY_FIELDS = Object.freeze(Object.keys(ENTRY_ROW_TO_FIELD));

function project(row, mapping) {
  const result = {};
  for (const [field, column] of Object.entries(mapping)) result[field] = row[column];
  return result;
}

export const toSummary = (row) => project(row, ERRAND_ROW_TO_FIELD);
export const toErrandDetail = (row) => project(row, DETAIL_ROW_TO_FIELD);
export const toMineDetail = (row) => project(row, MINE_ROW_TO_FIELD);
export const toDisputeSummary = (row) => project(row, DISPUTE_ROW_TO_FIELD);
export const toUserSummary = (row) => project(row, USER_ROW_TO_FIELD);
export const toMessageSummary = (row) => project(row, MESSAGE_ROW_TO_FIELD);
export const toTopupSummary = (row) => project(row, TOPUP_ROW_TO_FIELD);
export const toReviewSummary = (row) => project(row, REVIEW_ROW_TO_FIELD);
export const toEntrySummary = (row) => project(row, ENTRY_ROW_TO_FIELD);

export const CREATE_USER_FIELDS = Object.freeze([
  'studentNo',
  'campusEmail',
  'displayName',
  'password',
]);

export const LOGIN_FIELDS = Object.freeze(['campusEmail', 'password']);
export const REGISTER_FIELDS = Object.freeze(['account', 'password', 'confirmPassword']);

export const ADVANCE_FIELDS = Object.freeze(['toState']);
export const COMPLETE_FIELDS = Object.freeze(['code']);
export const RESOLVE_FIELDS = Object.freeze(['outcome', 'note']);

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

function validateSingle(payload, field, allowed) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };
  rejectUnknownFields(payload, allowed, errors);
  const raw = payload[field];
  if (typeof raw !== 'string' || raw.trim() === '') {
    errors.push(`${field} 必须是非空字符串`);
    return { value: null, errors };
  }
  return { value: { [field]: raw.trim() }, errors };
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
  if (typeof payload.password !== 'string' || payload.password.length < 6) {
    errors.push('password 至少需要 6 个字符');
  } else {
    value.password = payload.password;
  }

  return { value: errors.length ? null : value, errors };
}

export function validateLogin(payload) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };
  rejectUnknownFields(payload, LOGIN_FIELDS, errors);
  const { campusEmail, password } = payload;
  if (typeof campusEmail !== 'string' || campusEmail.trim() === '') {
    errors.push('campusEmail 必须是非空字符串');
  }
  if (typeof password !== 'string' || password === '') {
    errors.push('password 必须是非空字符串');
  }
  return {
    value: errors.length ? null : { campusEmail: campusEmail.trim(), password },
    errors,
  };
}

const RESERVED_ACCOUNTS = Object.freeze(['admin', 'administrator', 'root', '管理员']);

export function validateRegister(payload) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };
  rejectUnknownFields(payload, REGISTER_FIELDS, errors);

  const value = {};
  const { account, password, confirmPassword } = payload;
  if (typeof account !== 'string' || account.trim() === '') {
    errors.push('account 必须是非空字符串');
  } else {
    const trimmed = account.trim();
    if (trimmed.length > 32) {
      errors.push('account 不能超过 32 个字符');
    } else if (RESERVED_ACCOUNTS.includes(trimmed.toLowerCase())) {
      errors.push('该账号为系统保留账号，不能注册');
    } else {
      value.account = trimmed;
    }
  }
  if (typeof password !== 'string' || password.length < 3) {
    errors.push('password 至少需要 3 个字符');
  } else {
    value.password = password;
  }
  if (typeof confirmPassword !== 'string' || confirmPassword !== password) {
    errors.push('两次输入的密码不一致');
  }

  return { value: errors.length ? null : value, errors };
}

export function validateResolve(payload) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };
  rejectUnknownFields(payload, RESOLVE_FIELDS, errors);

  const { outcome, note } = payload;
  if (!RESOLVE_OUTCOMES.includes(outcome)) {
    errors.push(`outcome 必须是 ${RESOLVE_OUTCOMES.join(' 或 ')}`);
  }
  if (typeof note !== 'string' || note.trim() === '') {
    errors.push('note 必须是非空字符串');
    return { value: null, errors };
  }
  return { value: errors.length ? null : { outcome, note: note.trim() }, errors };
}

export const validateAdvance = (payload) => validateSingle(payload, 'toState', ADVANCE_FIELDS);
export const validateComplete = (payload) => validateSingle(payload, 'code', COMPLETE_FIELDS);

export const TOPUP_REQUEST_FIELDS = Object.freeze(['amount']);
export const TOPUP_REVIEW_FIELDS = Object.freeze(['outcome', 'note']);

export function validateTopup(payload) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };
  rejectUnknownFields(payload, TOPUP_REQUEST_FIELDS, errors);
  const { amount } = payload;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > 100000) {
    errors.push('amount 必须是大于 0 且不超过 100000 的数字');
  }
  return { value: errors.length ? null : { amount }, errors };
}

export function validateTopupReview(payload) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };
  rejectUnknownFields(payload, TOPUP_REVIEW_FIELDS, errors);
  const { outcome, note } = payload;
  if (!TOPUP_REVIEW_OUTCOMES.includes(outcome)) {
    errors.push(`outcome 必须是 ${TOPUP_REVIEW_OUTCOMES.join(' 或 ')}`);
  }
  if (typeof note !== 'string' || note.trim() === '') {
    errors.push('note 必须是非空字符串');
  }
  return { value: errors.length ? null : { outcome, note: note.trim() }, errors };
}

export const REVIEW_SUBMIT_FIELDS = Object.freeze(['stars', 'comment']);

export function validateReview(payload) {
  const errors = [];
  if (!isObject(payload)) return { value: null, errors: ['请求体必须是 JSON 对象'] };
  rejectUnknownFields(payload, REVIEW_SUBMIT_FIELDS, errors);
  const { stars, comment } = payload;
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    errors.push('stars 必须是 1 到 5 的整数');
  }
  if (typeof comment !== 'string' || comment.trim() === '') {
    errors.push('comment 必须是非空字符串');
  }
  return { value: errors.length ? null : { stars, comment: comment.trim() }, errors };
}

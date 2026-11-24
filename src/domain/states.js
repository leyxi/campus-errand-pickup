export const STATES = Object.freeze([
  '待接单',
  '已接单',
  '已取件',
  '已送达',
  '已完成',
  '已取消',
]);

export const TERMINAL_STATES = Object.freeze(['已完成', '已取消']);

export const NORMAL_TRANSITIONS = Object.freeze({
  待接单: Object.freeze(['已接单']),
  已接单: Object.freeze(['已取件']),
  已取件: Object.freeze(['已送达']),
  已送达: Object.freeze(['已完成']),
  已完成: Object.freeze([]),
  已取消: Object.freeze([]),
});

const CANCELLABLE_FROM = Object.freeze(['待接单', '已接单', '已取件', '已送达']);
const FORCE_COMPLETABLE_FROM = Object.freeze(['已接单', '已取件', '已送达']);

export function isTerminal(state) {
  return TERMINAL_STATES.includes(state);
}

export function canTransition(from, to, { force = false } = {}) {
  if (!STATES.includes(from) || !STATES.includes(to)) return false;
  if (from === to) return false;
  if (isTerminal(from)) return false;
  if (NORMAL_TRANSITIONS[from].includes(to)) return true;
  if (to === '已取消') return CANCELLABLE_FROM.includes(from);
  if (force && to === '已完成') return FORCE_COMPLETABLE_FROM.includes(from);
  return false;
}

export function assertTransition(from, to, options) {
  if (!canTransition(from, to, options)) {
    throw new RangeError(`非法状态流转：${from} → ${to}`);
  }
  return to;
}

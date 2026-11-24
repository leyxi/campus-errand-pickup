export const STATES = Object.freeze([
  '待接单',
  '已接单',
  '已取件',
  '已送达',
  '已完成',
  '已取消',
]);

export const INITIAL_STATE = '待接单';
export const CLAIMED_STATE = '已接单';
export const PICKED_STATE = '已取件';
export const DELIVERED_STATE = '已送达';
export const COMPLETED_STATE = '已完成';
export const CANCELLED_STATE = '已取消';

export const ADVANCE_TARGETS = Object.freeze([PICKED_STATE, DELIVERED_STATE]);
export const DISPUTE_STATES = Object.freeze([CLAIMED_STATE, PICKED_STATE, DELIVERED_STATE]);

export const NORMAL_TRANSITIONS = Object.freeze({
  待接单: Object.freeze(['已接单']),
  已接单: Object.freeze(['已取件']),
  已取件: Object.freeze(['已送达']),
  已送达: Object.freeze(['已完成']),
  已完成: Object.freeze([]),
  已取消: Object.freeze([]),
});

export function canTransition(from, to) {
  if (!STATES.includes(from) || !STATES.includes(to)) return false;
  return NORMAL_TRANSITIONS[from].includes(to);
}

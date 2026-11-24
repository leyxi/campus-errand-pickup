export const STATES = Object.freeze([
  '待接单',
  '已接单',
  '已取件',
  '已送达',
  '已完成',
  '已取消',
]);

export const INITIAL_STATE = '待接单';

export const NORMAL_TRANSITIONS = Object.freeze({
  待接单: Object.freeze(['已接单']),
  已接单: Object.freeze(['已取件']),
  已取件: Object.freeze(['已送达']),
  已送达: Object.freeze(['已完成']),
  已完成: Object.freeze([]),
  已取消: Object.freeze([]),
});

/**
 * 科室配置常量 —— 终版契约
 * - deptType 全链路 Integer：2=病区 6=手术室 51=药库 52=药房
 * - 一级 flowType 8 种为前端静态写死（不要从接口 12 取；接口 12 是二级编码细粒度字典且当前占位）
 */
export const DEPT_TYPE = {
  WARD: 2, // 病区
  SURGERY: 6, // 手术室
  PHARMACY_IN: 51, // 药库
  PHARMACY_OUT: 52, // 药房
} as const;

/** 一级流向 8 种（静态） */
export const FLOW_TYPE_OPTIONS = [
  { value: 'purchase_in', label: '采购入库' },
  { value: 'apply_in', label: '领用入库' },
  { value: 'transfer_out', label: '调拨出库' },
  { value: 'dispense_out', label: '处方发药' },
  { value: 'consume_out', label: '消耗出库' },
  { value: 'return_out', label: '退回' },
  { value: 'return_in', label: '退回入库' },
  { value: 'destroy_out', label: '报损销毁' },
] as const;

/** 一级流向 code → label（列表兜底回显） */
export const FLOW_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  FLOW_TYPE_OPTIONS.map((o) => [o.value, o.label]),
);

/** deptType → 允许的一级 flowType（静态映射，数字键） */
export const DEPT_TYPE_FLOW_MAP: Record<number, string[]> = {
  [DEPT_TYPE.PHARMACY_IN]: [
    'purchase_in',
    'transfer_out',
    'return_in',
    'destroy_out',
  ],
  [DEPT_TYPE.PHARMACY_OUT]: [
    'apply_in',
    'dispense_out',
    'transfer_out',
    'return_out',
  ],
  [DEPT_TYPE.SURGERY]: ['apply_in', 'consume_out', 'return_out', 'destroy_out'],
  [DEPT_TYPE.WARD]: ['apply_in', 'consume_out', 'return_out', 'destroy_out'],
};

/** deptType 数字 → 显示文案（树节点 Tag） */
export const DEPT_TYPE_TAG: Record<number, { color: string; text: string }> = {
  [DEPT_TYPE.PHARMACY_IN]: { color: 'blue', text: '药库' },
  [DEPT_TYPE.PHARMACY_OUT]: { color: 'green', text: '药房' },
  [DEPT_TYPE.WARD]: { color: 'purple', text: '病区' },
  [DEPT_TYPE.SURGERY]: { color: 'magenta', text: '手术室' },
};

/** 目标类型选项(★value 与后端/DDL 契约对齐:dept/supplier;原 'external' 后端不认,'none' 表中无此概念) */
export const TARGET_TYPE_OPTIONS = [
  { value: 'dept', label: '目标科室' },
  { value: 'supplier', label: '外部系统' },
] as const;
/** 目标类型显示文本(含历史脏值兜底,列表渲染用) */

export const TARGET_TYPE_TEXT: Record<string, string> = {
  dept: '目标科室',
  supplier: '外部系统',
  external: '外部系统',
  none: '无',
};

/** ★权限点预留：当前未做按钮级权限，恒 true；接入后改读 initialState.perm */
export function hasPerm(_code: string): boolean {
  return true;
}

export const PERM = {
  USER: 'dept:config:user',
  FLOW: 'dept:config:flow',
  SINGLE: 'dept:config:single',
} as const;
/** ★status 域与 DDL 对齐:1启用 2停用(表注释口径,禁用 0/1) */
export const STATUS_ON = 1;
export const STATUS_OFF = 2;
export const STATUS_OPTIONS = [
  { value: STATUS_ON, label: '启用' },
  { value: STATUS_OFF, label: '停用' },
];
export const STATUS_TEXT: Record<number, string> = { 1: '启用', 2: '停用' };

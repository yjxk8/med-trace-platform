/**
 * 药品追溯码 services —— /drug-transfer-trace-code 6 端点（交接文档 §2.2）
 * 机构由后端登录会话和 X-Org-Id 决定，前端不传 miId。
 * ⚠️ 业务错误 HTTP 500 + {code,message}（无 200 包裹层，§6.5-4）→ 拦截器统一 toast，
 *    页面 catch 里【不要】再 message.error，否则双弹
 * ⚠️ 错误码语义：
 *    4703 状态 CAS 冲突 → 调用方必须刷新后重试，不能静默吞掉
 *    4707 复核人 = 操作人 → 高亮复核人输入框
 *    4708 重复生成 → 隐藏生成按钮并刷新
 */
import { bizRequest } from '@/services/auth';
import type { IPage } from '@/utils/types';

/* ==================== 枚举字典（必须与后端一致） ==================== */

/** 码状态：1~7，★无 8；"已使用"靠 used 回查流水 biz_type=2，不是状态值 */
export const TRACE_STATUS_MAP: Record<
  number,
  { label: string; color: string; terminal?: boolean }
> = {
  1: { label: '待入库验收', color: 'orange' },
  2: { label: '在库', color: 'green' },
  3: { label: '待出库', color: 'blue' },
  4: { label: '已出库', color: 'default' },
  5: { label: '已退回', color: 'purple' },
  6: { label: '已作废', color: 'red', terminal: true },
  7: { label: '异常待核查', color: 'red', terminal: true },
};

/** 业务类型 biz_type */
export const TRACE_BIZ_TYPE: Record<number, string> = {
  1: '出入库', 2: '临床使用', 3: '销毁', 4: '召回冻结',
  5: '作废', 6: '异常核查', 7: '打印赋码',
};

/** 操作类型 operate_type */
export const TRACE_OPERATE_TYPE: Record<number, string> = {
  1: '扫码', 2: '验收', 3: '打印', 4: '状态变更', 5: '作废',
  6: '异常上报', 7: '退回', 8: '复核', 9: '发药', 10: '配置',
  11: '执行', 12: '空安瓿回收', 13: '销毁监销',
};

/** 验收类型：1 首验 / 2 双人复核 */
export const CHECK_TYPE: Record<number, string> = { 1: '首验', 2: '双人复核' };

/* ==================== 类型 ==================== */

/** 追溯码行 */
export type TraceCodeItem = {
  id: number;
  miId?: number;
  detailId: number;
  inoutNo: string;
  ioDirection?: number;
  ioType?: string | null;
  drugCode: string;
  drugName?: string | null;
  traceCode: string;
  batchNumber?: string | null;
  expiryDate?: string | null;
  codeStatus: number; // ⚠️ 数字，与 ioDirection 的字符串口径不同（坑：别统一）
  cancelReason?: string | null;
  used?: boolean; // 是否已用于临床
  createTime?: string;
};

/** 分页查询参数 */
export interface TraceCodePageQuery {
  page?: number;
  size?: number;
  traceCode?: string; // 精确匹配，非模糊
  inoutNo?: string;
  codeStatus?: number;
  drugCode?: string;
  batchNumber?: string;
}

/** 流水轨迹（⚠️ 字段名以 timeline 接口实际返回为准，联调时对一次） */
export type TraceTimelineItem = {
  id: number;
  traceCode?: string;
  fromCodeStatus?: number | null;
  toCodeStatus?: number | null;
  bizType?: number;
  operateType?: number;
  operateNo?: string;
  operateName?: string;
  operateTime?: string;
  remark?: string;
};

/** 双人验收记录 */
export type CheckLogItem = {
  id: number;
  inoutNo: string;
  checkNo?: string;
  checkName?: string;
  checkType?: number;
  checkTime?: string;
  remark?: string;
};

/** 处方关联 */
export type PrescriptionItem = {
  id: number;
  detailId: number;
  prescriptionNo: string;
  reqNo?: string;
};

/* ==================== 追溯码 6 端点 ==================== */

/** 分页查码 */
export async function pageTraceCodes(
  params: TraceCodePageQuery,
): Promise<IPage<TraceCodeItem>> {
  return bizRequest<IPage<TraceCodeItem>>('/api/drug-transfer-trace-code/page', {
    method: 'GET',
    params,
  });
}

/** 扫码查码（精确） */
export async function scanTraceCode(traceCode: string): Promise<TraceCodeItem> {
  return bizRequest<TraceCodeItem>('/api/drug-transfer-trace-code/scan', {
    method: 'GET',
    params: { traceCode },
  });
}

/** 流转轨迹 */
export async function getTraceTimeline(traceCode: string): Promise<TraceTimelineItem[]> {
  return bizRequest<TraceTimelineItem[]>('/api/drug-transfer-trace-code/timeline', {
    method: 'GET',
    params: { traceCode },
  });
}

/** 生成追溯码；detailIds 不传 = 整单全部明细；重复生成抛 4708 */
export async function generateTraceCodes(body: {
  inoutNo: string;
  detailIds?: number[];
}): Promise<{ count: number; message: string }> {
  return bizRequest<{ count: number; message: string }>('/api/drug-transfer-trace-code/generate', {
    method: 'POST',
    data: body,
  });
}

/** 批量作废 */
export async function cancelTraceCodes(body: {
  traceCodes: string[];
  cancelReason: string;
}): Promise<{ count: number }> {
  return bizRequest<{ count: number }>('/api/drug-transfer-trace-code/cancel', {
    method: 'POST',
    data: body,
  });
}

/** 状态流转（后端 CAS；4703 时调用方必须刷新） */
export async function transitionTraceCodes(body: {
  traceCodes: string[];
  toStatus: number;
  detailId?: number;
  inoutNo?: string;
  ioDirection?: number;
  ioType?: string;
  remark?: string;
}): Promise<{ count: number }> {
  return bizRequest<{ count: number }>('/api/drug-transfer-trace-code/transition', {
    method: 'POST',
    data: body,
  });
}

/* ==================== 双人验收 ==================== */

export async function submitCheck(body: {
  inoutNo: string;
  remark?: string;
}): Promise<{ completed: boolean; checkType: number; message: string }> {
  return bizRequest('/api/drug-transfer-check', {
    method: 'POST',
    data: body,
  });
}

export async function listChecks(inoutNo: string): Promise<CheckLogItem[]> {
  return bizRequest<CheckLogItem[]>('/api/drug-transfer-check/list', {
    method: 'GET',
    params: { inoutNo },
  });
}

/* ==================== 处方关联 ==================== */

export async function bindPrescription(body: {
  detailId: number;
  prescriptionNo: string;
  reqNo?: string;
}): Promise<{ id: number; message: string }> {
  return bizRequest<{ id: number; message: string }>('/api/drug-transfer-prescription', {
    method: 'POST',
    data: body,
  });
}

/** 解绑是物理删除，无恢复 */
export async function unbindPrescription(id: number): Promise<void> {
  await bizRequest(`/api/drug-transfer-prescription/${id}`, {
    method: 'DELETE',
  });
}

export async function pagePrescriptions(params: {
  page?: number;
  size?: number;
  detailId?: number;
}): Promise<IPage<PrescriptionItem>> {
  return bizRequest<IPage<PrescriptionItem>>('/api/drug-transfer-prescription/page', {
    method: 'GET',
    params,
  });
}

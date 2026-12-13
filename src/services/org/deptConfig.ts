/**
 * 科室配置管理 service —— 终版契约（重调通知 v2）
 * - 统一走 bizRequest（{code,message,data} 解包、401 处理均在基座）
 * - 写操作一律 cleanPayload 收口
 * - 业务失败 HTTP 200 + code=400/500：bizRequest 自动 reject，toast 用 (e as Error).message
 * - 分页契约：请求 page/size（1 起），响应 {records,total}
 * - deptType 全链路为 Integer（2=病区 6=手术室 51=药库 52=药房）
 */
import { bizRequest } from '@/services/auth';
import { cleanPayload } from '@/utils/payload';

/* ───── VO ───── */

/** 科室配置树节点（GET /dept/config/tree，后端直接返回嵌套 children） */
export interface DeptConfigTreeNode {
  id: number;
  miId?: number;
  deptName: string;
  deptCode?: string;
  parentId?: number;
  deptPath?: string;
  deptLevel?: number;
  sortOrder?: number;
  deptType: number; // 2/6/51/52
  deptStatus: number; // 1=启用
  children?: DeptConfigTreeNode[];
}

/** 已配置人员分页项（GET /dept/config/user/list） */
export interface DeptUserItem {
  userId: number;
  name: string;
  account?: string;
  isDefault?: number;
  createTime?: string;
}

/** 可绑定候选用户分页项（GET /dept/config/user/available） */
export interface AvailableUserItem {
  id: number;
  name: string;
  account?: string;
  type?: number;
  post?: string;
  miId?: number;
}

/** 出入库关系配置项（GET /dept/config/flow/list） */
export interface FlowConfigItem {
  id: number;
  deptId: number;
  targetDeptId?: number;
  /** 目标科室可能已删除 → null，前端显示 #id 兜底 */
  targetDeptName?: string | null;
  targetType?: string;
  flowType: string; // 一级流向（8 种静态 code）
  flowTypeLabel?: string; // 后端直接回传 label，列表回显无需前端翻译
  flowTypeCodes?: string[]; // 二级编码
  flowTypeLabels?: string[];
  status?: number;
}

/** 二级编码字典项（GET /dept/config/flow-type/list，当前为占位） */
export interface FlowTypeDictItem {
  dictCode: string;
  dictLabel: string;
}

/** 单人例外规则项（GET /dept/config/single-person/list，无分页） */
export interface SinglePersonItem {
  id: number;
  deptId: number;
  targetDeptId?: number | null;
  flowType?: string;
  /** 纯时间 HH:mm，允许跨天（start>end 合法） */
  startTime?: string;
  endTime?: string;
  remark?: string;
  status?: number;
}

/** 单人例外 save 表单体（POST /dept/config/single-person/save） */
export interface SinglePersonSaveDTO {
  id?: number | null;
  deptId: number;
  targetDeptId?: number | null;
  flowType?: string | null;
  startTime?: string;
  endTime?: string;
  remark?: string;
  status?: number;
}

/* ───── ① 树：GET /dept/config/tree —— 不传 miId（机构由登录态决定） ───── */

export async function getDeptConfigTree(deptType?: number): Promise<DeptConfigTreeNode[]> {
  const body = await bizRequest<DeptConfigTreeNode[]>('/api/dept/config/tree', {
    method: 'GET',
    params: deptType != null ? { deptType } : undefined,
  });
  return body ?? [];
}

/* ───── ② Tab1 人员配置 ───── */

/** GET /dept/config/user/list —— 已配置人员分页 */
export async function listDeptUsers(p: { deptId: number; page: number; size: number }) {
  return bizRequest<{ records: DeptUserItem[]; total: number }>(
    '/api/dept/config/user/list',
    { method: 'GET', params: cleanPayload({ ...p }) },
  );
}

/** GET /dept/config/user/available —— 可绑定候选用户分页（★终版路径，非 candidates） */
export async function listUserAvailable(p: {
  deptId: number;
  keyword?: string;
  page: number;
  size: number;
}) {
  return bizRequest<{ records: AvailableUserItem[]; total: number }>(
    '/api/dept/config/user/available',
    { method: 'GET', params: cleanPayload({ ...p }) },
  );
}

/** POST /dept/config/user/bind —— 整批语义：含重复挂载 → 整批失败 + message 逐人原因 */
export async function bindDeptUsers(p: { deptId: number; userIds: number[] }) {
  return bizRequest<void>('/api/dept/config/user/bind', {
    method: 'POST',
    data: cleanPayload(p as any),
  });
}

/** POST /dept/config/user/unbind */
export async function unbindDeptUsers(p: { deptId: number; userIds: number[] }) {
  return bizRequest<void>('/api/dept/config/user/unbind', {
    method: 'POST',
    data: cleanPayload(p as any),
  });
}

/* ───── ③ Tab2 出入库关系 ───── */

/** GET /dept/config/flow/list —— 指定科室配置列表 */
export async function listFlowConfig(deptId: number) {
  return bizRequest<FlowConfigItem[]>('/api/dept/config/flow/list', {
    method: 'GET',
    params: { deptId },
  });
}

/** POST /dept/config/flow/save —— 单条新增/编辑（id 空=新增）；校验失败 code=400 中文文案 */
export async function saveFlowConfig(p: Partial<FlowConfigItem> & { flowTypeCodes?: string[] }) {
  return bizRequest<void>('/api/dept/config/flow/save', {
    method: 'POST',
    data: cleanPayload(p as any),
  });
}

/** POST /dept/config/flow/delete —— 软删 */
export async function deleteFlowConfig(id: number) {
  return bizRequest<void>('/api/dept/config/flow/delete', {
    method: 'POST',
    data: { id },
  });
}

/**
 * GET /dept/config/flow-type/list —— 二级编码细粒度字典
 * ⚠️ 当前为占位：返回 code=400「字典服务接入待接」属预期，调用方必须静默 catch，不要 toast
 */
export async function listFlowTypeDict(): Promise<FlowTypeDictItem[]> {
  try {
    const body = await bizRequest<FlowTypeDictItem[]>('/api/dept/config/flow-type/list', {
      method: 'GET',
    });
    return body ?? [];
  } catch (e) {
    // 占位期静默降级：返回空数组 → 上层隐藏/置灰二级编码控件，flowTypeCodes 传 []
    console.warn('[deptConfig] flow-type/list 占位（字典服务待接入），二级编码已隐藏:', (e as Error).message);
    return [];
  }
}

/* ───── ④ Tab3 单人例外（★路径 single-person，无 candidates，无分页） ───── */

/** GET /dept/config/single-person/list —— 数组，无分页 */
export async function listSinglePersons(deptId: number) {
  return bizRequest<SinglePersonItem[]>('/api/dept/config/single-person/list', {
    method: 'GET',
    params: { deptId },
  });
}

/** POST /dept/config/single-person/save —— start==end → 400 */
export async function saveSinglePerson(p: SinglePersonSaveDTO) {
  return bizRequest<void>('/api/dept/config/single-person/save', {
    method: 'POST',
    data: cleanPayload(p as any),
  });
}

/** POST /dept/config/single-person/delete —— 软删 */
export async function deleteSinglePerson(id: number) {
  return bizRequest<void>('/api/dept/config/single-person/delete', {
    method: 'POST',
    data: { id },
  });
}

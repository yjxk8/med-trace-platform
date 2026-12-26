/**
 * 部门/组织架构 services —— 存量模块按 R1~R6 收口：写操作统一 cleanPayload（R2）
 * 契约：
 * - GET /dept/tree?miId=&deptStatus= → 部门树（children 嵌套；miId 契约必传）
 * - POST /dept；PUT /dept（不允许改上级部门）；DELETE /dept/{id}（级联软删全部子孙）
 * - deptStatus：1启用 2禁用（tinyint 数字非布尔，比较一律 Number 归一化）
 *
 * ── 恢复说明（2026-12-12）────────────────────────────────────────────
 * 本文件曾被 utils/deptcontext.ts 的内容误粘贴覆盖（症状：文件自引用 import
 * '@/services/org/dept' + 缺 listPharmacyOptions 导出 → 库存页
 * 「listPharmacyOptions is not a function」→ 白屏），现按原版逐字恢复。
 *
 * 与 utils/deptcontext.ts 的职责分工（勿再混，两个文件名只差几个字母）：
 * - 本文件 = HTTP 服务封装（getDeptTree / 部门 CRUD / 药房下拉）；
 * - utils/deptcontext.ts = 前端本地「当前工作科室」上下文（localStorage + 事件广播，
 *   内部调本文件的 getDeptTree({ miId }) 做 deptId → deptCode 翻译）。
 *
 * 口径差异（有意设计，非冲突）：
 * - listPharmacyOptions 传 deptStatus:1 → 下拉只列启用科室（用户可选范围）；
 * - deptcontext 翻译链不传 deptStatus → 用户停在已停用科室时仍能解析出编码。
 */
import { bizRequest } from '@/services/auth';
import { getMiIdRequired } from '@/services/tenant';
import { cleanPayload } from '@/utils/payload'; // R2：唯一来源

/** 部门树节点（对应后端 DeptTreeVO） */
export type DeptTreeNode = {
  id: number;
  miId: number;
  deptName: string;
  /** 科室编码：库存表 pharmacy_code 的关联键（未配置 = 不参与库存关联） */
  deptCode?: string;
  parentId: number;
  deptPath?: string;
  deptLevel: number;
  sortOrder?: number;
  deptStatus: number; // 1启用 2禁用
  deptType?: number;
  children?: DeptTreeNode[];
};

export type DeptSaveParams = {
  id?: number;
  miId: number;
  deptName: string;
  deptCode?: string;
  parentId?: number;
  sortOrder?: number;
  deptStatus?: number;
  deptType?: number;
};

/** 部门树：GET /dept/tree?miId=12&deptStatus=1 */
export async function getDeptTree(params: {
  miId: number;
  deptStatus?: number;
}): Promise<DeptTreeNode[]> {
  return bizRequest<DeptTreeNode[]>('/api/dept/tree', {
    method: 'GET',
    params,
  });
}

/** 新增：POST /dept（parentId 0=顶级） */
export async function createDept(
  data: DeptSaveParams,
): Promise<{ id: number; message: string }> {
  return bizRequest<{ id: number; message: string }>('/api/dept', {
    method: 'POST',
    data: cleanPayload(data), // deptName trim；deptCode 空串剔除；deptStatus 数字原样保留
  });
}

/** 修改：PUT /dept（不允许改上级部门——前端不提交 parentId） */
export async function updateDept(
  data: DeptSaveParams,
): Promise<{ message: string }> {
  return bizRequest<{ message: string }>('/api/dept', {
    method: 'PUT',
    data: cleanPayload(data),
  });
}

/** 删除（级联软删全部子孙）：DELETE /dept/{id} */
export async function deleteDept(id: number): Promise<{ message: string }> {
  return bizRequest<{ message: string }>(`/api/dept/${id}`, {
    method: 'DELETE',
  });
}

// ==================== 药房下拉（供库存等业务模块复用，部门管理页不使用） ====================
// ⚠️ 以下逻辑本轮未动，仅随文件保留；deptType 口径待后端确认后只改 PHARMACY_DEPT_TYPE

/** 药房类型过滤值：待后端确认 deptType 取值后填入（如 'pharmacy'） */
export const PHARMACY_DEPT_TYPE: number | '' = '';

export type TransferDeptOption = {
  label: string;
  value: string;
  deptCode: string;
  deptId: number;
  deptName: string;
  deptType: number;
};

const TRANSFER_DEPT_TYPES = new Set([7, 51, 52]);

function buildTransferOptionsFromTree(tree: DeptTreeNode[]): TransferDeptOption[] {
  const map = new Map<string, TransferDeptOption>();
  const walk = (nodes: DeptTreeNode[]) => {
    for (const node of nodes) {
      const deptType = Number(node.deptType);
      if (
        Number(node.deptStatus) === 1 &&
        node.deptCode &&
        TRANSFER_DEPT_TYPES.has(deptType)
      ) {
        map.set(node.deptCode, {
          label: `${node.deptName}（${node.deptCode}）`,
          value: node.deptCode,
          deptCode: node.deptCode,
          deptId: Number(node.id),
          deptName: node.deptName,
          deptType,
        });
      }
      walk(node.children ?? []);
    }
  };
  walk(tree);
  return [...map.values()];
}

/** 出入库发货/收货下拉：仅启用且 dept_type in (7,51,52) 的科室。 */
export async function listTransferDeptOptions(): Promise<TransferDeptOption[]> {
  let rows: { id: number; deptCode: string; deptName: string; deptType: number }[];
  try {
    rows = await bizRequest(
      '/api/dept/transfer-options',
      { method: 'GET' },
    );
  } catch {
    // 后端滚动升级兼容：新接口尚未加载时退回已有部门树。
    rows = [];
    const tree = await getDeptTree({ miId: getMiIdRequired(), deptStatus: 1 });
    return buildTransferOptionsFromTree(tree).sort((a, b) =>
      a.label.localeCompare(b.label),
    );
  }
  const map = new Map<string, TransferDeptOption>();
  for (const row of rows ?? []) {
    if (!row.deptCode || !TRANSFER_DEPT_TYPES.has(Number(row.deptType))) continue;
    map.set(row.deptCode, {
      label: `${row.deptName}（${row.deptCode}）`,
      value: row.deptCode,
      deptCode: row.deptCode,
      deptId: Number(row.id),
      deptName: row.deptName,
      deptType: Number(row.deptType),
    });
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** 部门树 → 药房下拉项：拍平 + 过滤无 deptCode 节点 + 按 deptCode 去重；纯函数 */
export function buildPharmacyOptions(
  tree: DeptTreeNode[],
): { label: string; value: string }[] {
  const map = new Map<string, string>();
  const walk = (nodes: DeptTreeNode[]) => {
    for (const n of nodes) {
      const typeOk =
        !PHARMACY_DEPT_TYPE ||
        Number(n.deptType) === Number(PHARMACY_DEPT_TYPE);
      if (typeOk && n.deptCode) map.set(n.deptCode, n.deptName);
      walk(n.children ?? []);
    }
  };
  walk(tree);
  return [...map.entries()].map(([deptCode, deptName]) => ({
    label: PHARMACY_DEPT_TYPE ? deptName : `${deptName}（${deptCode}）`,
    value: deptCode,
  }));
}

/** 药房下拉数据源：启用部门树（miId 从租户上下文取）→ 拍平；会话级缓存 */
let pharmacyCache: Promise<{ label: string; value: string }[]> | null = null;
export function listPharmacyOptions(): Promise<
  { label: string; value: string }[]
> {
  pharmacyCache ??= getDeptTree({ miId: getMiIdRequired(), deptStatus: 1 })
    .then(buildPharmacyOptions)
    .catch((e) => {
      pharmacyCache = null; // 失败自动失效，下次进页面重拉
      throw e;
    });
  return pharmacyCache;
}

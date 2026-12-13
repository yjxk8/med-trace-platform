/**
 * 当前工作科室上下文(与 orgContext 同构:localStorage 持久 + CustomEvent 响应式单一事实源)
 * 写入方:顶栏 OrgSwitcher(pickDept / 展示-持久对齐 effect);读取方:各业务页
 *
 * 数据链(两级):
 * 1. curDeptId —— 轻量单一事实源(key 与 OrgSwitcher 历史写入一致);
 * 2. curDeptSnapshot {deptId,deptName,deptCode} —— setCurDeptId 预热 + resolveCurDept 刷新,
 *    业务页首屏同步读,首个请求即带科室过滤,免闪烁免重复请求。
 *
 * deptId → deptCode 翻译走 /dept/tree(会话级缓存按 miId 失效 + in-flight 去重,失败可重试)。
 *
 * ★2026-12-12 按实读契约修正(替代旧加固版,勿再混用):
 * - getDeptTree 真实签名 getDeptTree({ miId, deptStatus? }): Promise<DeptTreeNode[]>,miId 契约必传
 *   —— 旧版零参数裸调即后端「请求参数格式错误」的根因;现统一 getMiIdRequired() 注入
 *      (与 listPharmacyOptions 同一机构上下文来源,翻译与药房下拉必然同源);
 * - 节点结构用真实类型 DeptTreeNode(deptCode?: string 可选),删除 CODE_KEYS/NAME_KEYS 别名猜测;
 * - 有意不传 deptStatus:停用科室也要能解析出编码(传 1 会导致停在停用科室时翻译失败);
 * - 失败路径保留 console.warn 指明断点(树失败/未找到/缺 deptCode 三类,各有唯一修法)。
 *
 * 业务页接入三步(完整范例见药品库存页 index.tsx):
 *   const curDeptId = useCurDeptId();
 *   useEffect(() => { void syncFromCurDept(); }, [curDeptId]);
 *   // syncFromCurDept 内部:getCurDeptSnapshot() 同步命中 → resolveCurDept() 兜底 →
 *   // 取 deptCode 拼进查询参数;deptId==null(管理员)=全量;解析失败=降级+提示
 */
import { useEffect, useState } from 'react';
import { type DeptTreeNode, getDeptTree } from '@/services/org/dept';
import { getMiIdRequired } from '@/services/tenant';

const CUR_DEPT_KEY = 'curDeptId'; // ★与 OrgSwitcher 历史 localStorage key 一致,勿改
const CUR_DEPT_SNAPSHOT_KEY = 'curDeptSnapshot';
const DEPT_CHANGE_EVENT = 'cur-dept-changed';

export interface CurDeptSnapshot {
  deptId: number;
  deptName: string;
  deptCode: string;
}

function toId(raw: string | null): number | null {
  if (raw == null) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** 当前科室 id(同步读;null = 未选科室/管理员,业务页应走全量口径) */
export function getCurDeptId(): number | null {
  try {
    return toId(localStorage.getItem(CUR_DEPT_KEY));
  } catch {
    return null;
  }
}

/**
 * 同步读快照(仅当快照与当前 deptId 匹配且带 deptCode 时有效)
 * 用途:业务页首屏预填过滤条件,避免「先全量再过滤」的闪烁与重复请求
 */
export function getCurDeptSnapshot(deptId?: number): CurDeptSnapshot | null {
  try {
    const id = deptId ?? getCurDeptId();
    if (id == null) return null;
    const raw = localStorage.getItem(CUR_DEPT_SNAPSHOT_KEY);
    if (!raw) return null;
    const snap = JSON.parse(raw) as CurDeptSnapshot;
    if (!snap || Number(snap.deptId) !== Number(id) || !snap.deptCode)
      return null;
    return snap;
  } catch {
    return null;
  }
}

function writeSnapshot(snap: CurDeptSnapshot | null): void {
  try {
    if (snap) localStorage.setItem(CUR_DEPT_SNAPSHOT_KEY, JSON.stringify(snap));
    else localStorage.removeItem(CUR_DEPT_SNAPSHOT_KEY);
  } catch {
    /* ignore */
  }
}

// ===== /dept/tree 加载 + 拍平(会话缓存按 miId 失效;in-flight 去重,失败自动可重试) =====

let flatCache: { miId: number; flat: Map<number, DeptTreeNode> } | null = null;
let inflight: Promise<Map<number, DeptTreeNode>> | null = null;

async function loadFlatTree(): Promise<Map<number, DeptTreeNode>> {
  // 契约必传 miId;缺失时此处抛错 → resolveCurDept 捕获并 warn,不污染缓存
  const miId = getMiIdRequired();
  if (flatCache && flatCache.miId === miId) return flatCache.flat;
  if (inflight) return inflight;
  inflight = getDeptTree({ miId }) // ★契约:{ miId, deptStatus? };有意不传 deptStatus(停用科室也要能解析)
    .then((tree) => {
      if (!Array.isArray(tree)) throw new Error('科室树返回结构异常(非数组)');
      const flat = new Map<number, DeptTreeNode>();
      const walk = (nodes?: DeptTreeNode[]) => {
        for (const n of nodes ?? []) {
          const id = Number(n.id);
          if (Number.isFinite(id) && id > 0) flat.set(id, n);
          walk(n.children);
        }
      };
      walk(tree);
      flatCache = { miId, flat };
      return flat;
    })
    .finally(() => {
      inflight = null; // 失败也清 in-flight,下次调用自动重试
    });
  return inflight;
}

/**
 * deptId → {deptName,deptCode}(成功即写 localStorage 快照)
 * 失败返回 null 且 console.warn 指明断点(三类,各有唯一修法):
 * - 「科室树加载失败」 → 机构上下文缺失或树接口异常(看随 warn 打印的错误原文)
 * - 「未找到(N 个节点)」 → N=0 该机构树为空(确认 miId 对应机构有科室);非 0 = /my/depts 绑定与树 id 不同源
 * - 「未配置 deptCode」 → 该科室在部门管理未填编码,补 deptCode 后重试
 */
export async function resolveCurDept(
  deptId?: number,
): Promise<CurDeptSnapshot | null> {
  const id = deptId ?? getCurDeptId();
  if (id == null) return null;
  let flat: Map<number, DeptTreeNode>;
  try {
    flat = await loadFlatTree();
  } catch (e) {
    console.warn('[deptContext] 科室树加载失败(机构上下文/网络):', e);
    return null;
  }
  const node = flat.get(Number(id));
  if (!node) {
    console.warn(
      `[deptContext] 科室树中未找到 deptId=${id}(已拍平 ${flat.size} 个节点)——0 个=该机构树为空;非 0=确认 /my/depts 与 /dept/tree 的 id 同源`,
    );
    return null;
  }
  if (!node.deptCode) {
    console.warn(
      `[deptContext] 科室「${node.deptName ?? id}」未配置 deptCode——到部门管理补编码后重试`,
      node,
    );
    return null;
  }
  const snap: CurDeptSnapshot = {
    deptId: Number(id),
    deptName: node.deptName ?? '',
    deptCode: node.deptCode,
  };
  writeSnapshot(snap);
  return snap;
}

/** 写入当前科室(OrgSwitcher 专用):持久化 + 事件广播 + 快照预热(fire-and-forget) */
export function setCurDeptId(id: number | string | null | undefined): void {
  if (id != null && Number(id) > 0) {
    localStorage.setItem(CUR_DEPT_KEY, String(Number(id)));
    void resolveCurDept(Number(id)); // 预热:树已会话缓存时近零成本
  } else {
    localStorage.removeItem(CUR_DEPT_KEY);
    writeSnapshot(null);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DEPT_CHANGE_EVENT));
  }
}

/** 清空当前科室(顶栏「取消选择」动作时调用) */
export function clearCurDeptId(): void {
  setCurDeptId(null);
}

/** 响应式读取当前科室 id(事件驱动 + 跨标签页 storage 同步)——用法同 useOrgId() */
export function useCurDeptId(): number | null {
  const [v, setV] = useState<number | null>(() => getCurDeptId());
  useEffect(() => {
    const l = () => setV(getCurDeptId());
    window.addEventListener(DEPT_CHANGE_EVENT, l as EventListener);
    window.addEventListener('storage', l as EventListener);
    return () => {
      window.removeEventListener(DEPT_CHANGE_EVENT, l as EventListener);
      window.removeEventListener('storage', l as EventListener);
    };
  }, []);
  return v;
}

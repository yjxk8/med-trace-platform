/**
 * 药品出入库列表页（txn 模块）—— 纯单据视图版
 * 数据源：/api/drug-transfer/page（平铺 IPage，total=单据数）+ 行懒展开明细（/drug-transfer/{id}）
 *
 * 列结构（11 列）：
 * [单据编号(含HIS二行)][方向][类型][收货方][发货方][执行对象(弹性,含药柜二行)]
 * [经办人][验收人(含第二验收)][状态(单据+打印)][创建时间][操作(图标)]
 * - 药品名称/数量不在主表展示（用户要求），明细统一走行首 + 展开（懒加载+cache）
 * - 类型=字典 YN0.2.14，值域待后端补充（§6.7-2），确认后填 IO_TYPE_LABELS 即出中文
 *
 * ★2026-12-12 科室口径自动驱动（对标 drugStock 模式，两页行为完全一致）：
 * - 移除筛选栏「科室」手动下拉；科室口径唯一来源 = 顶栏「当前工作科室」
 *   （deptContext 解析 deptCode → 注入 filterRef.deptCode），进页/顶栏切换/重置自动生效
 * - 未选科室（管理员）→ 全量；科室无 deptCode → 提示并显示全部（fail-open）
 * - 快照命中时 filterRef 首屏预填 → ProTable 首个请求即带 deptCode，免闪烁免重复请求
 * - 查询参数语义直接对齐：原科室下拉 value 与 deptContext 快照同源（均为 dept.deptCode）
 * - deptOptions 加载保留：新建单据抽屉（发货方/收货方/执行科室）仍需库房下拉
 * - ⚠️ onSearch 必须 spread filterRef.current 保留 deptCode（整体重建会抹掉自动注入的科室口径）
 * - 统计卡 KPI 为机构级口径（getTransferStats 契约无科室参数，科室过滤只作用于列表）；
 *   后端 stats 支持科室参数后，参照 drugStock StatsCards 的 refreshKey 模式一行接入
 *
 * ★2026-12-12 统一到「用户管理范式」终态（八页统一，基准=mi/mi-config 已收官版）：
 * ① 分页终态迁移：pagination={false} 拔掉 ProTable 内部分页状态机；页码唯一来源 = 自管 ref
 *    （request 不读 params）；gotoPage = 分页唯一驱动入口（切条数回第 1 页）；
 *    通栏 TabPagination 钉白卡底边（总数居左 + 条数切换 + 跳页）；末页删空自动回退
 *    ⚠️ 原 reloadAndRest 全部替换为 reloadTable(true)——内置分页停用后 rest 语义失效，
 *       页码归位必须由 ref 承担（切筛选停旧页/空页的雷）
 * ② 满屏契约：⑲表体定高（TABLE_CHROME=52 + --ubody-h 测高写入 + less min-height 钉底）
 *    + reservedHeight=52；展开明细在表体内部滚动（body 高度恒定）
 * ③ 范式对齐：筛选并入表格大卡；工具条 = 「出入库单据」标题 + ＋新建单据 + 刷新
 *    （「新建单据」从筛选栏移入工具条，对齐 mi/mi-config；行内操作列保留——单据的
 *    查看/打印/删除是行级动作，不搬 mi 系工具条动作组形态）
 * ④ 行/表头密度统一交 index.less（12px/10px，六页基准），删除原内联 onHeaderCell/onCell
 *
 * ⚠️ TS：FillTable 非泛型，回调参数必须显式注解（rowKey/onRow/expandable/showTotal）
 * ⚠️ 列宽纪律：执行对象为唯一弹性列；增删列必须同步改 scroll.x（= 固定列合计 + 弹性列保底）
 */
import {
  AppstoreOutlined,
  ArrowLeftOutlined,
  ArrowRightOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FileTextOutlined,
  PlusOutlined,
  PrinterOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import {
  App,
  Button,
  DatePicker,
  Descriptions,
  Divider,
  Drawer,
  Empty,
  Form,
  Input,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { Dayjs } from 'dayjs';
import type { CSSProperties } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import FillTable from '@/components/FillTable';
import PageFill from '@/components/PageFill';
import TabPagination from '@/components/TabPagination';
import {
  type DrugIoExtendBrief,
  type DrugTransferDetail,
  type DrugTransferDetailItem,
  type DrugTransferItem,
  type DrugTransferPageQuery,
  deleteDrugTransfer,
  getDrugTransferDetail,
  getTransferStats,
  markPrinted,
  pageDrugTransfer,
} from '@/services/drugTransfer';
import { listPharmacyOptions } from '@/services/org/dept';
// ★科室上下文（与 drugStock 同一套接入模板）
import {
  type CurDeptSnapshot,
  getCurDeptId,
  getCurDeptSnapshot,
  resolveCurDept,
  useCurDeptId,
} from '@/utils/deptContext';
import CreateDocDrawer from './CreateDoc';
import {
  dash,
  FlowCard,
  fmtFull,
  IO_TYPE_LABELS,
  renderBatch,
  renderCheckStatus,
  renderDirection,
  renderDocStatus,
  renderExpiry,
  renderExtendOperation,
  renderExtendStatus,
  renderPrintBadge,
} from './shared';
import './index.less';

/** 表头扣减常数（分页外移+藏 toolbar 后仅剩表头≈47+缓冲；微调口诀：表底被裁→调大；
 *  表底与分页条见缝→调小。行/表头密度由 index.less 12px/10px 提供，与六页基准一致） */
const TABLE_CHROME = 52;

// ==================== 常量 ====================
/**
 * 出入库类型字典 YN0.2.14 —— ⚠️ 值域待后端补充（交接文档 §6.7-2，未交付）
 * 拿到值域后在此填入 { code: 中文名 }，类型列/详情即自动出中文；此前显示原始值
 */
const DIRECTION_OPTIONS = [
  { label: '入库', value: '1' },
  { label: '出库', value: '0' },
];

const STATUS_OPTIONS = [
  { label: '待确认', value: '1' },
  { label: '已提交', value: '2' },
];

// ★无 deptCode：科室口径由 deptContext 自动注入 filterRef，不走表单
interface FilterFormValues {
  inoutNo?: string;
  ioDirection?: string;
  inoutStatus?: string;
  range?: [Dayjs, Dayjs] | null;
}

// ==================== 展开行明细表（药品/数量的唯一展示处） ====================
const previewColumns: ColumnsType<DrugTransferDetailItem> = [
  { title: '药品名称', dataIndex: 'drugName', width: 170, ellipsis: true },
  {
    title: '数量',
    dataIndex: 'count',
    width: 80,
    align: 'right',
    render: (_, r) => (r.count != null ? `${r.count}${dash(r.ioUnit)}` : '-'),
  },
  {
    title: '基本数量',
    dataIndex: 'quantity',
    width: 85,
    align: 'right',
    render: (_, r) => r.quantity ?? '-',
  },
  {
    title: '批次号',
    dataIndex: 'batchNumber',
    width: 110,
    render: (_, r) => renderBatch(r.batchNumber ?? ''),
  },
  {
    title: '有效期',
    dataIndex: 'expiryDate',
    width: 150,
    render: (_, r) => renderExpiry(r.expiryDate),
  },
  {
    title: '生产厂家',
    dataIndex: 'phamFactoryName',
    ellipsis: true,
    render: (_, r) => dash(r.phamFactoryName),
  },
];

function ItemsPreview({
  items,
  loading,
}: {
  items: DrugTransferDetailItem[];
  loading: boolean;
}) {
  if (loading)
    return (
      <div style={{ padding: '8px 0', color: '#999', fontSize: 12 }}>
        明细加载中…
      </div>
    );
  if (!items.length)
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无明细" />;
  return (
    <Table
      size="small"
      pagination={false}
      dataSource={items}
      columns={previewColumns}
      rowKey={(_: DrugTransferDetailItem, i?: number) => String(i)}
    />
  );
}

// ==================== 页面 ====================
export default function DrugTransferList() {
  const { message } = App.useApp();
  const { initialState } = useModel('@@initialState');
  // InitialState 生成类型未收敛用户字段（user/currentUser 双兜底，§6.2 宽松读取惯例）；
  // unknown 中转双跳，禁裸 as any（坑 §5-6）
  const userState = initialState as unknown as
    | { user?: { uName?: string }; currentUser?: { uName?: string } }
    | undefined;
  const currentUserName =
    userState?.user?.uName ?? userState?.currentUser?.uName;

  const [form] = Form.useForm<FilterFormValues>();
  const actionRef = useRef<ActionType | undefined>(undefined);

  // ★① 当前工作科室（响应式）：顶栏切换 → 本页自动重查
  const curDeptId = useCurDeptId();

  // ★② 首屏快照（只取一次）：该科室曾解析过 → filterRef 预填 deptCode，
  //     ProTable 首个请求即带科室过滤，免「先全量再过滤」的闪烁与重复请求
  const [initialSnap] = useState<CurDeptSnapshot | null>(getCurDeptSnapshot);

  /** 筛选快照：初始 = 当前科室默认 */
  const filterRef = useRef<DrugTransferPageQuery>(
    initialSnap?.deptCode ? { deptCode: initialSnap.deptCode } : {},
  );

  // ===== ★③ 自管分页（用户管理终版模式；ProTable 内部分页已停用） =====
  // ref = request 闭包唯一页码来源；state = 通栏分页条显示值；切条数回第 1 页
  const pageRef = useRef(1);
  const pageSizeRef = useRef(10);
  const [dataPage, setDataPage] = useState(1);
  const [dataPageSize, setDataPageSize] = useState(10);
  const [dataTotal, setDataTotal] = useState(0);

  /** 分页唯一驱动入口：改 ref → 同步 state → reload（TabPagination onChange 直连） */
  const gotoPage = useCallback((p: number, ps?: number) => {
    const sizeChanged = ps != null && ps !== pageSizeRef.current;
    pageRef.current = Math.max(1, sizeChanged ? 1 : p);
    if (ps != null) pageSizeRef.current = ps;
    setDataPage(pageRef.current);
    setDataPageSize(pageSizeRef.current);
    actionRef.current?.reload();
  }, []);

  /** 重查助手；rest=true 回第 1 页（等价替代原 reloadAndRest——内置分页已停用，
   *  rest 语义失效，页码归位由 ref 承担）；签名与既有调用点完全兼容 */
  const reloadTable = useCallback((rest = false) => {
    if (rest) {
      pageRef.current = 1;
      setDataPage(1);
    }
    actionRef.current?.reload();
  }, []);

  // ===== ★⑲ 表体定高测量契约（用户管理/mi 系同构） =====
  const [tableBodyHeight, setTableBodyHeight] = useState(360);
  const tableFillRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = tableFillRef.current;
    if (!el) return;
    const calc = () => {
      const byParent = el.clientHeight - TABLE_CHROME;
      const byViewport = window.innerHeight - 190; // 视口兜底（mi 系同款）
      setTableBodyHeight(Math.max(200, Math.min(byParent, byViewport)));
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    window.addEventListener('resize', calc);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', calc);
    };
  }, []);
  const tableFillStyle = {
    flex: 1,
    minHeight: 0,
    height: '100%',
    position: 'relative',
    overflow: 'hidden',
    '--ubody-h': `${tableBodyHeight}px`,
  } as CSSProperties;

  // ===== 统计卡（机构级口径；后端 stats 支持科室参数后参照 drugStock refreshKey 接入） =====
  const [stats, setStats] = useState({
    todayIn: 0,
    todayOut: 0,
    pending: 0,
    monthCount: 0,
  });
  const loadStats = async () => {
    try {
      setStats(await getTransferStats());
    } catch {
      /* 统计失败不阻塞列表 */
    }
  };
  useEffect(() => {
    loadStats();
  }, []);

  // ===== 库房下拉数据源（供新建单据抽屉：发货方/收货方/执行科室） =====
  // ★筛选栏「科室」下拉已移除（科室口径 = 顶栏当前科室自动注入）；
  //   listPharmacyOptions 仍需为新建抽屉服务，数据源加载保持不动
  const [deptOptions, setDeptOptions] = useState<
    { label: string; value: string }[]
  >([]);
  const [deptLoading, setDeptLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setDeptLoading(true);
    listPharmacyOptions()
      .then((opts) => {
        if (!cancelled) setDeptOptions(opts);
      })
      .catch(() => {
        /* 静默：下拉是增强信息，不阻塞列表 */
      })
      .finally(() => {
        if (!cancelled) setDeptLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * ★④ 统一应用科室口径（filterRef.deptCode 仅由 deptContext 注入）
   * code 未变化时跳过 reload（防首屏快照命中路径的重复请求）；force=true 强制刷
   */
  const applyDept = useCallback(
    (code?: string, force = false) => {
      const prev = filterRef.current.deptCode;
      const changed = (prev ?? undefined) !== (code || undefined);
      filterRef.current = { ...filterRef.current, deptCode: code || undefined };
      if (force || changed) reloadTable(true);
    },
    [reloadTable],
  );

  /**
   * ★⑤ 当前科室 → 默认口径（进页/顶栏切换/重置共用）
   * 快照命中 → 同步应用；未命中 → 解析科室树；
   * 未选科室 = 全量；解析失败/科室无 deptCode = 清过滤回全量 + 提示（fail-open）
   */
  const syncSeqRef = useRef(0);
  const syncFromCurDept = useCallback(
    async (force = false) => {
      const seq = ++syncSeqRef.current;
      const snap = getCurDeptSnapshot();
      if (snap) {
        applyDept(snap.deptCode, force);
        return;
      }
      const deptId = getCurDeptId();
      if (deptId == null) {
        applyDept(undefined, force); // 管理员/未绑定 → 全量（现状口径）
        return;
      }
      const resolved = await resolveCurDept(deptId);
      if (seq !== syncSeqRef.current) return; // 连续切换：过期解析丢弃
      if (resolved) {
        applyDept(resolved.deptCode, force);
      } else {
        applyDept(undefined, force);
        message.warning('当前科室未配置科室编码，已显示全部单据数据');
      }
    },
    [applyDept, message],
  );

  // ★进页 + 顶栏切换科室（curDeptId 变化）→ 重算默认口径
  useEffect(() => {
    void syncFromCurDept();
  }, [curDeptId, syncFromCurDept]);

  // ===== 行懒展开明细：cache 防重复请求 =====
  const [itemsCache, setItemsCache] = useState<
    Map<number, DrugTransferDetailItem[]>
  >(new Map());
  const [loadingIds, setLoadingIds] = useState<Set<number>>(new Set());
  const fetchItems = async (id: number) => {
    if (itemsCache.has(id) || loadingIds.has(id)) return;
    setLoadingIds((prev) => new Set(prev).add(id));
    try {
      const d = await getDrugTransferDetail(id);
      setItemsCache((prev) => new Map(prev).set(id, d.details ?? []));
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setLoadingIds((prev) => {
        const s = new Set(prev);
        s.delete(id);
        return s;
      });
    }
  };

  // ===== 详情抽屉 =====
  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<DrugTransferDetail>();
  const openDetail = async (id: number) => {
    try {
      setDetail(await getDrugTransferDetail(id));
      setDetailOpen(true);
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  // ===== 新建弹窗 =====
  const [createOpen, setCreateOpen] = useState(false);

  // ===== 操作（保持页码；末页删空由 request 回退兜底） =====
  const handlePrint = async (id: number) => {
    try {
      await markPrinted(id);
      message.success('已标记打印');
      reloadTable(); // print_status/count 已变，刷新当前页（不回第 1 页）
      loadStats();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await deleteDrugTransfer(id);
      message.success('删除成功');
      reloadTable();
      loadStats();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  // ===== 筛选 =====
  /** 方向/状态/日期即选即搜（spread 合并，保留自动注入的 deptCode；回第 1 页） */
  const applyFilter = (patch: Partial<DrugTransferPageQuery>) => {
    filterRef.current = { ...filterRef.current, ...patch };
    reloadTable(true);
  };
  const onSearch = (v: FilterFormValues) => {
    // ★spread 保留 deptCode（科室口径由顶栏注入，查询按钮不得清除）——
    //   原实现整体重建 filterRef，接入自动科室后会把过滤抹掉，此处为必改点
    filterRef.current = {
      ...filterRef.current,
      inoutNo: v.inoutNo?.trim() || undefined,
      ioDirection: v.ioDirection || undefined,
      inoutStatus: v.inoutStatus || undefined,
      beginTime: v.range?.[0]?.format('YYYY-MM-DD'), // 坑#4：yyyy-MM-dd，两端含当天
      endTime: v.range?.[1]?.format('YYYY-MM-DD'),
    };
    reloadTable(true);
  };
  const onReset = () => {
    form.resetFields();
    filterRef.current = {};
    // ★重置 = 回到「当前科室」默认口径（未选科室 → 全量）；force 跨过 changed 判断确保重查
    void syncFromCurDept(true);
  };

  // ===== 列定义（行/表头密度统一交 index.less 12px/10px，六页基准；此处不再内联） =====
  const columns: ProColumns<DrugTransferItem>[] = [
    {
      title: '单据编号',
      dataIndex: 'inoutNo',
      width: 200, // 容纳 20 字符 HIS 单号不折行（截图折行修复点）
      render: (_, r) => (
        <div style={{ lineHeight: '17px', whiteSpace: 'nowrap' }}>
          <div
            style={{
              fontWeight: 600,
              fontSize: 13,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {r.inoutNo}
          </div>
          <div
            style={{
              fontSize: 12,
              color: '#8c8c8c',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={`HIS：${dash(r.hisInoutNo)}`}
          >
            HIS {dash(r.hisInoutNo)}
          </div>
        </div>
      ),
    },
    {
      title: '方向',
      dataIndex: 'ioDirection',
      width: 56,
      render: (_, r) => renderDirection(r.ioDirection),
    },
    {
      // 类型：字典 YN0.2.14 值域未交付，先显原始值；确认后填 IO_TYPE_LABELS 即出中文
      title: '类型',
      dataIndex: 'ioType',
      width: 84,
      ellipsis: true,
      render: (_, r) => dash(IO_TYPE_LABELS[r.ioType ?? ''] ?? r.ioType),
    },
    // 收货方/发货方双向展示：入库看收货方、出库看发货方，另一侧 '-'
    {
      title: '收货方',
      dataIndex: 'inPharmacyName',
      width: 105,
      ellipsis: true,
      render: (_, r) => dash(r.inPharmacyName),
    },
    {
      title: '发货方',
      dataIndex: 'outPharmacyName',
      width: 105,
      ellipsis: true,
      render: (_, r) => dash(r.outPharmacyName),
    },
    {
      // ⚠️ 唯一弹性列：不设 width，容器多余宽度全落这里；第二行灰字显示病区备用药柜
      title: '科室',
      dataIndex: 'deptName',
      render: (_, r) => (
        <div style={{ lineHeight: '16px' }}>
          <div
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={r.deptName ?? ''}
          >
            {r.isMedicineBox === '1' && (
              <Tag color="blue" style={{ marginRight: 4 }}>
                箱
              </Tag>
            )}
            {dash(r.deptName)}
          </div>
          {r.medicineCabinetName && (
            <div
              style={{
                fontSize: 12,
                color: '#8c8c8c',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={r.medicineCabinetName}
            >
              药柜 {r.medicineCabinetName}
            </div>
          )}
        </div>
      ),
    },
    {
      title: '经办人',
      dataIndex: 'operatorName',
      width: 66,
      ellipsis: true,
      render: (_, r) => dash(r.operatorName),
    },
    {
      // 验收人（麻精双人验收合规）：第二验收人灰字第二行
      title: '验收人',
      width: 66,
      render: (_, r) => (
        <div
          style={{ lineHeight: '15px', fontSize: 12 }}
          title={`验收：${dash(r.checkName)} / 第二验收：${dash(r.checkName2)}`}
        >
          <div
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {dash(r.checkName)}
          </div>
          {r.checkName2 && (
            <div
              style={{
                color: '#8c8c8c',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {r.checkName2}
            </div>
          )}
        </div>
      ),
    },
    {
      title: '状态',
      width: 98,
      render: (_, r) => (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            alignItems: 'flex-start',
          }}
        >
          {renderDocStatus(r.inoutStatus)}
          {renderPrintBadge(r.printStatus, r.printCount)}
        </div>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: 135,
      render: (_, r) => fmtFull(r.createTime),
    },
    {
      // 操作图标化：悬停 Tooltip 出文字说明；编辑仅草稿单可见（行级动作，保留行内形态）
      title: '操作',
      valueType: 'option',
      width: 118,
      fixed: 'right',
      render: (_, r) => (
        <Space size={2}>
          <Tooltip title="查看">
            <Button
              type="text"
              size="small"
              icon={<EyeOutlined />}
              onClick={() => openDetail(r.id)}
            />
          </Tooltip>
          <Tooltip title="标记打印">
            <Button
              type="text"
              size="small"
              icon={<PrinterOutlined />}
              onClick={() => handlePrint(r.id)}
            />
          </Tooltip>
          {r.inoutStatus === '1' && (
            <Tooltip title="编辑">
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                onClick={() =>
                  message.info(
                    '编辑页开发中（items 三态坑#2 方案随编辑页落地）',
                  )
                }
              />
            </Tooltip>
          )}
          <Popconfirm
            title={
              r.inoutStatus === '2'
                ? '该单据已提交，删除为物理删除且不可恢复（含全部明细），确定继续？'
                : '确定删除该单据及全部明细？（物理删除，不可恢复）'
            }
            okText="删除"
            okButtonProps={{ danger: true }}
            onConfirm={() => handleDelete(r.id)}
          >
            <Tooltip title="删除">
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
              />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  // ===== KPI 配置 =====
  const kpis = [
    {
      title: '今日入库（笔）',
      value: stats.todayIn,
      icon: <ArrowLeftOutlined />,
      bg: '#1677ff',
    },
    {
      title: '今日出库（笔）',
      value: stats.todayOut,
      icon: <ArrowRightOutlined />,
      bg: '#16a34a',
    },
    {
      title: '待确认单据',
      value: stats.pending,
      icon: <FileTextOutlined />,
      bg: '#fa8c16',
    },
    {
      title: '本月单据（笔）',
      value: stats.monthCount,
      icon: <AppstoreOutlined />,
      bg: '#722ed1',
    },
  ];

  return (
    <PageFill>
      {/* ===== 统计卡（机构级口径；科室过滤见列表） ===== */}
      <div style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
        {kpis.map((k) => (
          <div
            key={k.title}
            style={{
              flex: 1,
              background: '#fff',
              borderRadius: 8,
              padding: '12px 18px',
              display: 'flex',
              alignItems: 'center',
              gap: 14,
            }}
          >
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 8,
                background: k.bg,
                color: '#fff',
                fontSize: 20,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {k.icon}
            </div>
            <div>
              <div style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.2 }}>
                {k.value}
              </div>
              <div style={{ color: '#8c8c8c', fontSize: 13 }}>{k.title}</div>
            </div>
          </div>
        ))}
      </div>

      {/* ===== 大卡：筛选行 + 工具条行 + 表格填充区 + 通栏分页条（mi/mi-config 同构） ===== */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          height: '100%',
          overflow: 'hidden',
          background: '#fff',
          borderRadius: 8,
          padding: '12px 16px 8px',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* 筛选行：方向/状态即选即搜；单号回车或按钮搜；日期区间即选即搜 */}
        <Form
          form={form}
          layout="inline"
          onFinish={onSearch}
          style={{ flexShrink: 0, marginBottom: 8 }}
        >
          <Form.Item name="inoutNo" style={{ marginBottom: 0 }}>
            <Input
              placeholder="单据编号（模糊）"
              allowClear
              style={{ width: 180 }}
            />
          </Form.Item>
          {/* ★科室下拉已移除：科室口径由顶栏「当前工作科室」自动驱动（对标 drugStock） */}
          <Form.Item name="ioDirection" style={{ marginBottom: 0 }}>
            <Select
              placeholder="方向"
              allowClear
              options={DIRECTION_OPTIONS}
              style={{ width: 95 }}
              onChange={(v) => applyFilter({ ioDirection: v || undefined })}
            />
          </Form.Item>
          <Form.Item name="inoutStatus" style={{ marginBottom: 0 }}>
            <Select
              placeholder="状态"
              allowClear
              options={STATUS_OPTIONS}
              style={{ width: 95 }}
              onChange={(v) => applyFilter({ inoutStatus: v || undefined })}
            />
          </Form.Item>
          <Form.Item name="range" style={{ marginBottom: 0 }}>
            <DatePicker.RangePicker
              style={{ width: 240 }}
              onChange={(_, strs) =>
                applyFilter({
                  beginTime: strs?.[0] || undefined,
                  endTime: strs?.[1] || undefined,
                })
              }
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>
            查询
          </Button>
          <Button style={{ marginLeft: 8 }} onClick={onReset}>
            重置
          </Button>
        </Form>

        {/* 工具条行（自画标题 + 新建单据 + 刷新；ProTable toolbar 已由 less 藏掉；
            「新建单据」从筛选栏移入此处——对齐 mi/mi-config「新增在工具条」） */}
        <div className="txn-toolbar">
          <span className="txn-toolbar__title">出入库单据</span>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateOpen(true)}
          >
            新建单据
          </Button>
          <span className="txn-toolbar__divider" />
          <Button
            type="text"
            icon={<ReloadOutlined />}
            title="刷新"
            onClick={() => reloadTable()}
          />
        </div>

        {/* ★⑲ 表格填充区：--ubody-h 由本处写入，index.less 锁 min-height（满屏核心）；
            展开明细在表体内部滚动（body 高度恒定 = scroll.y） */}
        <div
          ref={tableFillRef}
          className="txn-table-fill"
          style={tableFillStyle}
        >
          <FillTable
            pro
            rowKey="id"
            actionRef={actionRef}
            columns={columns}
            search={false}
            options={false} // 自带工具条停用，标题/新建/刷新在自定义工具条
            cardBordered={false}
            tableLayout="fixed"
            reservedHeight={TABLE_CHROME} // ★分页外移后内部仅需预留表头；与 TABLE_CHROME 对齐
            // 固定列合计 1063 + 执行对象保底 ~100；容器更窄出滚动条时降到 1063
            scroll={{ x: 1160 }}
            expandable={{
              // ⚠️ FillTable 无泛型，参数显式注解（TS7006）；药品/数量的唯一展示处
              expandedRowRender: (r: DrugTransferItem) => (
                <ItemsPreview
                  items={itemsCache.get(r.id) ?? []}
                  loading={loadingIds.has(r.id)}
                />
              ),
              onExpand: (expanded: boolean, r: DrugTransferItem) => {
                if (expanded) fetchItems(r.id);
              },
            }}
            pagination={false} // ★内置分页停用，分页由底部通栏条承担（自管 ref 驱动）
            request={async () => {
              try {
                // 页码唯一来源 = 自管 ref（不读 params——ProTable 内部分页已停用）；
                // ★含自动注入的 deptCode（当前科室口径）
                const res = await pageDrugTransfer({
                  ...filterRef.current,
                  page: pageRef.current,
                  size: pageSizeRef.current,
                });
                const total = res.total ?? 0;
                setDataTotal(total);
                // 末页删空回退（删除末页最后一条 / 科室切换致 total 变小）：
                // 一次性重查，无循环
                const lastPage = Math.max(
                  1,
                  Math.ceil(total / pageSizeRef.current),
                );
                if (
                  (res.records ?? []).length === 0 &&
                  pageRef.current > lastPage
                ) {
                  pageRef.current = lastPage;
                  setDataPage(lastPage);
                  actionRef.current?.reload();
                  return { data: [], total, success: true };
                }
                return { data: res.records ?? [], total, success: true };
              } catch (e) {
                message.error((e as Error).message); // 500 toast 原文；401 拦截器处理
                setDataTotal(0);
                return { data: [], total: 0, success: false };
              }
            }}
          />
        </div>

        {/* 通栏分页条：总数居左 + 条数切换 + 跳页；钉白卡底边（共享 TabPagination） */}
        <TabPagination
          current={dataPage}
          pageSize={dataPageSize}
          total={dataTotal}
          onChange={gotoPage}
        />
      </div>

      {/* ===== 详情抽屉：流向对照卡 + 头信息 + 明细全量表 + HIS 扩展单区 ===== */}
      <Drawer
        width={880}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={`出入库单 ${detail?.inoutNo ?? ''}`}
      >
        {/* 流向对照：左出库（发货）→ 右入库（收货） */}
        <FlowCard
          outName={detail?.outPharmacyName}
          inName={detail?.inPharmacyName}
        />
        <Descriptions bordered size="small" column={2}>
          <Descriptions.Item label="出入库编号">
            {detail?.inoutNo}
          </Descriptions.Item>
          <Descriptions.Item label="HIS编号">
            {dash(detail?.hisInoutNo)}
          </Descriptions.Item>
          <Descriptions.Item label="方向">
            {renderDirection(detail?.ioDirection)}
          </Descriptions.Item>
          <Descriptions.Item label="类型">
            {dash(IO_TYPE_LABELS[detail?.ioType ?? ''] ?? detail?.ioType)}
          </Descriptions.Item>
          <Descriptions.Item label="科室">
            {dash(detail?.deptName)}
            {detail?.isMedicineBox === '1' && '（小药箱）'}
          </Descriptions.Item>
          <Descriptions.Item label="病区备用药柜">
            {dash(detail?.medicineCabinetName)}
          </Descriptions.Item>
          <Descriptions.Item label="操作人">
            {detail?.operatorName
              ? `${detail.operatorNo ?? ''} ${detail.operatorName}`
              : '-'}
          </Descriptions.Item>
          <Descriptions.Item label="单据状态">
            {renderDocStatus(detail?.inoutStatus)}
          </Descriptions.Item>
          <Descriptions.Item label="验收人">
            {dash(detail?.checkName)}
          </Descriptions.Item>
          <Descriptions.Item label="第二验收人">
            {dash(detail?.checkName2)}
          </Descriptions.Item>
          <Descriptions.Item label="打印">
            {renderPrintBadge(detail?.printStatus, detail?.printCount) ??
              '未打印'}
          </Descriptions.Item>
          <Descriptions.Item label="创建时间">
            {fmtFull(detail?.createTime)}
          </Descriptions.Item>
        </Descriptions>
        <Table
          style={{ marginTop: 16 }}
          size="small"
          pagination={false}
          rowKey={(_: DrugTransferDetailItem, i?: number) => String(i)}
          dataSource={detail?.details ?? []}
          scroll={{ x: 860 }}
          columns={[
            { title: '药品编码', dataIndex: 'drugCode', width: 90 },
            {
              title: '药品名称',
              dataIndex: 'drugName',
              width: 150,
              ellipsis: true,
            },
            {
              title: '数量',
              width: 75,
              align: 'right',
              render: (_, r: DrugTransferDetailItem) =>
                r.count != null ? `${r.count}${dash(r.ioUnit)}` : '-',
            },
            {
              title: '基本数量',
              dataIndex: 'quantity',
              width: 80,
              align: 'right',
              render: (_, r: DrugTransferDetailItem) => r.quantity ?? '-',
            },
            {
              title: '零售价',
              dataIndex: 'retailPrice',
              width: 75,
              align: 'right',
            },
            {
              title: '零售金额',
              dataIndex: 'retailAmount',
              width: 85,
              align: 'right',
            },
            {
              title: '批次号',
              dataIndex: 'batchNumber',
              width: 110,
              render: (_, r) => renderBatch(r.batchNumber ?? ''),
            },
            {
              title: '有效期',
              dataIndex: 'expiryDate',
              width: 140,
              render: (_, r: DrugTransferDetailItem) =>
                renderExpiry(r.expiryDate),
            },
            {
              title: '处方/申请单号',
              width: 130,
              ellipsis: true,
              render: (_, r: DrugTransferDetailItem) =>
                dash(
                  [r.prescriptionNos, r.reqNos].filter(Boolean).join(' / ') ||
                    null,
                ),
            },
            {
              title: '厂家',
              dataIndex: 'phamFactoryName',
              ellipsis: true,
              render: (_, r: DrugTransferDetailItem) => dash(r.phamFactoryName),
            },
          ]}
        />
        {/* HIS 扩展单区（ioext 集成）：详情 #3 按 hisInoutNo 反查回传；无 HIS 单号整块隐藏（文档 P1） */}
        {detail?.hisInoutNo && (
          <>
            <Divider
              titlePlacement="start"
              orientationMargin={0}
              style={{ marginTop: 20 }}
            >
              HIS 扩展单（来源，共 {detail.hisExt?.length ?? 0} 条）
            </Divider>
            {detail.hisExt?.length ? (
              <Table
                size="small"
                pagination={false}
                rowKey={(r: DrugIoExtendBrief, i?: number) =>
                  r.id != null ? String(r.id) : String(i)
                }
                dataSource={detail.hisExt}
                scroll={{ x: 1000 }}
                columns={[
                  {
                    title: 'HIS 单号',
                    dataIndex: 'orderNumber',
                    width: 150,
                    ellipsis: true,
                  },
                  {
                    title: '方向',
                    dataIndex: 'operationType',
                    width: 70,
                    render: (_, r: DrugIoExtendBrief) =>
                      renderExtendOperation(r.operationType),
                  },
                  {
                    title: '状态',
                    dataIndex: 'status',
                    width: 70,
                    render: (_, r: DrugIoExtendBrief) =>
                      renderExtendStatus(r.status),
                  },
                  {
                    title: '验收状态',
                    dataIndex: 'checkStatus',
                    width: 88,
                    render: (_, r: DrugIoExtendBrief) =>
                      renderCheckStatus(r.checkStatus),
                  },
                  {
                    title: '供货商',
                    dataIndex: 'supplier',
                    width: 110,
                    ellipsis: true,
                    render: (_, r: DrugIoExtendBrief) => dash(r.supplier),
                  },
                  {
                    title: '配送单号',
                    dataIndex: 'deliveryOrderNumber',
                    width: 120,
                    ellipsis: true,
                    render: (_, r: DrugIoExtendBrief) =>
                      dash(r.deliveryOrderNumber),
                  },
                  {
                    title: 'HIS 库房（出→入）',
                    width: 180,
                    ellipsis: true,
                    render: (_, r: DrugIoExtendBrief) =>
                      `${dash(r.outPharmacyName)} → ${dash(r.inPharmacyName)}`,
                  },
                  {
                    title: '操作人',
                    dataIndex: 'operatorName',
                    width: 80,
                    render: (_, r: DrugIoExtendBrief) => dash(r.operatorName),
                  },
                  {
                    title: '操作时间',
                    dataIndex: 'operatorTime',
                    width: 140,
                    render: (_, r: DrugIoExtendBrief) =>
                      fmtFull(r.operatorTime),
                  },
                ]}
              />
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="未关联 HIS 扩展单"
              />
            )}
          </>
        )}
      </Drawer>

      {/* ===== 新建单据：重设计版（Drawer + 表格行内编辑 + 流向卡），实现见 CreateDoc.tsx ===== */}
      <CreateDocDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          reloadTable(true);
          loadStats();
        }}
        deptOptions={deptOptions}
        operatorName={currentUserName}
        // TODO(§6.7-#8)：药品选择器数据源接口交付后一行接入，例如：
        // searchDrugs={(kw) => searchDrugCatalog({ keyword: kw, size: 20 })}
        // 返回 DrugCandidate[]
      />
    </PageFill>
  );
}

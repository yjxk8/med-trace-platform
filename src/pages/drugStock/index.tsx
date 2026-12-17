/**
 * 药品库存列表页（inv 模块，纯查询）
 * 数据源：/api/pharmacy-drug-stock/page-grouped（§2.1-1）
 * - 组级分页：total = 组数，size = 每页组数；children 组内完整、永不跨页拆组
 * - 分组/汇总一律后端算（架构铁律 §5-9）：组头四个汇总字段直绑，前端零计算
 *
 * 展示形态：树形表格 —— 组头行 colSpan 合并展示汇总，子行为批次明细
 * （弃交接文档 P0-2 摊平方案：摊平后 dataSource 长度 > pageSize 且 ≥ total
 * 会触发 antd 本地切片翻页错行；树形模式 dataSource 恒为组数 ≤ size，天然规避）
 *
 * 列结构（10 列）：[药品名称][规格][生产厂家][批次号][生产日期][有效期][库存数量][药箱][创建时间][操作]
 * 数量口径：组头 = 换算汇总「2盒7支」；子行 = 原始「27支」；包装换算率仅组头第二行展示
 *
 * 筛选：药品名称模糊查询（drugNameLike，防抖 300ms）；科室口径完全由顶栏
 * 「当前工作科室」自动驱动（deptContext → pharmacyCode 注入列表 + 统计卡），无手动入口
 *
 * ★2026-12-12 分页终版迁移（对齐用户管理页已验证模式，四页统一）：
 * ① pagination={false} 拔掉 ProTable 内部分页状态机——页码唯一来源 = 自管 ref
 *    （request 不读 params）；gotoPage = 分页唯一驱动入口（切条数回第 1 页）
 * ② 通栏 TabPagination 钉白卡底边：共 N 组居左 + 条数切换 + 跳页
 * ③ 末页删空自动回退（一次性重查，无循环）
 * ④ TABLE_CHROME=52（藏 toolbar 后仅剩表头≈40~47+缓冲）；FillTable reservedHeight=52
 *    对齐；⑲表体定高契约：tsx ResizeObserver 测高设 --ubody-h，
 *    less .ant-table-body{min-height:var(--ubody-h)} 精确相等 → 分页条恒贴卡底
 * ⑤ 筛选栏并入表格大卡 + 自画工具条行（藏 ProTable toolbar）——对齐用户管理形态
 *
 * ⚠️ TS：FillTable 非泛型，回调参数必须显式注解（rowKey/onRow/onExpandedRowsChange）
 * ⚠️ 列变更铁律：增删列/调列序必须同步重算 GROUP_SPANS（元素个数 = 列数、合并区连续）
 */
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { App, Button, Form, Input, Tag, Typography } from 'antd';
import type { CSSProperties, Key } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import FillTable from '@/components/FillTable';
import PageFill from '@/components/PageFill';
import TabPagination from '@/components/TabPagination';
import {
  type DrugStockGroupVO,
  type DrugStockListVO,
  type DrugStockPageQuery,
  getDrugStockPageGrouped,
} from '@/services/inv/drugStock';
import {
  type CurDeptSnapshot,
  getCurDeptId,
  getCurDeptSnapshot,
  resolveCurDept,
  useCurDeptId,
} from '@/utils/deptContext';
import DrugStockDetailDrawer from './DetailDrawer';
import StatsCards from './StatsCards';
import {
  dash,
  expiryFlag,
  fmtDate,
  fmtFull,
  formatTotalInventory,
  renderBatch,
  renderExpiry,
  renderMedicineBox,
  truncateText,
} from './shared';
import './index.less';

/** 表头扣减常数（分页外移+藏 toolbar 后仅剩表头≈40~47+缓冲；
 *  微调口诀：表底被裁→调大；表底与分页条见缝→调小） */
const TABLE_CHROME = 52;

// ==================== 筛选 ====================
// ★无 pharmacyCode：科室口径由 deptContext 自动注入 filterRef，不走表单
interface FilterFormValues {
  drugName?: string;
}

// ==================== 行模型（纯结构转换，零聚合） ====================
type GroupNode = DrugStockGroupVO & { isGroup: true };
type BatchNode = DrugStockListVO & { isGroup: false };
type StockNode = GroupNode | BatchNode;

/** 只加 isGroup 标记（children 顺序由后端保证：批次号 '-' 在前 → id DESC） */
function toTreeData(groups: DrugStockGroupVO[]): StockNode[] {
  return groups.map((g) => ({
    ...g,
    isGroup: true,
    children: (g.children ?? []).map((c) => ({
      ...c,
      isGroup: false as const,
    })),
  }));
}

// ==================== 列定义 ====================
function renderGroupBand(g: GroupNode) {
  return (
    <div style={{ lineHeight: '19px', fontSize: 13 }}>
      <div>
        <span style={{ fontWeight: 600 }}>{dash(g.drugName)}</span>
        <span style={{ color: '#8c8c8c', marginLeft: 8 }}>
          {truncateText(g.drugSpec, 6)}
        </span>
      </div>
      <div style={{ fontSize: 12, color: '#999' }}>
        {truncateText(g.phamFactoryName, 5)}
        {g.packageUnit && g.retailFactor
          ? ` · 1 ${g.packageUnit} =${g.retailFactor} ${g.drugUnit}`
          : ''}
        {` · ${dash(g.pharmacyName)}`}
      </div>
    </div>
  );
}

function buildColumns(onDetail: (id: number) => void): ProColumns<StockNode>[] {
  const cols: ProColumns<StockNode>[] = [
    // ⚠️ 唯一弹性列：不设 width，容器多余宽度全部落到这里
    {
      title: '药品名称',
      dataIndex: 'drugName',
      width: 130,
      render: (_, r) => (r.isGroup ? renderGroupBand(r) : ''),
    },
    { title: '规格', dataIndex: 'drugSpec', width: 100, render: () => '' },
    {
      title: '生产厂家',
      dataIndex: 'phamFactoryName',
      width: 100,
      ellipsis: true,
      render: () => '',
    },
    {
      title: '批次号',
      dataIndex: 'batchNumber',
      width: 120,
      render: (_, r) =>
        r.isGroup ? <Tag>{r.batchCount} 批</Tag> : renderBatch(r.batchNumber),
    },
    {
      title: '生产日期',
      dataIndex: 'productionDate',
      width: 110,
      render: (_, r) => (r.isGroup ? '' : fmtDate(r.productionDate)),
    },
    {
      title: '有效期',
      dataIndex: 'expiryDate',
      width: 140,
      render: (_, r) => {
        if (!r.isGroup) return renderExpiry(r.expiryDate);
        if (r.allLongTerm || !r.nearestExpiry) return <Tag>长期</Tag>;
        return renderExpiry(r.nearestExpiry);
      },
    },
    {
      title: '库存数量',
      dataIndex: 'currentInventory',
      width: 110,
      align: 'right',
      render: (_, r) =>
        r.isGroup ? (
          <Typography.Text strong>
            {formatTotalInventory(
              r.totalInventory,
              r.packageUnit,
              r.retailFactor,
              r.drugUnit,
            )}
          </Typography.Text>
        ) : (
          `${r.currentInventory}${r.drugUnit}`
        ),
    },
    {
      title: '药箱',
      dataIndex: 'isMedicineBox',
      width: 120,
      render: (_, r) =>
        r.isGroup ? (
          r.medBoxCount > 0 ? (
            <Tag color="blue">药箱 ×{r.medBoxCount}</Tag>
          ) : (
            ''
          )
        ) : (
          renderMedicineBox(r.isMedicineBox)
        ),
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: 145,
      render: (_, r) => (r.isGroup ? '' : fmtFull(r.createTime)),
    },
    {
      title: '操作',
      valueType: 'option',
      fixed: 'right',
      width: 90,
      render: (_, r) =>
        r.isGroup
          ? ''
          : [
              <a key="detail" onClick={() => onDetail(r.id)}>
                详情
              </a>,
            ],
    },
  ];

  // 组头合并方案（必须连续无缝隙），与 cols 顺序一一对应，共 10 元素：
  // [名称×3][批次×2][有效期×1][库存×1][药箱×2][操作×1]
  // ⚠️ 增删列/调列序必须同步改这里（元素个数 = 列数）
  const GROUP_SPANS = [3, 0, 0, 2, 0, 1, 1, 2, 0, 1];

  // 改后（组头合并保留；行/表头密度统一交 index.less 12px/10px）：
  cols.forEach((c, i) => {
    c.onCell = (r: StockNode) =>
      r.isGroup ? { colSpan: GROUP_SPANS[i] } : undefined;
  });

  return cols;
}

// ==================== 页面 ====================
export default function DrugStockPage() {
  const { message } = App.useApp();
  const [form] = Form.useForm<FilterFormValues>();
  const actionRef = useRef<ActionType | undefined>(undefined);

  // ★① 当前工作科室（响应式）：顶栏切换 → 本页自动重查
  const curDeptId = useCurDeptId();

  // ★② 首屏快照（只取一次）：该科室曾解析过 → filterRef/stats 预填
  const [initialSnap] = useState<CurDeptSnapshot | null>(getCurDeptSnapshot);

  /** 筛选快照：初始 = 当前科室默认 */
  const filterRef = useRef<DrugStockPageQuery>(
    initialSnap?.deptCode ? { pharmacyCode: initialSnap.deptCode } : {},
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

  /** 重查助手；rest=true 回第 1 页（筛选/重置/科室切换用）——签名与调用点不变 */
  const reloadTable = useCallback((rest = false) => {
    if (rest) {
      pageRef.current = 1;
      setDataPage(1);
    }
    actionRef.current?.reload();
  }, []);

  // ===== ★⑲ 表体定高测量契约（用户管理同款） =====
  const [tableBodyHeight, setTableBodyHeight] = useState(360);
  const tableFillRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = tableFillRef.current;
    if (!el) return;
    const calc = () => {
      const byParent = el.clientHeight - TABLE_CHROME;
      const byViewport = window.innerHeight - 190; // 视口兜底（用户管理同款）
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

  const [detailId, setDetailId] = useState<number | null>(null);
  /** 组展开状态（受控）：新数据到达后默认全展开 */
  const [expandedKeys, setExpandedKeys] = useState<Key[]>([]);

  /** drugNameLike 防抖 300ms；清空立即恢复全量 */
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applyNameFilter = (name: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const v = name.trim();
    filterRef.current = { ...filterRef.current, drugNameLike: v || undefined };
    reloadTable(true);
  };
  const onNameChange = (v: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!v) {
      applyNameFilter('');
      return;
    }
    timerRef.current = setTimeout(() => applyNameFilter(v), 300);
  };
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  /** stats 口径只认 miId + pharmacyCode → 科室口径变化必须联动统计卡重拉 */
  const [statsPharmacyCode, setStatsPharmacyCode] = useState<
    string | undefined
  >(initialSnap?.deptCode);
  /** 重置等场景即使 pharmacyCode 未变也要刷一次 stats */
  const [statsKey, setStatsKey] = useState(0);

  /** ★④ 统一应用科室口径（filterRef + stats 同步；code 未变跳过 reload；force 强制刷） */
  const applyPharmacy = useCallback(
    (code?: string, force = false) => {
      const prev = filterRef.current.pharmacyCode;
      const changed = (prev ?? undefined) !== (code || undefined);
      filterRef.current = {
        ...filterRef.current,
        pharmacyCode: code || undefined,
      };
      setStatsPharmacyCode(code || undefined);
      if (force || changed) reloadTable(true);
    },
    [reloadTable],
  );

  /** ★⑤ 当前科室 → 默认口径（进页/顶栏切换/重置共用；fail-open） */
  const syncSeqRef = useRef(0);
  const syncFromCurDept = useCallback(
    async (force = false) => {
      const seq = ++syncSeqRef.current;
      const snap = getCurDeptSnapshot();
      if (snap) {
        applyPharmacy(snap.deptCode, force);
        return;
      }
      const deptId = getCurDeptId();
      if (deptId == null) {
        applyPharmacy(undefined, force); // 管理员/未绑定 → 全量
        return;
      }
      const resolved = await resolveCurDept(deptId);
      if (seq !== syncSeqRef.current) return; // 连续切换：过期解析丢弃
      if (resolved) {
        applyPharmacy(resolved.deptCode, force);
      } else {
        applyPharmacy(undefined, force);
        message.warning('当前科室未配置科室编码，已显示全部库存数据');
      }
    },
    [applyPharmacy, message],
  );

  // ★进页 + 顶栏切换科室 → 重算默认口径
  useEffect(() => {
    void syncFromCurDept();
  }, [curDeptId, syncFromCurDept]);

  const columns = buildColumns(setDetailId);

  const toggleGroup = (key: string) => {
    setExpandedKeys((keys) =>
      keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key],
    );
  };

  const onReset = () => {
    form.resetFields();
    filterRef.current = {};
    setStatsKey((k) => k + 1);
    // ★重置 = 回到「当前科室」默认口径（且回第 1 页）
    void syncFromCurDept(true);
  };

  return (
    <PageFill>
      {/* 统计卡跟随科室口径：顶栏切科室/重置 → 按当前科室统计；未选科室 → 全院 */}
      <StatsCards pharmacyCode={statsPharmacyCode} refreshKey={statsKey} />

      {/* ===== 大卡：筛选行 + 工具条行 + 表格填充区 + 通栏分页条（用户管理同构） ===== */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          background: '#fff',
          borderRadius: 8,
          padding: '10px 16px 8px',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* 筛选行：药品名称模糊查询（防抖自动搜；回车/按钮立即搜） */}
        <Form
          form={form}
          layout="inline"
          onFinish={() => applyNameFilter(form.getFieldValue('drugName') ?? '')}
          style={{ flexShrink: 0, marginBottom: 8 }}
        >
          <Form.Item name="drugName" style={{ marginBottom: 0 }}>
            <Input
              placeholder="药品名称 / 拼音首字母（如 zsy）"
              allowClear
              style={{ width: 280 }}
              onChange={(e) => onNameChange(e.target.value)}
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>
            查询
          </Button>
          <Button style={{ marginLeft: 8 }} onClick={onReset}>
            重置
          </Button>
        </Form>

        {/* 工具条行（自画标题 + 刷新；ProTable toolbar 已由 less 藏掉） */}
        <div className="ds-toolbar">
          <span className="ds-toolbar__title">库存查询</span>
          <Button
            type="text"
            icon={<ReloadOutlined />}
            title="刷新"
            onClick={() => reloadTable()}
          />
        </div>

        {/* ★⑲ 表格填充区：FillTable 钉满（less absolute）+ scroll.y 与 --ubody-h 精确相等 */}
        <div
          ref={tableFillRef}
          className="ds-table-fill"
          style={tableFillStyle}
        >
          <FillTable
            pro
            rowKey={(r: StockNode) => (r.isGroup ? r.groupKey : String(r.id))}
            actionRef={actionRef}
            columns={columns}
            search={false}
            options={false} // ★toolbar 整体藏掉（标题/刷新由上方工具条行承担）
            cardBordered={false}
            tableLayout="fixed"
            reservedHeight={TABLE_CHROME} // ★与 TABLE_CHROME=52 对齐（源码确认：覆写 scroll.y=boxH-52）
            scroll={{ x: 1100 }}
            expandable={{
              expandedRowKeys: expandedKeys,
              onExpandedRowsChange: (keys: Key[]) => setExpandedKeys([...keys]),
            }}
            onRow={(r: StockNode) => {
              if (r.isGroup)
                return {
                  onClick: () => toggleGroup(r.groupKey),
                  style: { cursor: 'pointer' },
                };
              const flag = expiryFlag(r.expiryDate);
              if (flag === 'expired')
                return { style: { background: '#fff1f0' } };
              if (flag === 'near') return { style: { background: '#fff7e6' } };
              return {};
            }}
            pagination={false} // ★内置分页停用，页码唯一来源 = 自管 ref
            request={async () => {
              try {
                const res = await getDrugStockPageGrouped({
                  ...filterRef.current, // 含自动注入的 pharmacyCode（当前科室口径）
                  page: pageRef.current, // ★页码唯一来源 = 自管 ref（不读 params）
                  size: pageSizeRef.current,
                });
                const total = res.total ?? 0;
                setDataTotal(total);
                // 末页删空回退（科室切换致 total 变小时兜底）：一次性重查，无循环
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
                setExpandedKeys((res.records ?? []).map((g) => g.groupKey));
                return {
                  data: toTreeData(res.records ?? []),
                  total,
                  success: true,
                };
              } catch (e) {
                message.error((e as Error).message); // 500 → toast；401 由拦截器跳登录
                setDataTotal(0);
                return { data: [], total: 0, success: false };
              }
            }}
          />
        </div>

        {/* 通栏分页条：共 N 组居左 + 条数切换 + 跳页；钉白卡底边（组级分页 → unit="组"） */}
        <TabPagination
          current={dataPage}
          pageSize={dataPageSize}
          total={dataTotal}
          unit="组"
          onChange={gotoPage}
        />
      </div>

      <DrugStockDetailDrawer id={detailId} onClose={() => setDetailId(null)} />
    </PageFill>
  );
}

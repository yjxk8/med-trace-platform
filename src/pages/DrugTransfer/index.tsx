/**
 * 药品出入库 —— 单据列表页
 */
import {
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  PrinterOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { useModel } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Descriptions,
  Divider,
  Drawer,
  Empty,
  Input,
  Modal,
  Pagination,
  Popconfirm,
  Select,
  Space,
  Table,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import type { CSSProperties, Key, MouseEvent as ReactMouseEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FillTable from '@/components/FillTable';
import PageFill from '@/components/PageFill';
import { useDict } from '@/hooks/useDict';
import { getDrugOptions } from '@/services/drugInfos';
import {
  listTransferDeptOptions,
  type TransferDeptOption,
} from '@/services/org/dept';
import {
  type DrugTransferDetail,
  type DrugTransferDetailItem,
  type DrugTransferItem,
  type DrugTransferPageQuery,
  deleteDrugTransfer,
  getDrugTransferDetail,
  markPrinted,
  pageDrugTransfer,
} from '@/services/txn/drugTransfer';
import {
  getCurDeptSnapshot,
  resolveCurDept,
  useCurDeptId,
} from '@/utils/deptContext';
import CreateDocDrawer from './CreateDoc';
import StatsCards from './StatsCards';
import {
  DIRECTIONS,
  IO_TYPE_DICT_CODE,
  IO_TYPE_LABELS,
  renderCheckStatus,
  renderDirection,
  renderExtendOperation,
  renderFlowCard,
  renderPrintBadge,
  renderStatus,
} from './shared';
import TracePanel from './TracePanel';
import './index.less';

const TABLE_CHROME = 52;

interface FilterState {
  inoutNo?: string;
  ioDirection?: number;
  ioType?: string;
  inoutStatus?: number;
  printStatus?: number;
}

export default function DrugTransferPage() {
  const { message } = App.useApp();
  const { initialState } = useModel('@@initialState');
  const state = initialState as any;
  const currentUser = state?.login?.user ?? state?.currentUser ?? null;

  /* ==================== 字典翻译（YN0.2.14，走公共层/Redis 缓存） ==================== */
  const { batchTranslate } = useDict();
  const [ioTypeDictMap, setIoTypeDictMap] = useState<Record<string, string>>(
    {},
  );
  useEffect(() => {
    batchTranslate(IO_TYPE_DICT_CODE)
      .then((res) => {
        if (res && Object.keys(res).length > 0) {
          setIoTypeDictMap(res);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mergedIoTypeLabels = useMemo(
    () => ({ ...IO_TYPE_LABELS, ...ioTypeDictMap }),
    [ioTypeDictMap],
  );

  const ioTypeFilterOptions = useMemo(
    () =>
      Object.entries(mergedIoTypeLabels)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([value, label]) => ({
          value,
          label: `${label} (${value})`,
        })),
    [mergedIoTypeLabels],
  );

  /* ==================== 抽屉 / 详情 ==================== */
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<DrugTransferDetail | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<DrugTransferDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  /* ==================== 筛选 ==================== */
  const [filters, setFilters] = useState<FilterState>({});
  const filterRef = useRef<FilterState>({});

  /* ==================== 统计卡刷新 ==================== */
  const [statsKey, setStatsKey] = useState(0);

  /* ==================== 自管分页 ==================== */
  const pageRef = useRef(1);
  const pageSizeRef = useRef(20);
  const [dataPage, setDataPage] = useState(1);
  const [dataPageSize, setDataPageSize] = useState(20);
  const [dataTotal, setDataTotal] = useState(0);

  /* ==================== 列表 / 展开 ==================== */
  const [list, setList] = useState<DrugTransferItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedRowKeys, setExpandedRowKeys] = useState<readonly Key[]>([]);
  const [expandedDetails, setExpandedDetails] = useState<
    Record<number, DrugTransferDetailItem[]>
  >({});

  /* ==================== 行选择（Key[] 与 rowKey="id" 保持同类型） ==================== */
  const [selectedKeys, setSelectedKeys] = useState<Key[]>([]);
  const [selectedRows, setSelectedRows] = useState<DrugTransferItem[]>([]);
  const clearSelection = () => {
    setSelectedKeys([]);
    setSelectedRows([]);
  };
  const selectedOne = selectedRows.length === 1 ? selectedRows[0] : undefined;

  /* ==================== 下拉数据 / 机构数据域 ==================== */
  const [transferDeptOptions, setTransferDeptOptions] = useState<
    TransferDeptOption[]
  >([]);
  const [scopeDeptCode, setScopeDeptCode] = useState<string | null>(
    () => getCurDeptSnapshot()?.deptCode ?? null,
  );
  const [scopeReady, setScopeReady] = useState(false);
  const [scopeFailed, setScopeFailed] = useState(false);
  const curDeptId = useCurDeptId();
  const currentDept = useMemo<TransferDeptOption | null>(() => {
    const matched = transferDeptOptions.find(
      (dept) => dept.deptId === curDeptId,
    );
    if (matched) return matched;

    const snapshot = getCurDeptSnapshot(curDeptId ?? undefined);
    const deptCode = scopeDeptCode ?? snapshot?.deptCode;
    if (!deptCode) return null;
    return {
      label: snapshot?.deptName
        ? `${snapshot.deptName}（${deptCode}）`
        : deptCode,
      value: deptCode,
      deptCode,
      deptId: curDeptId ?? 0,
      deptName: snapshot?.deptName ?? deptCode,
      deptType: 0,
    };
  }, [curDeptId, scopeDeptCode, transferDeptOptions]);

  /* ==================== 表体定高测量 ==================== */
  const [tableBodyHeight, setTableBodyHeight] = useState(360);
  const tableFillRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = tableFillRef.current;
    if (!el) return;
    const calc = () => {
      const byParent = el.clientHeight - TABLE_CHROME;
      const byViewport = window.innerHeight - 190;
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

  /* ==================== 药品联想 ==================== */
  const searchDrugs = useCallback(async (keyword: string) => {
    const options = await getDrugOptions({ keyword, limit: 20 });
    return options.map((item) => ({
      drugCode: item.phamCode,
      drugName: item.phamName,
      spec: item.phamSpec,
      ioUnit: item.phamUnit,
      factor: Number(item.packageFactor ?? 1) || 1,
      retailPrice: item.retailPrice,
    }));
  }, []);

  /* ==================== 数据加载 ==================== */
  const load = useCallback(async () => {
    clearSelection();
    if (scopeFailed) {
      setList([]);
      setDataTotal(0);
      return;
    }
    setLoading(true);
    try {
      const res = await pageDrugTransfer({
        ...(filterRef.current as DrugTransferPageQuery),
        ...(scopeDeptCode ? { deptCode: scopeDeptCode } : {}),
        page: pageRef.current,
        size: pageSizeRef.current,
      });
      const records = res?.records ?? [];
      const total = res?.total ?? 0;
      setDataTotal(total);

      const lastPage = Math.max(1, Math.ceil(total / pageSizeRef.current));
      if (records.length === 0 && pageRef.current > lastPage) {
        pageRef.current = lastPage;
        setDataPage(lastPage);
        void load();
        return;
      }
      setList(records);
    } catch {
      setList([]);
      setDataTotal(0);
    } finally {
      setLoading(false);
    }
  }, [scopeDeptCode, scopeFailed]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await listTransferDeptOptions();
        if (!alive) return;
        setTransferDeptOptions(list ?? []);
      } catch {
        /* 拦截器已提示 */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (curDeptId == null) {
        if (alive) {
          setScopeDeptCode(null);
          setScopeFailed(false);
          setScopeReady(true);
        }
        return;
      }
      const cached = getCurDeptSnapshot(curDeptId);
      if (cached) {
        if (alive) {
          setScopeDeptCode(cached.deptCode);
          setScopeFailed(false);
          setScopeReady(true);
        }
        return;
      }
      const resolved = await resolveCurDept(curDeptId);
      if (alive) {
        setScopeDeptCode(resolved?.deptCode ?? null);
        setScopeFailed(!resolved?.deptCode);
        setScopeReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [curDeptId]);

  useEffect(() => {
    if (scopeReady) void load();
  }, [load, scopeReady]);

  /* ==================== 筛选 / 分页 ==================== */
  const doSearch = () => {
    filterRef.current = { ...filters };
    pageRef.current = 1;
    setDataPage(1);
    setStatsKey((k) => k + 1);
    void load();
  };

  const doReset = () => {
    setFilters({});
    filterRef.current = {};
    pageRef.current = 1;
    setDataPage(1);
    setStatsKey((k) => k + 1);
    void load();
  };

  const gotoPage = (p: number, ps?: number) => {
    const sizeChanged = ps != null && ps !== pageSizeRef.current;
    pageRef.current = Math.max(1, sizeChanged ? 1 : p);
    if (ps != null) pageSizeRef.current = ps;
    setDataPage(pageRef.current);
    setDataPageSize(pageSizeRef.current);
    void load();
  };

  /* ==================== 详情 / 编辑 ==================== */
  const openDetail = useCallback(async (id: number) => {
    setDetail(null);
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const d = await getDrugTransferDetail(id);
      setDetail(d ?? null);
    } catch {
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const openEdit = useCallback(async (r: DrugTransferItem) => {
    try {
      const d = await getDrugTransferDetail(r.id);
      setEditing(d ?? null);
      setCreateOpen(true);
    } catch {
      /* 拦截器已提示 */
    }
  }, []);

  const openCreate = () => {
    setEditing(null);
    setCreateOpen(true);
  };

  const closeCreate = () => {
    setCreateOpen(false);
    setEditing(null);
  };

  const handleSaved = useCallback(() => {
    setExpandedDetails({});
    setStatsKey((k) => k + 1);
    void load();
  }, [load]);

  const handlePrint = useCallback(
    async (r: DrugTransferItem) => {
      try {
        await markPrinted(r.id);
        message.success('已登记打印');
        void load();
        if (detail?.id === r.id) await openDetail(r.id);
      } catch {
        /* 拦截器已提示 */
      }
    },
    [detail?.id, load, message, openDetail],
  );

  const handleDelete = useCallback(
    async (r: DrugTransferItem) => {
      try {
        await deleteDrugTransfer(r.id);
        message.success('已删除');
        if (detail?.id === r.id) {
          setDetailOpen(false);
          setDetail(null);
        }
        setExpandedDetails((current) => {
          const next = { ...current };
          delete next[r.id];
          return next;
        });
        setStatsKey((k) => k + 1);
        void load();
      } catch {
        /* 拦截器已提示 */
      }
    },
    [detail?.id, load, message],
  );

  const confirmDelete = (r: DrugTransferItem) => {
    Modal.confirm({
      title: `删除单据「${r.inoutNo}」？`,
      content: '已生成追溯码的单据后端会拒绝删除；删除后不可恢复。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: () => handleDelete(r),
    });
  };

  const loadExpanded = useCallback(
    async (row: DrugTransferItem) => {
      if (expandedDetails[row.id]) return;
      try {
        const result = await getDrugTransferDetail(row.id);
        setExpandedDetails((current) => ({
          ...current,
          [row.id]: result.details ?? [],
        }));
      } catch {
        setExpandedDetails((current) => ({ ...current, [row.id]: [] }));
      }
    },
    [expandedDetails],
  );

  /* ==================== 行事件 ==================== */
  const toggleRow = (r: DrugTransferItem) => {
    const key = r.id;
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
    setSelectedRows((prev) =>
      prev.some((x) => x.id === key)
        ? prev.filter((x) => x.id !== key)
        : [...prev, r],
    );
  };

  const onRow = (r: DrugTransferItem) => ({
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      const el = e.target as HTMLElement;
      if (el.closest('.ant-table-selection-column')) return;
      if (el.closest('.ant-table-expanded-row')) return;
      toggleRow(r);
    },
    onDoubleClick: () => {
      if (r.inoutStatus === 2) void openEdit(r);
      else void openDetail(r.id);
    },
  });

  const rowSelection = {
    selectedRowKeys: selectedKeys,
    columnWidth: 32,
    onChange: (keys: readonly Key[], rows: readonly DrugTransferItem[]) => {
      setSelectedKeys([...keys]);
      setSelectedRows([...rows]);
    },
  };

  /* ==================== 列定义 ==================== */
  const columns: ColumnsType<DrugTransferItem> = useMemo(
    () => [
      {
        title: '单据号',
        dataIndex: 'inoutNo',
        fixed: 'left',
        width: 200,
        render: (v: string, r: DrugTransferItem) => (
          <Typography.Link onClick={() => void openDetail(r.id)}>
            {v}
          </Typography.Link>
        ),
      },
      {
        title: '方向',
        dataIndex: 'ioDirection',
        width: 80,
        render: (v?: number | null) => renderDirection(v),
      },
      {
        title: '类型',
        dataIndex: 'ioType',
        width: 130,
        ellipsis: true,
        render: (v?: string | null) => {
          if (!v) return '-';
          const code = String(v);
          const name = mergedIoTypeLabels[code];
          return name ? <span title={`${name} (${code})`}>{name}</span> : code;
        },
      },
      {
        title: '入库药房',
        dataIndex: 'inPharmacyName',
        width: 150,
        ellipsis: true,
      },
      {
        title: '出库药房',
        dataIndex: 'outPharmacyName',
        width: 150,
        ellipsis: true,
      },
      {
        title: '操作人',
        dataIndex: 'operatorName',
        width: 100,
        ellipsis: true,
      },
      {
        title: '操作时间',
        dataIndex: 'createTime',
        width: 160,
        ellipsis: true,
        render: (v?: string | null) =>
          v ? dayjs(v).format('YYYY-MM-DD HH:mm:ss') : '-',
      },
      {
        title: '单据状态',
        dataIndex: 'inoutStatus',
        width: 90,
        render: (v?: number | null) => renderStatus(v),
      },
      {
        title: '打印',
        dataIndex: 'printStatus',
        width: 90,
        render: (v?: number | null) => renderPrintBadge(v),
      },
      {
        title: 'HIS 单号',
        dataIndex: 'hisInoutNo',
        width: 170,
        ellipsis: true,
        render: (v?: string | null) =>
          v || <span style={{ color: '#bfbfbf' }}>—</span>,
      },
    ],
    [mergedIoTypeLabels, openDetail],
  );

  const detailColumns: ColumnsType<DrugTransferDetailItem> = useMemo(
    () => [
      { title: '序号', key: 'idx', width: 60, render: (_, __, i) => i + 1 },
      { title: '药品编码', dataIndex: 'drugCode', width: 130 },
      { title: '药品名称', dataIndex: 'drugName', width: 180, ellipsis: true },
      { title: '批次号', dataIndex: 'batchNumber', width: 110 },
      { title: '数量', dataIndex: 'count', width: 80, align: 'right' },
      { title: '基本数量', dataIndex: 'quantity', width: 90, align: 'right' },
      { title: '单位', dataIndex: 'ioUnit', width: 70 },
      { title: '零售价', dataIndex: 'retailPrice', width: 90, align: 'right' },
      {
        title: '零售金额',
        dataIndex: 'retailAmount',
        width: 100,
        align: 'right',
      },
      {
        title: '处方号',
        dataIndex: 'prescriptionNos',
        width: 140,
        ellipsis: true,
        render: (v?: string | null) =>
          v || <span style={{ color: '#bfbfbf' }}>—</span>,
      },
    ],
    [],
  );

  /* ==================== 渲染 ==================== */
  return (
    <PageFill>
      <StatsCards refreshKey={statsKey} deptCode={scopeDeptCode} />

      <div
        style={{
          flex: 1,
          minHeight: 0,
          background: '#fff',
          borderRadius: 8,
          padding: '12px 16px 8px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* 筛选区 */}
        <div
          style={{
            display: 'flex',
            gap: 8,
            marginBottom: 8,
            flexShrink: 0,
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          <Input
            allowClear
            style={{ width: 200 }}
            placeholder="单据号"
            value={filters.inoutNo}
            onChange={(e) =>
              setFilters((f) => ({ ...f, inoutNo: e.target.value }))
            }
            onPressEnter={doSearch}
          />
          <Select
            allowClear
            style={{ width: 110 }}
            placeholder="方向"
            options={DIRECTIONS}
            value={filters.ioDirection}
            onChange={(v) => setFilters((f) => ({ ...f, ioDirection: v }))}
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            style={{ width: 190 }}
            placeholder="出入库类型"
            options={ioTypeFilterOptions}
            value={filters.ioType}
            onChange={(v) => setFilters((f) => ({ ...f, ioType: v }))}
          />
          <Select
            allowClear
            style={{ width: 130 }}
            placeholder="单据状态"
            options={[
              { value: 1, label: '暂存' },
              { value: 2, label: '待验收' },
              { value: 3, label: '已验收' },
              { value: 4, label: '已打印' },
              { value: 9, label: '已作废' },
            ]}
            value={filters.inoutStatus}
            onChange={(v) => setFilters((f) => ({ ...f, inoutStatus: v }))}
          />
          <Select
            allowClear
            style={{ width: 130 }}
            placeholder="打印状态"
            options={[
              { value: 1, label: '未打印' },
              { value: 2, label: '已打印' },
            ]}
            value={filters.printStatus}
            onChange={(v) => setFilters((f) => ({ ...f, printStatus: v }))}
          />
          <Button type="primary" onClick={doSearch}>
            查询
          </Button>
          <Button onClick={doReset}>重置</Button>
        </div>

        {scopeFailed && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 8, flexShrink: 0 }}
            message="当前工作科室编码解析失败，已阻止加载全机构单据"
          />
        )}

        {/* 工具条 */}
        <div className="txn-toolbar">
          <span className="txn-toolbar__title">出入库单据</span>
          <span className="txn-toolbar__divider" />

          <Button
            type="primary"
            icon={<PlusOutlined />}
            title="新建单据"
            onClick={openCreate}
          />
          <Button
            type="text"
            icon={<ReloadOutlined />}
            title="刷新"
            onClick={() => void load()}
          />
          <span className="txn-toolbar__divider" />

          <Button
            type="text"
            icon={<EyeOutlined />}
            title="查看详情（选中 1 项，或点单据号）"
            disabled={!selectedOne}
            onClick={() => selectedOne && void openDetail(selectedOne.id)}
          />
          <Button
            type="text"
            icon={<EditOutlined />}
            title="编辑（选中 1 项，或双击行）"
            disabled={selectedOne?.inoutStatus !== 2}
            onClick={() => selectedOne && void openEdit(selectedOne)}
          />
          <Button
            type="text"
            icon={<PrinterOutlined />}
            title="登记打印（选中 1 项）"
            disabled={!selectedOne}
            onClick={() => selectedOne && void handlePrint(selectedOne)}
          />
          <Button
            type="text"
            danger
            icon={<DeleteOutlined />}
            title="删除选中"
            disabled={!selectedOne}
            onClick={() => selectedOne && confirmDelete(selectedOne)}
          />

          {selectedKeys.length > 0 && (
            <span
              style={{
                marginLeft: 8,
                fontSize: 12,
                color: 'rgba(0,0,0,0.45)',
                whiteSpace: 'nowrap',
              }}
            >
              已选 {selectedKeys.length} 项
              <a style={{ marginLeft: 6 }} onClick={clearSelection}>
                清空
              </a>
            </span>
          )}
        </div>

        {/* 表格填充区 */}
        <div
          ref={tableFillRef}
          className="txn-table-fill"
          style={tableFillStyle}
        >
          <FillTable
            rowKey="id"
            loading={loading}
            dataSource={list}
            columns={columns}
            rowSelection={rowSelection}
            onRow={onRow}
            tableAlertRender={false}
            tableAlertOptionRender={false}
            search={false}
            options={false}
            cardBordered={false}
            tableLayout="fixed"
            reservedHeight={TABLE_CHROME}
            scroll={{ x: 1400 }}
            pagination={false}
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无出入库单据"
                >
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={openCreate}
                  >
                    新建单据
                  </Button>
                </Empty>
              ),
            }}
            expandable={{
              expandedRowKeys,
              onExpandedRowsChange: (keys: readonly Key[]) => {
                setExpandedRowKeys(keys);
                const added = keys.find(
                  (key) => !expandedRowKeys.includes(key),
                );
                if (added != null) {
                  const row = list.find((item) => item.id === Number(added));
                  if (row) void loadExpanded(row);
                }
              },
              expandedRowRender: (r: DrugTransferItem) => (
                <Table
                  size="small"
                  rowKey={(it: DrugTransferDetailItem) => String(it.id)}
                  loading={expandedDetails[r.id] == null}
                  dataSource={expandedDetails[r.id] ?? []}
                  columns={detailColumns}
                  pagination={false}
                />
              ),
            }}
          />
        </div>

        {/* 通栏分页条 */}
        <div
          style={{
            flexShrink: 0,
            marginTop: 8,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ color: 'rgba(0,0,0,0.45)' }}>共 {dataTotal} 条</span>
          <Pagination
            size="small"
            current={dataPage}
            pageSize={dataPageSize}
            total={dataTotal}
            showSizeChanger
            showQuickJumper
            pageSizeOptions={[10, 20, 50]}
            onChange={gotoPage}
          />
        </div>
      </div>

      {/* 新建 / 编辑抽屉 */}
      <CreateDocDrawer
        open={createOpen}
        onClose={closeCreate}
        onCreated={handleSaved}
        onUpdated={handleSaved}
        deptOptions={transferDeptOptions.map(({ label, value }) => ({
          label,
          value,
        }))}
        transferDeptOptions={transferDeptOptions}
        currentDept={currentDept}
        currentUser={currentUser}
        searchDrugs={searchDrugs}
        initial={editing}
      />

      {/* 详情抽屉 */}
      <Drawer
        width={960}
        open={detailOpen}
        onClose={() => {
          setDetailOpen(false);
          setDetail(null);
        }}
        title={
          <Space>
            <span>出入库单详情</span>
            {detail?.inoutNo && (
              <Typography.Text copyable style={{ fontSize: 13 }}>
                {detail.inoutNo}
              </Typography.Text>
            )}
          </Space>
        }
        loading={detailLoading}
        extra={
          detail && (
            <Space>
              <Button
                icon={<EditOutlined />}
                disabled={detail.inoutStatus !== 2}
                onClick={() => void openEdit(detail)}
              >
                编辑
              </Button>
              <Popconfirm
                title="确定删除该单据？"
                description="已生成追溯码时后端会拒绝删除"
                okText="删除"
                okButtonProps={{ danger: true }}
                onConfirm={() => void handleDelete(detail)}
              >
                <Button danger icon={<DeleteOutlined />}>
                  删除
                </Button>
              </Popconfirm>
            </Space>
          )
        }
      >
        {detail && (
          <>
            <Descriptions size="small" column={3} bordered>
              <Descriptions.Item label="单据号">
                {detail.inoutNo}
              </Descriptions.Item>
              <Descriptions.Item label="方向">
                {renderDirection(detail.ioDirection)}
              </Descriptions.Item>
              <Descriptions.Item label="类型">
                {detail.ioType
                  ? (mergedIoTypeLabels[String(detail.ioType)] ?? detail.ioType)
                  : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="单据状态">
                {renderStatus(detail.inoutStatus)}
              </Descriptions.Item>
              <Descriptions.Item label="打印">
                {renderPrintBadge(detail.printStatus)}
              </Descriptions.Item>
              <Descriptions.Item label="HIS 单号">
                {detail.hisInoutNo || (
                  <span style={{ color: '#bfbfbf' }}>—</span>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="操作人">
                {detail.operatorName ?? '-'}
              </Descriptions.Item>
              <Descriptions.Item label="操作时间">
                {detail.createTime
                  ? dayjs(detail.createTime).format('YYYY-MM-DD HH:mm:ss')
                  : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="科室">
                {detail.deptName ?? '-'}
              </Descriptions.Item>
            </Descriptions>

            <Divider
              titlePlacement="start"
              orientationMargin={0}
              style={{ marginTop: 16 }}
            >
              流向
            </Divider>
            {renderFlowCard(detail)}

            <Divider
              titlePlacement="start"
              orientationMargin={0}
              style={{ marginTop: 20 }}
            >
              明细（{detail.details?.length ?? 0}）
            </Divider>
            <Table
              size="small"
              rowKey={(it: DrugTransferDetailItem) => String(it.id)}
              dataSource={detail.details ?? []}
              columns={detailColumns}
              pagination={false}
              scroll={{ x: 900 }}
            />

            <Divider
              titlePlacement="start"
              orientationMargin={0}
              style={{ marginTop: 20 }}
            >
              追溯码
            </Divider>
            <TracePanel
              detail={detail}
              onRefresh={() => void openDetail(detail.id)}
            />

            {detail.hisExt?.length ? (
              <>
                <Divider
                  titlePlacement="start"
                  orientationMargin={0}
                  style={{ marginTop: 20 }}
                >
                  HIS 扩展单
                </Divider>
                <Descriptions size="small" column={3} bordered>
                  <Descriptions.Item label="HIS 单号">
                    {detail.hisInoutNo}
                  </Descriptions.Item>
                  <Descriptions.Item label="扩展单号">
                    {detail.hisExt[0].orderNumber ?? '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="操作类型">
                    {renderExtendOperation(detail.hisExt[0].operationType)}
                  </Descriptions.Item>
                  <Descriptions.Item label="验收状态">
                    {renderCheckStatus(detail.hisExt[0].checkStatus)}
                  </Descriptions.Item>
                  <Descriptions.Item label="系统类型">
                    {detail.hisExt[0].systemType ?? '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="HIS 操作时间">
                    {detail.hisExt[0].operatorTime
                      ? dayjs(detail.hisExt[0].operatorTime).format(
                          'YYYY-MM-DD HH:mm:ss',
                        )
                      : '-'}
                  </Descriptions.Item>
                </Descriptions>
              </>
            ) : null}
          </>
        )}
      </Drawer>
    </PageFill>
  );
}

/**
 * 药品出入库 —— 单据列表页
 * 数据源：GET /api/drug-transfer/page、/stats、/{id}
 *          PUT /api/drug-transfer、/{id}/print；DELETE /api/drug-transfer/{id}
 *
 * ⚠️ 租户铁律（§5.1-1）：miId 由服务层注入，页面不出现 miId 传参
 * ⚠️ 业务错误 HTTP 500 + {code,message}（§6.5-4），拦截器统一 toast → catch 内不再 message.error
 * ⚠️ 删除是物理删除、无回收站（坑#8）→ 二次确认文案必须保留"不可恢复"
 * ⚠️ 已提交单据（inoutStatus='2'）不可编辑（PUT 返回 40004）→ 按钮置灰
 */
import {
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FileAddOutlined,
  PrinterOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Divider,
  Drawer,
  Flex,
  Input,
  Popconfirm,
  Row,
  Select,
  Space,
  Table,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import FillTable from '@/components/FillTable';
import PageFill from '@/components/PageFill';
import TabPagination from '@/components/TabPagination';
import { getDrugOptions } from '@/services/drugInfos';
import { listPharmacyOptions } from '@/services/org/dept';
import {
  type DrugTransferDetail,
  type DrugTransferDetailItem,
  type DrugTransferItem,
  type DrugTransferPageQuery,
  deleteDrugTransfer,
  getDrugTransferDetail,
  getTransferStats,
  markPrinted,
  pageDrugTransfer,
} from '@/services/txn/drugTransfer';
import {
  getCurDeptSnapshot,
  resolveCurDept,
  useCurDeptId,
} from '@/utils/deptContext';
import CreateDocDrawer from './CreateDoc';
import styles from './index.less';
import {
  DIRECTIONS,
  renderDirection,
  renderFlowCard,
  renderPrintBadge,
  renderStatus,
} from './shared';
import TracePanel from './TracePanel';

/** 统计 VO（⚠️ 字段名以后端 StatsVO 实际返回为准） */
interface StatsVO {
  todayIn?: number;
  todayOut?: number;
  pending?: number;
  monthCount?: number;
}

interface FilterState {
  inoutNo?: string;
  ioDirection?: number;
  ioType?: string;
  inoutStatus?: number;
  printStatus?: number;
}

/** HIS 扩展单 checkStatus：数字 0/1/2/3（⚠️ 与 operationType 的中文枚举不同源，坑#12） */
export default function DrugTransferPage() {
  const { message } = App.useApp();

  /* ==================== 抽屉 / 详情 ==================== */
  const [createOpen, setCreateOpen] = useState(false);
  /** ★有值 = 编辑模式（复用 CreateDocDrawer） */
  const [editing, setEditing] = useState<DrugTransferDetail | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<DrugTransferDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  /* ==================== 筛选 / 分页 ==================== */
  const [filters, setFilters] = useState<FilterState>({});
  const [applied, setApplied] = useState<FilterState>({});
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);

  /* ==================== 列表 / 统计 ==================== */
  const [list, setList] = useState<DrugTransferItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<StatsVO>({});
  const [expandedRowKeys, setExpandedRowKeys] = useState<readonly React.Key[]>(
    [],
  );
  const [expandedDetails, setExpandedDetails] = useState<
    Record<number, DrugTransferDetailItem[]>
  >({});

  /* ==================== 下拉数据 ==================== */
  const [deptOptions, setDeptOptions] = useState<
    { label: string; value: string }[]
  >([]);
  const [scopeDeptCode, setScopeDeptCode] = useState<string | null>(
    () => getCurDeptSnapshot()?.deptCode ?? null,
  );
  const [scopeReady, setScopeReady] = useState(false);
  const [scopeFailed, setScopeFailed] = useState(false);
  const curDeptId = useCurDeptId();

  const searchDrugs = useCallback(async (keyword: string) => {
    const options = await getDrugOptions({
      keyword,
      limit: 20,
    });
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

  /** 列表：服务层注入 miId */
  const load = useCallback(async () => {
    if (scopeFailed) {
      setList([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    try {
      const res = await pageDrugTransfer({
        ...(applied as DrugTransferPageQuery),
        ...(scopeDeptCode ? { deptCode: scopeDeptCode } : {}),
        page,
        size,
      });
      setList(res?.records ?? []);
      setTotal(res?.total ?? 0);
    } catch {
      // 拦截器已统一 toast，此处仅清空展示
      setList([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [applied, page, scopeDeptCode, scopeFailed, size]);

  /** 统计卡 */
  const loadStats = useCallback(async () => {
    try {
      const s = await getTransferStats();
      setStats(s ?? {});
    } catch {
      setStats({});
    }
  }, []);

  /** 科室 / 药房下拉：一次请求，两处复用（入库科室即药房，deptCode = inPharmacyCode） */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await listPharmacyOptions();
        if (!alive) return;
        const opts = (list ?? []).map((it: any) => ({
          label: it.deptName ?? it.label,
          value: it.deptCode ?? it.value,
        }));
        setDeptOptions(opts);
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

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  /* ==================== 交互 ==================== */

  const onSearch = () => {
    setPage(1);
    setApplied(filters);
  };

  const onReset = () => {
    setFilters({});
    setPage(1);
    setApplied({});
  };

  /** 打开详情：先清空再拉，避免闪现上一条数据 */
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

  /** ★编辑：拉完整详情后复用新建抽屉（含明细回填） */
  const openEdit = useCallback(async (r: DrugTransferItem) => {
    try {
      const d = await getDrugTransferDetail(r.id);
      setEditing(d ?? null);
      setCreateOpen(true);
    } catch {
      /* 拦截器已提示 */
    }
  }, []);

  const closeCreate = () => {
    setCreateOpen(false);
    setEditing(null);
  };

  /** 新建 / 编辑成功后的统一回调 */
  const handleSaved = useCallback(() => {
    setExpandedDetails({});
    void load();
    void loadStats();
  }, [load, loadStats]);

  /** 登记打印（坑#7：必须刷新列表 + 详情，否则打印标记不回显） */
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

  /** 删除：物理删除、无回收站（坑#8） */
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
        void load();
        void loadStats();
      } catch {
        /* 拦截器已提示 */
      }
    },
    [detail?.id, load, loadStats, message],
  );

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
        setExpandedDetails((current) => ({
          ...current,
          [row.id]: [],
        }));
      }
    },
    [expandedDetails],
  );

  /* ==================== 表格 ==================== */

  const columns: ColumnsType<DrugTransferItem> = useMemo(
    () => [
      {
        title: '单据号',
        dataIndex: 'inoutNo',
        fixed: 'left',
        width: 200,
        // ★修复：箭头函数没有 arguments，必须用 render 的第二个参数 record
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
        width: 110,
        render: (v?: string | null) => v ?? '-',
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
      {
        title: '操作',
        key: 'ops',
        fixed: 'right',
        width: 200,
        render: (_, r) => {
          const editable = r.inoutStatus === 2;
          return (
            <Space size={4}>
              <Button
                type="link"
                size="small"
                icon={<EyeOutlined />}
                onClick={() => void openDetail(r.id)}
              >
                查看
              </Button>
              <Tooltip title={!editable ? '仅待验收单据允许编辑' : undefined}>
                <Button
                  type="link"
                  size="small"
                  icon={<EditOutlined />}
                  disabled={!editable}
                  onClick={() => void openEdit(r)}
                >
                  编辑
                </Button>
              </Tooltip>
              <Button
                type="link"
                size="small"
                icon={<PrinterOutlined />}
                onClick={() => void handlePrint(r)}
              >
                打印
              </Button>
              <Popconfirm
                title="确定删除该单据？"
                description={'删除采用逻辑删除；已生成追溯码的单据禁止删除'}
                okText="删除"
                okButtonProps={{ danger: true }}
                cancelText="取消"
                onConfirm={() => void handleDelete(r)}
              >
                <Button
                  type="link"
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                >
                  删除
                </Button>
              </Popconfirm>
            </Space>
          );
        },
      },
    ],
    [handleDelete, handlePrint, openDetail, openEdit],
  );

  /** 明细列（行展开 / 详情抽屉共用） */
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
      {/* ===== 统计卡 ===== */}
      <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
        <Col span={6}>
          <Card size="small" className={styles.statCard}>
            <Typography.Text type="secondary">今日入库</Typography.Text>
            <div className={styles.statValue}>{stats.todayIn ?? 0}</div>
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" className={styles.statCard}>
            <Typography.Text type="secondary">本月单据</Typography.Text>
            <div className={styles.statValue}>{stats.monthCount ?? 0}</div>
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" className={styles.statCard}>
            <Typography.Text type="secondary">今日出库</Typography.Text>
            <div className={styles.statValue}>{stats.todayOut ?? 0}</div>
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" className={styles.statCard}>
            <Typography.Text type="secondary">待验收</Typography.Text>
            <div className={styles.statValue}>{stats.pending ?? 0}</div>
          </Card>
        </Col>
      </Row>

      {scopeFailed && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="当前工作科室编码解析失败，已阻止加载全机构单据"
        />
      )}

      {/* ===== 筛选条 ===== */}
      <Flex gap={8} wrap align="center" style={{ marginBottom: 12 }}>
        <Input
          allowClear
          placeholder="单据号"
          style={{ width: 200 }}
          value={filters.inoutNo}
          onChange={(e) =>
            setFilters((f) => ({ ...f, inoutNo: e.target.value }))
          }
          onPressEnter={onSearch}
        />
        <Select
          allowClear
          placeholder="方向"
          style={{ width: 120 }}
          options={DIRECTIONS}
          value={filters.ioDirection}
          onChange={(v) => setFilters((f) => ({ ...f, ioDirection: v }))}
        />
        <Input
          allowClear
          placeholder="类型编码"
          style={{ width: 150 }}
          value={filters.ioType}
          onChange={(e) =>
            setFilters((f) => ({ ...f, ioType: e.target.value }))
          }
        />
        <Select
          allowClear
          placeholder="单据状态"
          style={{ width: 130 }}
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
          placeholder="打印状态"
          style={{ width: 130 }}
          options={[
            { value: 1, label: '未打印' },
            { value: 2, label: '已打印' },
          ]}
          value={filters.printStatus}
          onChange={(v) => setFilters((f) => ({ ...f, printStatus: v }))}
        />
        <Button type="primary" onClick={onSearch}>
          查询
        </Button>
        <Button onClick={onReset}>重置</Button>
        <Button icon={<ReloadOutlined />} onClick={() => void load()} />
        <Space style={{ marginLeft: 'auto' }}>
          <Button
            type="primary"
            icon={<FileAddOutlined />}
            onClick={() => setCreateOpen(true)}
          >
            新建单据
          </Button>
        </Space>
      </Flex>

      {/* ===== 主表（满屏定高 + 行展开明细） ===== */}
      <FillTable
        rowKey="id"
        loading={loading}
        dataSource={list}
        columns={columns}
        scroll={{ x: 1400 }}
        pagination={false}
        expandable={{
          expandedRowKeys,
          onExpandedRowsChange: (keys: readonly React.Key[]) => {
            const next = keys as readonly React.Key[];
            setExpandedRowKeys(next);
            const added = next.find((key) => !expandedRowKeys.includes(key));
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

      {/* ===== 分页 ===== */}
      <TabPagination
        current={page}
        pageSize={size}
        total={total}
        showSizeChanger
        onChange={(p: number, s: number) => {
          setPage(p);
          setSize(s);
        }}
      />

      {/* ===== 新建 / 编辑抽屉（复用同一组件） ===== */}
      <CreateDocDrawer
        open={createOpen}
        onClose={closeCreate}
        onCreated={handleSaved}
        onUpdated={handleSaved}
        deptOptions={deptOptions}
        searchDrugs={searchDrugs}
        initial={editing}
      />

      {/* ===== 详情抽屉 ===== */}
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
                description="逻辑删除；已生成追溯码时后端会拒绝"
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
            {/* 头信息 */}
            <Descriptions size="small" column={3} bordered>
              <Descriptions.Item label="单据号">
                {detail.inoutNo}
              </Descriptions.Item>
              <Descriptions.Item label="方向">
                {renderDirection(detail.ioDirection)}
              </Descriptions.Item>
              <Descriptions.Item label="类型">
                {detail.ioType ?? '-'}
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

            {/* 流向卡 */}
            <Divider
              titlePlacement="start"
              orientationMargin={0}
              style={{ marginTop: 16 }}
            >
              流向
            </Divider>
            {renderFlowCard(detail)}

            {/* 明细 */}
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

            {/* ===== 追溯码区（第二批）===== */}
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

            {/* ===== HIS 扩展单 ===== */}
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
                  {/* ⚠️ operationType 是中文枚举「入库/出库」，直接渲染，不要当数字（坑#12） */}
                  <Descriptions.Item label="扩展单">
                    {detail.hisExt[0].orderNumber ?? '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="操作类型">
                    {detail.hisExt[0].operationType ?? '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="验收状态">
                    {detail.hisExt[0].checkStatus ?? '-'}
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

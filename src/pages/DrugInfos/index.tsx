/**
 * 药品字典(列表页)—— 用户管理范式
 * ★本轮调整(2026-11-27):
 * ①分页终版迁移(参照字典管理页已验证模式,三页统一):pagination={false} 拔掉 ProTable
 *   内部分页状态机;页码唯一来源 = 自管 ref(request 不读 params);通栏分页条钉白卡底边
 *   (总数居左+条数选择 10/20/50+跳页);末页删空自动回退;TABLE_CHROME=52/reservedHeight=52
 * ②药品编码复制按钮(补齐此前拍板需求):自定义 render 会使 ProTable copyable:true 失效
 *   (管线只作用于默认渲染),改用 Typography.Text 自带 copyable(点击写剪贴板+已复制反馈)
 * ③列宽百分比化(补齐此前拍板需求):合计 97% 预留勾选列份额;scroll.x=990 为窄屏下限
 * 红线不变:作废=软删;停用=选药下拉不再出现——确认文案沿用原文;机构数据域/⑬清选中/
 * ⑱单击勾选双击编辑/⑲表体定高测量契约(less min-height=--ubody-h);批量启停部分成功模式
 */
import {
  CheckCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  ReloadOutlined,
  StopOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import {
  App,
  Button,
  Empty,
  Input,
  Modal,
  Pagination,
  Select,
  Tag,
  Typography,
} from 'antd';
import type { CSSProperties, Key, MouseEvent as ReactMouseEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import FillTable from '@/components/FillTable';
import PageFill from '@/components/PageFill';
import { useDict } from '@/hooks/useDict';
import type { DrugInfosItem } from '@/services/drugInfos';
import {
  batchSetDrugUseStatus,
  pageDrugInfos,
  voidDrug,
} from '@/services/drugInfos';
import { useOrgId } from '@/utils/orgContext';
import { DRUG_DICT } from './dictCodes';
import SaveForm from './SaveForm';
import './index.less';

/** 表头扣减常数(分页外移后仅剩表头≈47+缓冲;微调口诀:表底被裁→调大;表底与分页条见缝→调小) */
const TABLE_CHROME = 52;

export default function DrugInfosPage() {
  const { message } = App.useApp();

  // ===== 机构数据域(响应式):药品为机构级数据 =====
  const orgId = useOrgId();
  const miId = orgId != null && Number(orgId) > 0 ? Number(orgId) : null;
  const miIdRef = useRef<number | null>(miId);
  miIdRef.current = miId;
  const actionRef = useRef<ActionType | undefined>(undefined);

  // ===== ★自管分页(参照字典管理页已验证模式;ProTable 内部分页已停用)=====
  const pageRef = useRef(1);
  const pageSizeRef = useRef(20);
  const [dataPage, setDataPage] = useState(1);
  const [dataPageSize, setDataPageSize] = useState(20);
  const [dataTotal, setDataTotal] = useState(0);
  /** 分页唯一驱动入口:改 ref → 同步 state → reload */
  const gotoPage = (p: number, ps?: number) => {
    const sizeChanged = ps != null && ps !== pageSizeRef.current;
    pageRef.current = Math.max(1, sizeChanged ? 1 : p);
    if (ps != null) pageSizeRef.current = ps;
    setDataPage(pageRef.current);
    setDataPageSize(pageSizeRef.current);
    actionRef.current?.reload();
  };

  // ===== ★字典翻译(剂型/单位存字典 code;batchTranslate 一次拉全量本地匹配,坑#9)=====
  const { batchTranslate } = useDict();
  const [dosageLabels, setDosageLabels] = useState<Record<string, string>>({});
  const [unitLabels, setUnitLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    // 失败静默:列显示原始 code,不阻断页面
    batchTranslate(DRUG_DICT.dosageForm)
      .then(setDosageLabels)
      .catch(() => {});
    batchTranslate(DRUG_DICT.unit)
      .then(setUnitLabels)
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ===== ⑲表体定高测量契约(与用户管理同构;高度喂给 --ubody-h)=====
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

  // ===== 筛选态(state 控 UI,filterRef 供 request 读取)=====
  const [stdCode, setStdCode] = useState('');
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string | undefined>(undefined);
  const filterRef = useRef<{
    phamStdCode?: string;
    keyword?: string;
    drugUseStatus?: string;
  }>({});
  const doSearch = () => {
    filterRef.current = {
      phamStdCode: stdCode.trim() || undefined,
      keyword: keyword.trim() || undefined,
      // ⚠️ drugUseStatus 服务端过滤需列表接口支持【待确认】;不支持时删本行+状态 Select
      drugUseStatus: status,
    };
    pageRef.current = 1; // 筛选后页码重置
    setDataPage(1);
    actionRef.current?.reload();
  };
  const doReset = () => {
    setStdCode('');
    setKeyword('');
    setStatus(undefined);
    filterRef.current = {};
    pageRef.current = 1;
    setDataPage(1);
    actionRef.current?.reload();
  };

  // ===== 行选择(⑬任何 request 清空;⑱单击行切换/双击编辑)=====
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [selectedRows, setSelectedRows] = useState<DrugInfosItem[]>([]);
  const clearSelection = () => {
    setSelectedKeys([]);
    setSelectedRows([]);
  };
  const rowSelection = {
    selectedRowKeys: selectedKeys,
    columnWidth: 32,
    onChange: (keys: readonly Key[], rows: readonly DrugInfosItem[]) => {
      setSelectedKeys(keys.map(String));
      setSelectedRows([...rows]);
    },
  };
  const toggleRow = (r: DrugInfosItem) => {
    const key = String(r.id);
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
    setSelectedRows((prev) =>
      prev.some((x) => String(x.id) === key)
        ? prev.filter((x) => String(x.id) !== key)
        : [...prev, r],
    );
  };
  const onRow = (r: DrugInfosItem) => ({
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      const el = e.target as HTMLElement;
      if (el.closest('.ant-table-selection-column')) return;
      toggleRow(r);
    },
    onDoubleClick: () => {
      openEdit(r);
    },
  });

  // ===== 机构切换响应(保险通道)=====
  const prevMiRef = useRef<number | null>(miId);
  useEffect(() => {
    if (prevMiRef.current === miId) return;
    prevMiRef.current = miId;
    if (miId == null) return;
    setStdCode('');
    setKeyword('');
    setStatus(undefined);
    filterRef.current = {};
    clearSelection();
    pageRef.current = 1;
    pageSizeRef.current = 20;
    setDataPage(1);
    setDataPageSize(20);
    setDataTotal(0);
    actionRef.current?.reload();
  }, [miId]);

  // ===== 编辑弹窗(编辑-only)=====
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const openEdit = (r: DrugInfosItem) => {
    if (miId == null) return;
    setEditingId(r.id);
    setFormOpen(true);
  };

  const handleVoid = (row: DrugInfosItem) => {
    Modal.confirm({
      title: `作废药品「${row.phamName ?? row.phamStdCode}」?`,
      content: '作废后列表不再显示（软删，详情仍可见），确认作废？',
      okText: '作废',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await voidDrug(row.id);
          message.success('已作废');
          clearSelection();
          actionRef.current?.reload(); // 保持页码(末页删空由 request 回退兜底)
        } catch (e) {
          message.error((e as Error).message || '作废失败');
          throw e;
        }
      },
    });
  };

  // ===== 批量启停(部分成功模式;门控对齐用户管理 canLock/canUnlock 全同状态口径)=====
  const n = selectedRows.length;
  const canStop =
    n > 0 &&
    miId != null &&
    selectedRows.every((r) => String(r.drugUseStatus) === '1');
  const canStart =
    n > 0 &&
    miId != null &&
    selectedRows.every((r) => String(r.drugUseStatus) !== '1');
  const single = n === 1 ? selectedRows[0] : null;

  const batchToggleStatus = (stop: boolean) => {
    const rows = stop
      ? selectedRows.filter((r) => String(r.drugUseStatus) === '1')
      : selectedRows;
    if (rows.length === 0) return;
    const ids = rows.map((r) => Number(r.id));
    Modal.confirm({
      title: stop ? `停用 ${ids.length} 个药品?` : `启用 ${ids.length} 个药品?`,
      content: stop
        ? '停用后选药下拉中将不再出现这些药品，确认停用？'
        : '启用后恢复在选药下拉中出现，确认启用？',
      okText: stop ? '停用' : '启用',
      okButtonProps: stop ? { danger: true } : undefined,
      onOk: async () => {
        try {
          const res = await batchSetDrugUseStatus({
            drugIds: ids,
            drugUseStatus: stop ? 0 : 1,
          });
          // 部分成功:失败条目逐条给原因(首条),完整明细后端可扩展结果弹窗
          if (res && res.failCount > 0) {
            const first = res.failList?.[0]?.reason;
            message.warning(
              `成功 ${res.successCount} 条,失败 ${res.failCount} 条${first ? `:${first}` : ''}`,
            );
          } else {
            message.success(
              res?.message || (stop ? '已批量停用' : '已批量启用'),
            );
          }
          clearSelection();
          actionRef.current?.reload(); // 保持页码
        } catch (e) {
          message.error((e as Error).message || '批量操作失败');
          throw e;
        }
      },
    });
  };

  // ===== 列定义(★③百分比列宽合计 97%,预留勾选列份额;scroll.x=990 为窄屏下限)=====
  const columns: ProColumns<DrugInfosItem>[] = [
    {
      title: '药品编码',
      dataIndex: 'phamStdCode',
      width: '16%',
      align: 'left',
      ellipsis: true,
      // ★②复制按钮:自定义 render 会使 ProTable copyable:true 失效(管线只作用于默认渲染),
      // 改用 Typography.Text 自带 copyable——点击图标写剪贴板,自带"已复制"反馈
      render: (_, r) =>
        r.phamStdCode ? (
          <Typography.Text
            copyable={{ text: r.phamStdCode, tooltips: ['复制编码', '已复制'] }}
            ellipsis
          >
            {r.phamStdCode}
          </Typography.Text>
        ) : (
          '-'
        ),
    },
    {
      title: '药品名称',
      dataIndex: 'phamName',
      width: '24%',
      align: 'left',
      ellipsis: true,
      render: (_, r) => r.phamName || '-',
    },
    {
      title: '规格',
      dataIndex: 'phamSpec',
      width: '15%',
      align: 'left',
      ellipsis: true,
      render: (_, r) => r.phamSpec || '-',
    },
    {
      title: '剂型',
      dataIndex: 'dosageForm',
      width: '12%',
      align: 'center',
      ellipsis: true,
      // ★字典翻译(PT0.2.11);历史自由文本/未命中 → 原样回显
      render: (_, r) =>
        r.dosageForm
          ? (dosageLabels[String(r.dosageForm)] ?? r.dosageForm)
          : '-',
    },
    {
      title: '单位',
      dataIndex: 'phamUnit',
      width: '10%',
      align: 'center',
      ellipsis: true,
      // ★字典翻译(PT0.2.23):存量 value G10/G21 → 名称
      render: (_, r) =>
        r.phamUnit ? (unitLabels[String(r.phamUnit)] ?? r.phamUnit) : '-',
    },
    {
      title: '价格',
      dataIndex: 'retailPrice',
      width: '10%',
      align: 'center',
      render: (_, r) =>
        r.retailPrice != null && r.retailPrice !== '' ? r.retailPrice : '-',
    },
    {
      title: '状态',
      dataIndex: 'drugUseStatus',
      width: '10%',
      align: 'center',
      render: (_, r) => (
        <Tag color={String(r.drugUseStatus) === '1' ? 'green' : 'default'}>
          {String(r.drugUseStatus) === '1' ? '在用' : '停用'}
        </Tag>
      ),
    },
  ];

  return (
    <PageFill>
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
        {/* 筛选区 */}
        <div
          style={{ display: 'flex', gap: 8, marginBottom: 8, flexShrink: 0 }}
        >
          <Input
            allowClear
            style={{ width: 200 }}
            placeholder="药品编码"
            value={stdCode}
            onChange={(e) => setStdCode(e.target.value)}
            onPressEnter={doSearch}
          />
          <Input
            allowClear
            style={{ width: 200 }}
            placeholder="药品名称"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onPressEnter={doSearch}
          />
          <Select
            allowClear
            style={{ width: 110 }}
            placeholder="状态"
            value={status}
            onChange={(v) => setStatus(v)}
            options={[
              { value: '1', label: '在用' },
              { value: '0', label: '停用' },
            ]}
          />
          <Button type="primary" onClick={doSearch}>
            查询
          </Button>
          <Button onClick={doReset}>重置</Button>
        </div>

        {/* 工具条(停用/启用为批量;选中 1 项走同接口) */}
        <div className="drug-toolbar">
          <span className="drug-toolbar__title">药品列表</span>
          <span className="drug-toolbar__divider" />
          <Button
            type="text"
            icon={<EditOutlined />}
            title="编辑（选中 1 项，或双击行）"
            disabled={single == null || miId == null}
            onClick={() => {
              if (single) openEdit(single);
            }}
          />
          <Button
            type="text"
            icon={<StopOutlined />}
            title="批量停用（选中均为“在用”时可用）"
            disabled={!canStop}
            onClick={() => batchToggleStatus(true)}
          />
          <Button
            type="text"
            icon={<CheckCircleOutlined />}
            title="批量启用（选中均为“停用”时可用）"
            disabled={!canStart}
            onClick={() => batchToggleStatus(false)}
          />
          <span className="drug-toolbar__divider" />
          <Button
            type="text"
            danger
            icon={<DeleteOutlined />}
            title="作废（选中 1 项，软删）"
            disabled={single == null || miId == null}
            onClick={() => {
              if (single) handleVoid(single);
            }}
          />
          <Button
            type="text"
            icon={<ReloadOutlined />}
            title="刷新"
            onClick={() => actionRef.current?.reload()}
          />
          {selectedKeys.length > 0 && (
            <span className="drug-toolbar__selchip">
              已选 {selectedKeys.length} 项<a onClick={clearSelection}>清空</a>
            </span>
          )}
        </div>

        {/* ⑲表格填充区:--ubody-h 由本处写入,index.less 锁 body 高度(满屏核心) */}
        <div
          ref={tableFillRef}
          className="drug-table-fill"
          style={tableFillStyle}
        >
          <FillTable
            pro
            rowKey={(r: DrugInfosItem) => String(r.id)}
            actionRef={actionRef}
            columns={columns}
            rowSelection={rowSelection}
            onRow={onRow}
            tableAlertRender={false}
            tableAlertOptionRender={false}
            search={false}
            options={false}
            cardBordered={false}
            tableLayout="fixed"
            reservedHeight={52} // ★分页外移后内部仅需预留表头;与 TABLE_CHROME 对齐
            scroll={{ x: 990 }} // 百分比列宽的窄屏下限;y 由 FillTable 覆写(源码确认)
            pagination={false} // ★内置分页停用,分页由底部通栏条承担(自管 ref 驱动)
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无药品"
                />
              ),
            }}
            request={async () => {
              clearSelection(); // ⑬任何重查清空选中
              const cur = miIdRef.current;
              if (cur == null) {
                setDataTotal(0);
                return { data: [], total: 0, success: false };
              }
              try {
                // 页码唯一来源 = 自管 ref(不读 params——ProTable 内部分页已停用)
                const res = await pageDrugInfos({
                  page: pageRef.current,
                  size: pageSizeRef.current,
                  miId: cur,
                  ...filterRef.current,
                });
                const total = res.total ?? 0;
                setDataTotal(total);
                // 末页删空回退:一次性重查(无循环)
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
                message.error((e as Error).message || '加载失败');
                setDataTotal(0);
                return { data: [], total: 0, success: false };
              }
            }}
          />
        </div>

        {/* 通栏分页条:总数居左 + 条数选择 + 跳页;钉在白卡底边(字典页同款) */}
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

      <SaveForm
        open={formOpen}
        editingId={editingId}
        miId={miId}
        onClose={() => setFormOpen(false)}
        onSuccess={() => {
          setFormOpen(false);
          actionRef.current?.reload(); // 保持页码
        }}
      />
    </PageFill>
  );
}

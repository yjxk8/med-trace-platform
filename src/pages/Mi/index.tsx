/**
 * 医疗机构（列表页，扁平树序缩进）—— 契约：医疗机构 v1 §三/§6.4/§6.5
 * ★本轮（2026-11-27）：统一到「用户管理范式」终态（六页统一收官）：
 * ① 分页终态迁移（参照字典管理页）：pagination={false} 拔掉 ProTable 内部分页状态机；
 *   页码唯一来源 = 自管 ref（request 不读 params）；通栏分页条钉白卡底边
 *   （总数居左 + 条数选择 10/20/50 + 跳页）；末页删空自动回退；默认 20 行/页（原 10）
 * ② 满屏契约：--ubody-h 测高（TABLE_CHROME=52）+ reservedHeight=52 + index.less
 *   结构锚点/min-height 钉底（原页无 less，本轮新建；原 reservedHeight=160 弃用）
 * ③ 范式对齐：两段式布局；工具条 = 「机构列表」+ ＋新增 + 操作图标组（编辑/关闭/启用/删除）
 *   + 刷新 + 已选 chip；操作列整列删除——删除的 hasChildren 前置禁用语义保留在工具条门控
 * ④ 行交互：行首 checkbox 多选、单击行勾选（排除勾选列冒泡）、双击行编辑；⑬任何 request 清选中
 * ⑤ Modal.confirm（静态）→ App.useApp().modal.confirm（消 antd5 弃用告警）
 * ⑥ 枚举 Select 对齐范式：仅更新 state，随「查询」按钮生效（原即时 reload 弃用）
 * 保留：树形缩进（buildMiIndex 尽力而为深度）/跨页累积 loadedRef（深度/下级判断数据源）/
 * 删除 §6.4 永久语义文案（code/social_code 永久占用）/关闭 §一.6 停用可恢复语义/500 原文 toast
 */
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { App, Button, Empty, Input, Pagination, Select } from 'antd';
import type { CSSProperties, Key, MouseEvent as ReactMouseEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import FillTable from '@/components/FillTable';
import PageFill from '@/components/PageFill';
import { invalidateMiMap } from '@/hooks/useMi';
import {
  buildMiIndex,
  deleteMi,
  getMiPage,
  MI_STATUS,
  type MiVO,
  setMiStatus,
} from '@/services/org/mi';
import { fmtDateTime } from '@/utils/format'; // R5：日期唯一来源
import MiFormModal from './MiFormModal';
import {
  MI_STATUS_OPTIONS,
  MI_TENANT_TYPE_OPTIONS,
  renderRegion,
  renderStatus,
  renderTenantType,
} from './shared';
import './index.less';

/** 表头扣减常数（分页外移后仅剩表头≈47+缓冲；微调口诀：表底被裁→调大；表底与分页条见缝→调小） */
const TABLE_CHROME = 52;

export default function MiManage() {
  const { message, modal } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);

  // ===== ★自管分页（参照字典管理页已验证模式；ProTable 内部分页已停用）=====
  // ref = request 闭包唯一页码来源；state = 通栏分页条显示值；切条数回第 1 页
  const pageRef = useRef(1);
  const pageSizeRef = useRef(20);
  const [dataPage, setDataPage] = useState(1);
  const [dataPageSize, setDataPageSize] = useState(20);
  const [dataTotal, setDataTotal] = useState(0);
  /** 分页唯一驱动入口：改 ref → 同步 state → reload */
  const gotoPage = (p: number, ps?: number) => {
    const sizeChanged = ps != null && ps !== pageSizeRef.current;
    pageRef.current = Math.max(1, sizeChanged ? 1 : p);
    if (ps != null) pageSizeRef.current = ps;
    setDataPage(pageRef.current);
    setDataPageSize(pageSizeRef.current);
    actionRef.current?.reload();
  };

  // ===== 筛选态（state 控 UI，filterRef 供 request 读取）=====
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [tenantType, setTenantType] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<string | undefined>(undefined);
  const filterRef = useRef<{
    name?: string;
    code?: string;
    tenantType?: string;
    status?: string;
  }>({});

  // ===== 弹窗状态 =====
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MiVO | null>(null);

  /** 跨页累积已加载记录（深度/下级判断的尽力而为数据源；id→parentId 稳定，合并去重即可） */
  const loadedRef = useRef<MiVO[]>([]);
  const miIndexRef = useRef(buildMiIndex(loadedRef.current));
  const mergeLoaded = (records: MiVO[]) => {
    const seen = new Set(loadedRef.current.map((r) => r.id));
    loadedRef.current = [
      ...loadedRef.current,
      ...records.filter((r) => !seen.has(r.id)),
    ];
    miIndexRef.current = buildMiIndex(loadedRef.current);
  };

  // ===== ★⑲ 表体定高测量契约（用户管理同构）=====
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

  const doSearch = () => {
    filterRef.current = {
      name: name.trim() || undefined,
      code: code.trim() || undefined,
      tenantType,
      status,
    };
    pageRef.current = 1; // 筛选后页码重置（原 reloadAndRest 职责由 ref 归位承担）
    setDataPage(1);
    actionRef.current?.reload();
  };
  const doReset = () => {
    setName('');
    setCode('');
    setTenantType(undefined);
    setStatus(undefined);
    filterRef.current = {};
    pageRef.current = 1;
    setDataPage(1);
    actionRef.current?.reload();
  };

  // ===== 行选择（⑩ 多选；⑬ 任何 request 清空；⑱ 单击行切换/双击编辑）=====
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [selectedRows, setSelectedRows] = useState<MiVO[]>([]);
  const clearSelection = () => {
    setSelectedKeys([]);
    setSelectedRows([]);
  };
  const rowSelection = {
    selectedRowKeys: selectedKeys,
    columnWidth: 32,
    onChange: (keys: readonly Key[], rows: readonly MiVO[]) => {
      setSelectedKeys(keys.map(String));
      setSelectedRows([...rows]);
    },
  };
  const toggleRow = (r: MiVO) => {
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
  const onRow = (r: MiVO) => ({
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      const el = e.target as HTMLElement;
      if (el.closest('.ant-table-selection-column')) return;
      toggleRow(r);
    },
    onDoubleClick: () => {
      setEditing(r);
      setFormOpen(true);
    },
  });

  // ===== 工具条门控（操作列动作收进工具条）=====
  const n = selectedRows.length;
  const single = n === 1 ? selectedRows[0] : null;
  const isNormal = (r: MiVO) => String(r.status) === MI_STATUS.NORMAL;
  // 删除前置禁用（§6.4）：已加载范围判断；跨页下级由后端 500 文案兜底
  const singleHasChildren =
    single != null && miIndexRef.current.hasChildren(single.id);

  /** §6.4：永久作废语义（与 mi-config 复活语义相反）——文案写明 code/social_code 永久占用 */
  const removeMi = (r: MiVO) => {
    modal.confirm({
      title: `删除机构「${r.name}」？`,
      content: `删除后机构代码 ${r.code}${
        r.socialCode ? `、统一社会信用代码 ${r.socialCode}` : ''
      } 将永久无法再次使用（重新创建同名机构也无法复用）。`,
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const res = await deleteMi(r.id);
          message.success(res?.message || '删除成功');
          actionRef.current?.reload(); // 保持页码（末页删空由 request 回退兜底）
        } catch (e) {
          message.error((e as Error).message); // 如「存在下级机构，请先删除下级机构」（跨页下级兜底）
          throw e; // 保持弹窗打开
        }
      },
    });
  };

  /** §一.6：关闭=业务停用可恢复（≠删除） */
  const toggleStatus = (r: MiVO) => {
    const close = isNormal(r); // 当前正常 → 关闭
    modal.confirm({
      title: close ? `关闭机构「${r.name}」？` : `启用机构「${r.name}」？`,
      content: close
        ? '关闭后该机构业务停用（列表仍可见），可随时重新启用。'
        : '启用后该机构恢复业务。',
      okText: close ? '关闭' : '启用',
      okButtonProps: close ? { danger: true } : undefined,
      onOk: async () => {
        try {
          const res = await setMiStatus(r.id, close ? 2 : 1);
          message.success(res?.message || (close ? '已关闭' : '已启用'));
          clearSelection();
          actionRef.current?.reload(); // 保持页码
        } catch (e) {
          message.error((e as Error).message);
          throw e;
        }
      },
    });
  };

  // ===== 列定义（操作列已删除——动作收进工具条；缩进呈现树形 §6.5）=====
  const columns: ProColumns<MiVO>[] = [
    {
      title: '机构名称',
      dataIndex: 'name',
      width: 260,
      render: (_, r) => {
        const depth = miIndexRef.current.depthOf(r.id); // §6.5 缩进呈现树形
        const isTop = Number(r.parentId) === 0;
        return (
          <span
            style={{
              paddingLeft: depth * 16,
              display: 'inline-block',
              fontWeight: isTop ? 600 : 400,
            }}
          >
            {r.name || '-'}
          </span>
        );
      },
    },
    {
      title: '机构代码',
      dataIndex: 'code',
      width: 110,
      render: (_, r) => r.code || '-',
    },
    {
      title: '类型',
      dataIndex: 'tenantType',
      width: 110,
      align: 'center',
      render: (_, r) => renderTenantType(r.tenantType),
    },
    {
      title: '等级',
      dataIndex: 'orgGrade',
      width: 80,
      align: 'center',
      render: (_, r) => r.orgGrade || '-',
    },
    {
      title: '所在地',
      dataIndex: 'city',
      width: 180,
      ellipsis: true,
      render: (_, r) => renderRegion(r),
    },
    {
      title: '联系电话',
      dataIndex: 'phone',
      width: 130,
      render: (_, r) => r.phone || r.telephone || '-',
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 80,
      align: 'center',
      render: (_, r) => renderStatus(r.status),
    },
    {
      title: '更新时间',
      dataIndex: 'updateTime',
      width: 165,
      align: 'center',
      render: (_, r) => fmtDateTime(r.updateTime),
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
        {/* 筛选区：「新增机构」已移至工具条；枚举 Select 随查询按钮生效 */}
        <div
          style={{ display: 'flex', gap: 8, marginBottom: 8, flexShrink: 0 }}
        >
          <Input
            allowClear
            style={{ width: 200 }}
            placeholder="机构名称"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onPressEnter={doSearch}
          />
          <Input
            allowClear
            style={{ width: 150 }}
            placeholder="机构代码"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onPressEnter={doSearch}
          />
          <Select
            allowClear
            style={{ width: 130 }}
            placeholder="租户类型"
            options={MI_TENANT_TYPE_OPTIONS}
            value={tenantType}
            onChange={(v) => setTenantType(v)}
          />
          <Select
            allowClear
            style={{ width: 100 }}
            placeholder="状态"
            options={MI_STATUS_OPTIONS}
            value={status}
            onChange={(v) => setStatus(v)}
          />
          <Button type="primary" onClick={doSearch}>
            查询
          </Button>
          <Button onClick={doReset}>重置</Button>
        </div>

        {/* 工具条（对齐用户管理 .user-toolbar 外观；操作列动作收进此处） */}
        <div className="mi-toolbar">
          <span className="mi-toolbar__title">机构列表</span>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            title="新增机构"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          />
          <span className="mi-toolbar__divider" />
          <Button
            type="text"
            icon={<EditOutlined />}
            title="编辑（选中 1 项，或双击行）"
            disabled={single == null}
            onClick={() => {
              if (single) {
                setEditing(single);
                setFormOpen(true);
              }
            }}
          />
          <Button
            type="text"
            icon={<CloseCircleOutlined />}
            title="关闭机构（选中 1 项且为“正常”时可用；停用可恢复）"
            disabled={single == null || !isNormal(single)}
            onClick={() => {
              if (single) toggleStatus(single);
            }}
          />
          <Button
            type="text"
            icon={<CheckCircleOutlined />}
            title="启用机构（选中 1 项且为“关闭”时可用）"
            disabled={single == null || isNormal(single)}
            onClick={() => {
              if (single) toggleStatus(single);
            }}
          />
          <span className="mi-toolbar__divider" />
          <Button
            type="text"
            danger
            icon={<DeleteOutlined />}
            title={
              singleHasChildren
                ? '存在下级机构，请先删除下级机构'
                : '删除（选中 1 项；机构代码将永久作废）'
            }
            disabled={single == null || singleHasChildren}
            onClick={() => {
              if (single) removeMi(single);
            }}
          />
          <Button
            type="text"
            icon={<ReloadOutlined />}
            title="刷新"
            onClick={() => actionRef.current?.reload()}
          />
          {selectedKeys.length > 0 && (
            <span className="mi-toolbar__selchip">
              已选 {selectedKeys.length} 项<a onClick={clearSelection}>清空</a>
            </span>
          )}
        </div>

        {/* ⑲表格填充区：--ubody-h 由本处写入，index.less 锁 min-height（满屏核心） */}
        <div
          ref={tableFillRef}
          className="mi-table-fill"
          style={tableFillStyle}
        >
          <FillTable
            pro
            rowKey={(r: MiVO) => String(r.id)}
            actionRef={actionRef}
            columns={columns}
            rowSelection={rowSelection}
            onRow={onRow}
            tableAlertRender={false}
            tableAlertOptionRender={false}
            search={false}
            options={false} // 自带工具条停用，刷新在自定义工具条
            cardBordered={false}
            tableLayout="fixed"
            reservedHeight={52} // ★分页外移后内部仅需预留表头；与 TABLE_CHROME 对齐
            scroll={{ x: 1200 }} // y 由 FillTable 按 boxH-reservedHeight 覆写（源码确认）
            pagination={false} // ★内置分页停用，分页由底部通栏条承担（自管 ref 驱动）
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无机构"
                >
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => {
                      setEditing(null);
                      setFormOpen(true);
                    }}
                  >
                    新增机构
                  </Button>
                </Empty>
              ),
            }}
            request={async () => {
              // ⑬任何重查（换页/筛选/刷新）清空选中
              clearSelection();
              try {
                // 页码唯一来源 = 自管 ref（不读 params——ProTable 内部分页已停用）
                const res = await getMiPage({
                  page: pageRef.current,
                  size: pageSizeRef.current,
                  ...filterRef.current,
                });
                mergeLoaded(res.records); // 累积进索引（深度/下级判断，尽力而为）
                const total = res.total ?? 0;
                setDataTotal(total);
                // 末页删空回退：一次性重查（无循环）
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
                message.error((e as Error).message); // 500 原文 toast；401 由拦截器跳登录
                setDataTotal(0);
                return { data: [], total: 0, success: false };
              }
            }}
          />
        </div>

        {/* 通栏分页条：总数居左 + 条数选择 + 跳页；钉在白卡底边（字典页同款） */}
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

      <MiFormModal
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false);
          invalidateMiMap();
          actionRef.current?.reload(); // 保持页码
        }}
      />
    </PageFill>
  );
}

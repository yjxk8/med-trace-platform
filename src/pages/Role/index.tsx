/**
 * 角色管理（分页表 + 多条件筛选 + 已选条件 Tag + 状态启停）—— 契约：角色管理 v1.0
 * ★本轮：分页终版迁移（参照字典管理页已验证模式，三页统一）：
 * ① pagination={false} 拔掉 ProTable 内部分页状态机——页码唯一来源 = 自管 ref
 *   （request 不读 params）；通栏分页条钉白卡底边（总数居左+条数选择+跳页）
 * ② 末页删空自动回退；TABLE_CHROME=52/reservedHeight=52（分页外移后仅剩表头）
 * ③ 刷新点口径：查询/重置/条件 Tag 移除 → ref 归位第 1 页 + reload()；
 *   操作成功/弹窗保存 → reload() 保持页码
 * 保留：满屏契约（FillTable 根 absolute 钉满 + 表体 min-height=--ubody-h）/
 * 两段式布局+工具条图标组/行交互（⑩⑬⑱）/多条件筛选+已选条件 Tag（单个可移除）/
 * 批量启停（Promise.allSettled 部分成功；后端批量接口就绪后换一次调用）/
 * 停用二次确认·启用直执/删除 4001 透传（OPT-02）/App.useApp().modal（无静态告警）
 */
import {
  ApartmentOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  InfoCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  StopOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import {
  App,
  Button,
  Empty,
  Input,
  Pagination,
  Select,
  Tag,
  Tooltip,
} from 'antd';
import type { CSSProperties, Key, MouseEvent as ReactMouseEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import FillTable from '@/components/FillTable';
import PageFill from '@/components/PageFill';
import {
  changeRoleStatus,
  deleteRole,
  getRolePage,
  ROLE_STATUS,
  type RoleQuery,
  type RoleStatus,
  type RoleVO,
} from '@/services/org/role';
import AssignMenuModal from './AssignMenuModal';
import RoleFormModal from './RoleFormModal';
import {
  DATA_SCOPE_OPTIONS,
  ROLE_SCOPE_OPTIONS,
  ROLE_STATUS_OPTIONS,
  ROLE_TYPE_OPTIONS,
  renderDataScope,
  renderRoleScope,
  renderRoleStatus,
  renderRoleType,
} from './shared';
import './index.less';

/** 表头扣减常数(分页外移后仅剩表头≈47+缓冲;微调口诀:表底被裁→调大;表底与分页条见缝→调小) */
const TABLE_CHROME = 52;

/** 已选条件支持的筛选键 */
type FilterKey =
  | 'name'
  | 'code'
  | 'roleType'
  | 'dataScope'
  | 'roleScope'
  | 'status';

interface ActiveFilter {
  key: FilterKey;
  label: string;
}

/** Select 选项反查 label（S() 归一化，对齐 shared 红线） */
function findLabel(
  opts: { value: number; label: string }[],
  v: number | undefined,
): string {
  if (v == null) return '';
  return opts.find((o) => String(o.value) === String(v))?.label ?? String(v);
}

export default function RoleManage() {
  const { message, modal } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);

  // ===== ★自管分页（参照字典管理页已验证模式；ProTable 内部分页已停用）=====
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
  const [roleType, setRoleType] = useState<number | undefined>(undefined);
  const [dataScope, setDataScope] = useState<number | undefined>(undefined);
  const [roleScope, setRoleScope] = useState<number | undefined>(undefined);
  const [roleStatus, setRoleStatus] = useState<number | undefined>(undefined);
  const filterRef = useRef<RoleQuery>({});

  // ===== 弹窗状态 =====
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RoleVO | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignRole, setAssignRole] = useState<RoleVO | null>(null);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (r: RoleVO) => {
    setEditing(r);
    setFormOpen(true);
  };

  // ===== 行选择（⑩ 多选；⑬ 任何 request 清空；⑱ 单击行切换/双击编辑）=====
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [selectedRows, setSelectedRows] = useState<RoleVO[]>([]);
  const clearSelection = () => {
    setSelectedKeys([]);
    setSelectedRows([]);
  };
  const rowSelection = {
    selectedRowKeys: selectedKeys,
    columnWidth: 32,
    onChange: (keys: readonly Key[], rows: readonly RoleVO[]) => {
      setSelectedKeys(keys.map(String));
      setSelectedRows([...rows]);
    },
  };
  const toggleRow = (r: RoleVO) => {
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
  const onRow = (r: RoleVO) => ({
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      const el = e.target as HTMLElement;
      if (el.closest('.ant-table-selection-column')) return;
      toggleRow(r);
    },
    onDoubleClick: () => {
      openEdit(r);
    },
  });

  // ===== ★⑲ 表体定高测量契约（与用户管理逐字同构）=====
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

  /** 已选条件 Tag 数据源（随筛选态派生，单个可移除） */
  const activeFilters = useMemo<ActiveFilter[]>(() => {
    const arr: ActiveFilter[] = [];
    const n = name.trim();
    const c = code.trim();
    if (n) arr.push({ key: 'name', label: `名称：${n}` });
    if (c) arr.push({ key: 'code', label: `编码：${c}` });
    if (roleType != null)
      arr.push({
        key: 'roleType',
        label: `角色类型：${findLabel(ROLE_TYPE_OPTIONS, roleType)}`,
      });
    if (dataScope != null)
      arr.push({
        key: 'dataScope',
        label: `数据范围：${findLabel(DATA_SCOPE_OPTIONS, dataScope)}`,
      });
    if (roleScope != null)
      arr.push({
        key: 'roleScope',
        label: `角色范围：${findLabel(ROLE_SCOPE_OPTIONS, roleScope)}`,
      });
    if (roleStatus != null)
      arr.push({
        key: 'status',
        label: `状态：${findLabel(ROLE_STATUS_OPTIONS, roleStatus)}`,
      });
    return arr;
  }, [name, code, roleType, dataScope, roleScope, roleStatus]); // eslint-disable-line react-hooks/exhaustive-deps

  const doSearch = () => {
    filterRef.current = {
      name: name.trim() || undefined,
      code: code.trim() || undefined,
      roleType,
      dataScope,
      roleScope,
      status: roleStatus,
    };
    pageRef.current = 1; // 筛选后页码重置
    setDataPage(1);
    actionRef.current?.reload();
  };
  const doReset = () => {
    setName('');
    setCode('');
    setRoleType(undefined);
    setDataScope(undefined);
    setRoleScope(undefined);
    setRoleStatus(undefined);
    filterRef.current = {};
    pageRef.current = 1;
    setDataPage(1);
    actionRef.current?.reload();
  };
  /** 已选条件 Tag 单个移除（同步 filterRef 并重置页码） */
  const removeFilter = (key: FilterKey) => {
    if (key === 'name') setName('');
    else if (key === 'code') setCode('');
    else if (key === 'roleType') setRoleType(undefined);
    else if (key === 'dataScope') setDataScope(undefined);
    else if (key === 'roleScope') setRoleScope(undefined);
    else if (key === 'status') setRoleStatus(undefined);
    const next = { ...filterRef.current };
    delete next[key];
    filterRef.current = next;
    pageRef.current = 1;
    setDataPage(1);
    actionRef.current?.reload();
  };

  // ===== 状态口径辅助（枚举一律 String 归一化，对齐 shared 红线）=====
  const isDisabled = (r: RoleVO) =>
    String(r.status ?? ROLE_STATUS.NORMAL) === String(ROLE_STATUS.DISABLED);

  // ===== 批量启停（门控对齐用户管理 canLock/canUnlock；单条接口循环+allSettled 部分成功）=====
  const n = selectedRows.length;
  const canDisable = n > 0 && selectedRows.every((r) => !isDisabled(r));
  const canEnable = n > 0 && selectedRows.every(isDisabled);
  const single = n === 1 ? selectedRows[0] : null;

  const batchToggleStatus = (disable: boolean) => {
    const rows = disable
      ? selectedRows.filter((r) => !isDisabled(r))
      : selectedRows.filter(isDisabled);
    if (rows.length === 0) return;
    const target: RoleStatus = disable
      ? ROLE_STATUS.DISABLED
      : ROLE_STATUS.NORMAL;
    const run = async () => {
      // 逐条提交（单条接口循环兜底）；后端批量接口就绪后替换为一次调用
      const results = await Promise.allSettled(
        rows.map((r) => changeRoleStatus(r.id, target)),
      );
      let ok = 0;
      let firstErr = '';
      for (const x of results) {
        if (x.status === 'fulfilled') {
          ok += 1;
        } else if (!firstErr) {
          firstErr = (x.reason as Error)?.message || '操作失败';
        }
      }
      if (ok < results.length) {
        message.warning(
          `成功 ${ok} 个，失败 ${results.length - ok} 个${firstErr ? `：${firstErr}` : ''}`,
        );
      } else {
        message.success(disable ? '已批量停用' : '已批量启用');
      }
      clearSelection();
      actionRef.current?.reload(); // 保持页码（末页删空由 request 回退兜底）
    };
    if (disable) {
      // 停用影响在线用户 → 二次确认（沿用原文案语义）
      modal.confirm({
        title:
          rows.length === 1
            ? `确认停用角色「${rows[0]?.name}」？`
            : `确认停用 ${rows.length} 个角色？`,
        content:
          '停用后这些角色下用户将立即失去对应菜单的访问权限（可随时重新启用）。',
        okText: '停用',
        okButtonProps: { danger: true },
        onOk: run,
      });
    } else {
      // 启用轻操作直接执行；allSettled 已吞单条 rejection，外层兜底防 unhandled
      run().catch(() => undefined);
    }
  };

  /**
   * 删除：danger，选中 1 项；确认文案含绑定校验承诺
   * （OPT-02 闭环：已绑定角色删除被拒，4001 文案（含绑定数 N）由后端返回透传）
   */
  const removeRole = (r: RoleVO) => {
    modal.confirm({
      title: `删除角色「${r.name}」？`,
      content:
        '删除后角色不可恢复，已绑定用户的访问将同步失效（若角色已分配用户，删除将被拒绝并提示解绑）。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const res = await deleteRole(r.id);
          message.success(res?.message || '删除成功');
          clearSelection();
          actionRef.current?.reload(); // 保持页码
        } catch (e) {
          message.error((e as Error).message);
          throw e; // 保持确认框开启（对齐工程约定）
        }
      },
    });
  };

  // ===== 列定义（像素宽；操作列已删除——动作收进工具条）=====
  const columns: ProColumns<RoleVO>[] = [
    {
      title: '角色名称',
      dataIndex: 'name',
      width: 180,
      ellipsis: true,
      render: (_, r) => r.name || '-',
    },
    {
      title: '角色编码',
      dataIndex: 'code',
      width: 200,
      ellipsis: true,
      render: (_, r) => r.code || '-',
    },
    {
      title: '角色类型',
      dataIndex: 'roleType',
      width: 100,
      align: 'center',
      render: (_, r) => renderRoleType(r.roleType),
    },
    {
      title: '数据范围',
      dataIndex: 'dataScope',
      width: 130,
      align: 'center',
      // 二期合规扩展位（OPT-09 预留）
      render: (_, r) => renderDataScope(r.dataScope),
    },
    {
      title: '角色范围',
      dataIndex: 'roleScope',
      width: 90,
      align: 'center',
      render: (_, r) => renderRoleScope(r.roleScope),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 80,
      align: 'center',
      // 停用角色照常出现在列表，仅 Tag 区分
      render: (_, r) => renderRoleStatus(r.status),
    },
    {
      title: (
        <span className="role-sort-title">
          排序
          <Tooltip title="值越小越靠前">
            <InfoCircleOutlined style={{ color: '#bfbfbf', marginLeft: 2 }} />
          </Tooltip>
        </span>
      ),
      dataIndex: 'sort',
      width: 70,
      align: 'center',
      render: (_, r) => r.sort ?? '-',
    },
    {
      title: '备注',
      dataIndex: 'remark',
      width: 160,
      ellipsis: true,
      render: (_, r) => r.remark || '-',
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: 160,
      align: 'center',
      render: (_, r) => r.createTime || '-',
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
        {/* 筛选区（「新增角色」已移至工具条） */}
        <div
          style={{ display: 'flex', gap: 8, marginBottom: 8, flexShrink: 0 }}
        >
          <Input
            allowClear
            style={{ width: 180 }}
            placeholder="角色名称"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onPressEnter={doSearch}
          />
          <Input
            allowClear
            style={{ width: 180 }}
            placeholder="角色编码"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onPressEnter={doSearch}
          />
          <Select
            allowClear
            style={{ width: 110 }}
            placeholder="角色类型"
            options={ROLE_TYPE_OPTIONS}
            value={roleType}
            onChange={(v) => setRoleType(v)}
          />
          <Select
            allowClear
            style={{ width: 150 }}
            placeholder="数据范围"
            options={DATA_SCOPE_OPTIONS}
            value={dataScope}
            onChange={(v) => setDataScope(v)}
          />
          <Select
            allowClear
            style={{ width: 110 }}
            placeholder="角色范围"
            options={ROLE_SCOPE_OPTIONS}
            value={roleScope}
            onChange={(v) => setRoleScope(v)}
          />
          <Select
            allowClear
            style={{ width: 90 }}
            placeholder="状态"
            options={ROLE_STATUS_OPTIONS}
            value={roleStatus}
            onChange={(v) => setRoleStatus(v)}
          />
          <Button type="primary" onClick={doSearch}>
            查询
          </Button>
          <Button onClick={doReset}>重置</Button>
        </div>

        {/* 工具条（对齐用户管理 .user-toolbar 外观） */}
        <div className="role-toolbar">
          <span className="role-toolbar__title">角色列表</span>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            title="新增角色"
            onClick={openCreate}
          />
          <span className="role-toolbar__divider" />
          <Button
            type="text"
            icon={<EditOutlined />}
            title="编辑（选中 1 项，或双击行）"
            disabled={single == null}
            onClick={() => {
              if (single) openEdit(single);
            }}
          />
          <Button
            type="text"
            icon={<ApartmentOutlined />}
            title="分配菜单（选中 1 项）"
            disabled={single == null}
            onClick={() => {
              if (single) {
                setAssignRole(single);
                setAssignOpen(true);
              }
            }}
          />
          <span className="role-toolbar__divider" />
          <Button
            type="text"
            icon={<StopOutlined />}
            title="批量停用（选中均为“正常”时可用）"
            disabled={!canDisable}
            onClick={() => batchToggleStatus(true)}
          />
          <Button
            type="text"
            icon={<CheckCircleOutlined />}
            title="批量启用（选中均为“停用”时可用）"
            disabled={!canEnable}
            onClick={() => batchToggleStatus(false)}
          />
          <span className="role-toolbar__divider" />
          <Button
            type="text"
            danger
            icon={<DeleteOutlined />}
            title="删除（选中 1 项）"
            disabled={single == null}
            onClick={() => {
              if (single) removeRole(single);
            }}
          />
          <Button
            type="text"
            icon={<ReloadOutlined />}
            title="刷新"
            onClick={() => actionRef.current?.reload()}
          />
          {selectedKeys.length > 0 && (
            <span className="role-toolbar__selchip">
              已选 {selectedKeys.length} 项 <a onClick={clearSelection}>清空</a>
            </span>
          )}
        </div>

        {/* 已选条件 Tag（保留功能；单个移除后页码重置） */}
        {activeFilters.length > 0 && (
          <div className="role-filter-tags">
            <span className="role-filter-tags__label">已选条件：</span>
            {activeFilters.map((f) => (
              <Tag
                key={f.key}
                closable
                className="role-filter-tags__item"
                onClose={() => removeFilter(f.key)}
              >
                {f.label}
              </Tag>
            ))}
          </div>
        )}

        {/* ⑲表格填充区：--ubody-h 由本处写入，less 锁 min-height（满屏核心） */}
        <div
          ref={tableFillRef}
          className="role-table-fill"
          style={tableFillStyle}
        >
          <FillTable
            pro
            rowKey={(r: RoleVO) => r.id}
            actionRef={actionRef}
            columns={columns}
            rowSelection={rowSelection}
            onRow={onRow}
            tableAlertRender={false} // 计数 chip 已在工具条
            tableAlertOptionRender={false}
            search={false}
            options={false} // 自带工具条停用，刷新在自定义工具条
            cardBordered={false}
            tableLayout="fixed"
            reservedHeight={52} // ★分页外移后内部仅需预留表头；与 TABLE_CHROME 对齐
            scroll={{ x: 1200 }} // y 由 FillTable 按 boxH-reservedHeight 覆写(源码确认)
            pagination={false} // ★内置分页停用，分页由底部通栏条承担（自管 ref 驱动）
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无角色"
                >
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={openCreate}
                  >
                    新增角色
                  </Button>
                </Empty>
              ),
            }}
            request={async () => {
              // ⑬任何重查（换页/筛选/刷新）清空选中，防跨页累积误操作
              clearSelection();
              try {
                // 页码唯一来源 = 自管 ref（不读 params——ProTable 内部分页已停用）
                const page = await getRolePage({
                  ...filterRef.current,
                  page: pageRef.current,
                  size: pageSizeRef.current,
                });
                const total = page.total ?? 0;
                setDataTotal(total);
                // 末页删空回退：一次性重查（无循环）
                const lastPage = Math.max(
                  1,
                  Math.ceil(total / pageSizeRef.current),
                );
                if (
                  (page.records ?? []).length === 0 &&
                  pageRef.current > lastPage
                ) {
                  pageRef.current = lastPage;
                  setDataPage(lastPage);
                  actionRef.current?.reload();
                  return { data: [], total, success: true };
                }
                return { data: page.records ?? [], total, success: true };
              } catch (e) {
                message.error((e as Error).message);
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

      <RoleFormModal
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false);
          actionRef.current?.reload(); // 保持页码
        }}
      />
      <AssignMenuModal
        open={assignOpen}
        role={assignRole}
        onClose={() => setAssignOpen(false)}
        onSaved={() => setAssignOpen(false)}
      />
    </PageFill>
  );
}

/**
 * 用户管理(列表页)—— 范式对齐「药品库存 / 字典管理 / 角色管理」:
 * PageFill 骨架 + 白卡 + FillTable(ProTable request 模式) + App.useApp message
 * 契约:v3 终版 + 批量操作四接口(2026-11-18 后端已落地)
 * ★2026-11-27 分页终版迁移(参照字典管理页已验证模式,三页统一):
 * ① pagination={false} 拔掉 ProTable 内部分页状态机(切条数无效的根治)——
 *   页码唯一来源 = 自管 ref(request 不读 params);通栏 Pagination 条钉在白卡底边
 * ② 通栏分页条:总数居左 + 条数选择(10/20/50) + 跳页(对齐分页设计稿)
 * ③ 末页删空自动回退(一次性重查,无循环)
 * ④ TABLE_CHROME=52(分页外移后仅剩表头≈47+缓冲);FillTable reservedHeight=52 对齐,
 *   内部 scroll.y(max-height) 与 less min-height=--ubody-h 精确相等
 * 保留:⑩~⑲ 全部既有契约/岗位职称字典翻译/防自锁/部分成功结果弹窗/
 * 单击行勾选双击编辑/⑲ 表体定高测量契约(less min-height=--ubody-h)
 */
import {
  ApartmentOutlined,
  CheckCircleOutlined,
  ClusterOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  KeyOutlined,
  PlusOutlined,
  ReloadOutlined,
  StopOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import {
  App,
  Button,
  Empty,
  Input,
  Modal,
  Pagination,
  Select,
  Space,
  Tag,
} from 'antd';
import type { CSSProperties, Key, MouseEvent as ReactMouseEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import FillTable from '@/components/FillTable';
import PageFill from '@/components/PageFill';
import { useDict } from '@/hooks/useDict';
import {
  type BatchOpResult,
  batchDeleteUsers,
  batchSetUserStatus,
  getUserDetail,
  pageUser,
  resetUserPassword,
  USER_STATUS,
  type UserVO,
} from '@/services/org/user';
import { useOrgId } from '@/utils/orgContext';
import BatchAssignModal from './BatchAssignModal';
import BatchResultModal from './BatchResultModal';
import CopyPermissionModal from './CopyPermissionModal';
import { USER_DICT } from './dictCodes';
import {
  fmtFull,
  renderSex,
  renderStatus,
  USER_PRESC_CLASS_OPTIONS,
  USER_STATUS_OPTIONS,
} from './shared';
import UserDeptAssignModal from './UserDeptAssignModal';
import UserFormModal from './UserFormModal';
import UserRoleAssignModal from './UserRoleAssignModal';
import './index.less';

/** 表头扣减常数(分页外移后仅剩表头≈47+缓冲;微调口诀:表底被裁→调大;表底与分页条见缝→调小) */
const TABLE_CHROME = 52;

/** Select 选项反查 label(处方类别列复用,本地常量不走字典) */
function findLabel(
  opts: { value: string | number; label: string }[],
  v: string | number | undefined | null,
): string {
  if (v == null) return '';
  return opts.find((o) => String(o.value) === String(v))?.label ?? String(v);
}

export default function UserManage() {
  const { message } = App.useApp();
  const { initialState } = useModel('@@initialState');
  const self = initialState?.currentUser;
  /** 防自锁:id 或账号命中当前登录人;self 取不到时守卫失效(不阻塞) */
  const isSelf = (r: UserVO) =>
    (self?.id != null && Number(r.id) === Number(self.id)) ||
    (!!self?.account && r.account === self.account);
  const [copySource, setCopySource] = useState<UserVO | null>(null);

  // ===== ★遗留#2 字典翻译(post/level 存字典 code;batchTranslate 一次拉全量本地匹配)=====
  const { batchTranslate } = useDict();
  const [postLabels, setPostLabels] = useState<Record<string, string>>({});
  const [levelLabels, setLevelLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    // 平台级字典(PT0.2.x)与机构无关,挂载一次;失败静默 → 列显示原始 code,不阻断
    batchTranslate(USER_DICT.post)
      .then(setPostLabels)
      .catch(() => {});
    batchTranslate(USER_DICT.level)
      .then(setLevelLabels)
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ===== 机构数据域(响应式版) =====
  const orgId = useOrgId();
  const miId = orgId != null && Number(orgId) > 0 ? Number(orgId) : null;
  const miIdRef = useRef<number | null>(miId);
  miIdRef.current = miId;
  const actionRef = useRef<ActionType | undefined>(undefined);

  // ===== ★自管分页(参照字典管理页已验证模式;ProTable 内部分页已停用)=====
  // ref = request 闭包唯一页码来源;state = 通栏分页条显示值;切条数回第 1 页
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

  // ===== ★⑲ 表体定高测量契约 =====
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

  // ===== 筛选态(state 控 UI,filterRef 供 request 读取) =====
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string | undefined>(undefined);
  const filterRef = useRef<{ keyword?: string; status?: string }>({});
  const doSearch = () => {
    filterRef.current = { keyword: keyword.trim() || undefined, status };
    pageRef.current = 1; // 筛选后页码重置(原 reloadAndRest 职责由 ref 归位承担)
    setDataPage(1);
    actionRef.current?.reload();
  };
  const doReset = () => {
    setKeyword('');
    setStatus(undefined);
    filterRef.current = {};
    pageRef.current = 1;
    setDataPage(1);
    actionRef.current?.reload();
  };

  // ===== 行选择(★⑬ 任何 request 清空;★⑱ 单击行切换) =====
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [selectedRows, setSelectedRows] = useState<UserVO[]>([]);
  const clearSelection = () => {
    setSelectedKeys([]);
    setSelectedRows([]);
  };
  const rowSelection = {
    selectedRowKeys: selectedKeys,
    columnWidth: 32,
    onChange: (keys: readonly Key[], rows: readonly UserVO[]) => {
      setSelectedKeys(keys.map(String));
      setSelectedRows([...rows]);
    },
  };
  const toggleRow = (r: UserVO) => {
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
  const onRow = (r: UserVO) => ({
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      const el = e.target as HTMLElement;
      if (el.closest('.ant-table-selection-column')) return;
      toggleRow(r);
    },
    onDoubleClick: () => {
      openEdit(r);
    },
  });

  // ===== 机构切换响应(保险通道) =====
  const prevMiRef = useRef<number | null>(miId);
  useEffect(() => {
    if (prevMiRef.current === miId) return;
    prevMiRef.current = miId;
    if (miId == null) return;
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

  // ===== 弹窗状态 =====
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserVO | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignUser, setAssignUser] = useState<UserVO | null>(null);
  const [deptOpen, setDeptOpen] = useState(false);
  const [deptUser, setDeptUser] = useState<UserVO | null>(null);
  const [batchAssignOpen, setBatchAssignOpen] = useState(false);
  const [batchKind, setBatchKind] = useState<'role' | 'dept'>('role');
  const [batchUsers, setBatchUsers] = useState<UserVO[]>([]);
  const [batchResult, setBatchResult] = useState<{
    title: string;
    res: BatchOpResult;
  } | null>(null);
  /** ★⑫ 防自锁:批量资格集剔除当前登录人 */
  const operableRows = useMemo(
    () => selectedRows.filter((r) => !isSelf(r)),
    [selectedRows],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const canLock =
    operableRows.length > 0 &&
    operableRows.every((r) => String(r.status) === USER_STATUS.NORMAL);
  const canUnlock =
    operableRows.length > 0 &&
    operableRows.every((r) => String(r.status) !== USER_STATUS.NORMAL);

  const openEdit = (r: UserVO) => {
    setEditing(r);
    setFormOpen(true);
    getUserDetail(r.id)
      .then(setEditing)
      .catch(() => {});
  };

  const resetPwd = (r: UserVO) => {
    Modal.confirm({
      title: `重置密码「${r.name}」?`,
      content:
        '重置后该账号密码将变为默认密码 123456,该用户下次登录将被引导修改密码,确定重置?',
      okText: '重置',
      onOk: async () => {
        try {
          const res = await resetUserPassword(r.id);
          message.success(res?.message || '重置完成,默认密码为 123456');
          actionRef.current?.reload(); // 保持页码
        } catch (e) {
          message.error((e as Error).message);
          throw e;
        }
      },
    });
  };

  // ===== 批量操作(部分成功模式) =====
  const batchToggleStatus = (lock: boolean) => {
    if (operableRows.length === 0) return;
    const ids = operableRows.map((r) => Number(r.id));
    Modal.confirm({
      title: lock ? `锁定 ${ids.length} 个账号?` : `解锁 ${ids.length} 个账号?`,
      content: lock
        ? '锁定后这些账号将无法登录(不含当前登录人)。'
        : '解锁后这些账号可正常登录。',
      okText: lock ? '锁定' : '解锁',
      okButtonProps: lock ? { danger: true } : undefined,
      onOk: async () => {
        try {
          const res = await batchSetUserStatus({
            userIds: ids,
            status: lock ? 2 : 1,
          });
          clearSelection();
          actionRef.current?.reload(); // 保持页码
          setBatchResult({
            title: lock ? '批量锁定结果' : '批量解锁结果',
            res,
          });
        } catch (e) {
          message.error((e as Error).message);
          throw e;
        }
      },
    });
  };

  const batchRemove = () => {
    if (operableRows.length === 0) return;
    const ids = operableRows.map((r) => Number(r.id));
    Modal.confirm({
      title: `删除 ${ids.length} 个账号?`,
      content:
        '删除后这些账号将无法登录,账号名将被占用不可复用(含已删除账号);同时将同步解除其全部角色/部门/用户组绑定(不含当前登录人),确定删除?',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const res = await batchDeleteUsers({ userIds: ids });
          clearSelection();
          actionRef.current?.reload(); // 保持页码(末页删空由 request 回退兜底)
          setBatchResult({ title: '批量删除结果', res });
        } catch (e) {
          message.error((e as Error).message);
          throw e;
        }
      },
    });
  };

  const openAssign = (kind: 'role' | 'dept') => {
    if (selectedRows.length === 1) {
      const row = selectedRows[0];
      if (!row) return;
      if (kind === 'role') {
        setAssignUser(row);
        setAssignOpen(true);
      } else {
        setDeptUser(row);
        setDeptOpen(true);
      }
      return;
    }
    setBatchKind(kind);
    setBatchUsers(selectedRows);
    setBatchAssignOpen(true);
  };

  // ===== 列定义(★⑯ 像素宽;post/level 已接字典翻译) =====
  const columns: ProColumns<UserVO>[] = [
    {
      title: '工号',
      dataIndex: 'account',
      width: 130,
      align: 'center',
      render: (_, r) => (
        <Space size={4}>
          <span>{r.account || '-'}</span>
          {isSelf(r) && <Tag color="blue">当前用户</Tag>}
        </Space>
      ),
    },
    {
      title: '姓名',
      dataIndex: 'name',
      width: 110,
      align: 'center',
      ellipsis: true,
      render: (_, r) => r.name || '-',
    },
    {
      title: '性别',
      dataIndex: 'sex',
      width: 70,
      align: 'center',
      render: (_, r) => renderSex(r.sex),
    },
    {
      title: '手机号',
      dataIndex: 'phone',
      width: 140,
      align: 'center',
      render: (_, r) => r.phone || '-',
    },
    {
      title: '岗位',
      dataIndex: 'post',
      width: 110,
      align: 'center',
      ellipsis: true,
      // ★遗留#2 已落地:本地 Map 翻译;历史自由文本/未命中 code → 原样回显
      render: (_, r) => (r.post ? (postLabels[String(r.post)] ?? r.post) : '-'),
    },
    {
      title: '职务',
      dataIndex: 'position',
      width: 110,
      align: 'center',
      ellipsis: true,
      render: (_, r) => r.position || '-',
    },
    {
      title: '职称/级别',
      dataIndex: 'level',
      width: 110,
      align: 'center',
      ellipsis: true,
      render: (_, r) =>
        r.level ? (levelLabels[String(r.level)] ?? r.level) : '-',
    },
    {
      title: '处方类别',
      dataIndex: 'prescClass',
      width: 120,
      align: 'center',
      ellipsis: true,
      render: (_, r) =>
        findLabel(USER_PRESC_CLASS_OPTIONS, r.prescClass) || '-',
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      align: 'center',
      render: (_, r) => renderStatus(r.status),
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: 170,
      align: 'center',
      render: (_, r) => fmtFull(r.createTime),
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
            style={{ width: 220 }}
            placeholder="姓名 / 账号 / 手机号 / 拼音码"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onPressEnter={doSearch}
          />
          <Select
            allowClear
            style={{ width: 110 }}
            placeholder="状态"
            options={USER_STATUS_OPTIONS}
            value={status}
            onChange={(v) => setStatus(v)}
          />
          <Button type="primary" onClick={doSearch}>
            查询
          </Button>
          <Button onClick={doReset}>重置</Button>
        </div>

        {/* 工具条 */}
        <div className="user-toolbar">
          <span className="user-toolbar__title">用户列表</span>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            title="新增用户"
            disabled={miId == null}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          />
          <span className="user-toolbar__divider" />
          <Button
            type="text"
            icon={<EditOutlined />}
            title="编辑（选中 1 项，或双击行）"
            disabled={selectedKeys.length !== 1}
            onClick={() => {
              const row = selectedRows[0];
              if (row) openEdit(row);
            }}
          />
          <Button
            type="text"
            icon={<ApartmentOutlined />}
            title="分配角色"
            disabled={selectedKeys.length === 0}
            onClick={() => openAssign('role')}
          />
          <Button
            type="text"
            icon={<ClusterOutlined />}
            title="分配部门"
            disabled={selectedKeys.length === 0}
            onClick={() => openAssign('dept')}
          />
          <Button
            type="text"
            icon={<CopyOutlined />}
            title="复制权限（选中 1 项）"
            disabled={selectedKeys.length !== 1}
            onClick={() => {
              const row = selectedRows[0];
              if (row) setCopySource(row);
            }}
          />
          <span className="user-toolbar__divider" />
          <Button
            type="text"
            icon={<KeyOutlined />}
            title="重置密码（选中 1 项）"
            disabled={selectedKeys.length !== 1}
            onClick={() => {
              const row = selectedRows[0];
              if (row) resetPwd(row);
            }}
          />
          <Button
            type="text"
            icon={<StopOutlined />}
            title="锁定选中账号"
            disabled={!canLock}
            onClick={() => batchToggleStatus(true)}
          />
          <Button
            type="text"
            icon={<CheckCircleOutlined />}
            title="解锁选中账号"
            disabled={!canUnlock}
            onClick={() => batchToggleStatus(false)}
          />
          <span className="user-toolbar__divider" />
          <Button
            type="text"
            danger
            icon={<DeleteOutlined />}
            title="删除选中账号"
            disabled={operableRows.length === 0}
            onClick={batchRemove}
          />
          <Button
            type="text"
            icon={<ReloadOutlined />}
            title="刷新"
            onClick={() => actionRef.current?.reload()}
          />
          {selectedKeys.length > 0 && (
            <span className="user-toolbar__selchip">
              已选 {selectedKeys.length} 项<a onClick={clearSelection}>清空</a>
            </span>
          )}
        </div>

        {/* ★⑲ 表格填充区 */}
        <div
          ref={tableFillRef}
          className="user-table-fill"
          style={tableFillStyle}
        >
          <FillTable
            pro
            rowKey={(r: UserVO) => String(r.id)}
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
            scroll={{ x: 1200 }} // y 由 FillTable 按 boxH-reservedHeight 覆写(源码确认)
            pagination={false} // ★内置分页停用,分页由底部通栏条承担(自管 ref 驱动)
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无用户"
                >
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    disabled={miId == null}
                    onClick={() => {
                      setEditing(null);
                      setFormOpen(true);
                    }}
                  >
                    新增用户
                  </Button>
                </Empty>
              ),
            }}
            request={async () => {
              // ★⑬ 任何重查清空选中,防跨页累积误操作
              clearSelection();
              const cur = miIdRef.current;
              if (cur == null) {
                setDataTotal(0);
                return { data: [], total: 0, success: false };
              }
              try {
                // 页码唯一来源 = 自管 ref(不读 params——ProTable 内部分页已停用)
                const res = await pageUser({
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
                message.error((e as Error).message);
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

      {/* 弹窗群 */}
      <BatchResultModal
        open={!!batchResult}
        title={batchResult?.title ?? ''}
        result={batchResult?.res ?? null}
        onClose={() => setBatchResult(null)}
      />
      <CopyPermissionModal
        open={!!copySource}
        source={copySource}
        onClose={() => setCopySource(null)}
        onDone={() => {
          setCopySource(null);
          actionRef.current?.reload();
        }}
      />
      <UserFormModal
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false);
          actionRef.current?.reload(); // 保持页码
        }}
      />
      <UserRoleAssignModal
        open={assignOpen}
        user={assignUser}
        onClose={() => setAssignOpen(false)}
        onSaved={() => setAssignOpen(false)}
      />
      <UserDeptAssignModal
        open={deptOpen}
        user={deptUser}
        onClose={() => setDeptOpen(false)}
        onSaved={() => setDeptOpen(false)}
      />
      <BatchAssignModal
        open={batchAssignOpen}
        kind={batchKind}
        users={batchUsers}
        onClose={() => setBatchAssignOpen(false)}
        onDone={() => {
          setBatchAssignOpen(false);
          clearSelection();
          actionRef.current?.reload();
        }}
      />
    </PageFill>
  );
}

// ★FillTable 透传检查(均在 src/components/FillTable/index.tsx):
// ① rowSelection;② tableAlertRender/tableAlertOptionRender;③ onRow;④ scroll.y 会被
//   覆写为 boxH-reservedHeight(源码确认)——页面传 y 无效,已移除;
// ⑤ pagination/reservedHeight 均经 ...tableProps 原样透传

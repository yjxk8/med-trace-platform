/**
 * 用户组管理（列表页）—— 范式对齐 User/Role 页：
 * PageFill + 白卡 + 手动筛选行 + 已选条件 Tag 行 + FillTable(pro) + App.useApp
 * 契约：《用户组管理 · 前端开发方案 v1》§3；后端 v1.1 收缩口径（④⑤⑥⑦ 封存 → v1.2 陆续解封）
 *
 * 差异执行（对齐工程现行规则）：
 * - 启停/删除用 Modal.confirm（失败 toast + throw 保持开启），非方案稿的 Popconfirm；
 * - 机构筛选暂不渲染（反馈② 无机构 options 接口）；
 * - 绑定授权/查看审计：v1.2 解封④⑥，能力位在「更多」Dropdown 内；
 * - 麻精敏感组整行浅红底（rowClassName + .narcotic-row）。
 * 红线：删除文案必须含「将同时移出全部组内成员，且不可恢复」；启用过期组 → 后端文案原样 toast。
 * ⚠️ FillTable 非泛型：回调参数显式注解（TS7006）
 *
 * ★2026-12-12 统一到「用户管理范式」终态（与 mi/mi-config/drugstock/txn 同构）：
 * ① 分页终态迁移：pagination={false} 拔掉 ProTable 内部分页状态机；页码唯一来源 = 自管 ref
 *    （request 不读 params）；gotoPage = 分页唯一驱动入口（切条数回第 1 页）；
 *    通栏 TabPagination 钉白卡底边（总数居左 + 条数切换 + 跳页）；末页删空自动回退
 *    ⚠️ 原 reloadAndRest 全部替换为 reloadTable(true)——内置分页停用后 rest 语义失效，
 *       页码归位必须由 ref 承担（切筛选停旧页/空页的雷）
 * ② 满屏契约：⑲表体定高（TABLE_CHROME=52 + --ubody-h 测高写入 + less min-height 钉底）
 *    + reservedHeight=52
 * ③ 范式对齐：工具条 = 「用户组列表」标题 + ＋新建用户组 + 分隔线 + 刷新
 *    （新建从筛选行移入工具条，对齐 mi/mi-config/txn；行内操作列保留）；options={false}
 * ④ 行/表头密度统一交 index.less（12px/10px，全站基准）
 */
import {
  ApartmentOutlined,
  DeleteOutlined,
  EditOutlined,
  MoreOutlined,
  PlusOutlined,
  ReloadOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { history } from '@umijs/max';
import type { MenuProps } from 'antd';
import {
  App,
  Button,
  Dropdown,
  Empty,
  Input,
  Modal,
  Select,
  Space,
  Tag,
  Tooltip,
} from 'antd';
import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FillTable from '@/components/FillTable';
import PageFill from '@/components/PageFill';
import TabPagination from '@/components/TabPagination';
import {
  changeUserGroupStatus,
  deleteUserGroup,
  fetchUserGroupDetail,
  fetchUserGroupPage,
  GROUP_STATUS,
  NARCOTIC,
  type UserGroupVO,
} from '@/services/org/userGroup';
import GrantDrawer from './GrantDrawer';
import GroupFormModal from './GroupFormModal';
import MemberDrawer from './MemberDrawer';
import {
  fmtFull,
  GROUP_STATUS_OPTIONS,
  GROUP_TYPE_OPTIONS,
  NARCOTIC_OPTIONS,
  renderAutoExpire,
  renderGroupStatus,
  renderGroupType,
  renderNarcotic,
  renderValidToCell,
} from './shared';
import './index.less';

/** 表头扣减常数（分页外移+藏 toolbar 后仅剩表头≈47+缓冲；微调口诀：表底被裁→调大；
 *  表底与分页条见缝→调小。行/表头密度由 index.less 12px/10px 提供） */
const TABLE_CHROME = 52;

type FilterKey = 'keyword' | 'groupType' | 'isNarcoticGroup' | 'status';
interface ActiveFilter {
  key: FilterKey;
  label: string;
}

function findLabel(
  opts: { value: string; label: string }[],
  v: string | number | undefined | null,
): string {
  if (v == null) return '';
  return opts.find((o) => String(o.value) === String(v))?.label ?? String(v);
}

export default function UserGroupManage() {
  const { message } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);

  // ===== ★分页终态（自管 ref；ProTable 内部分页已停用） =====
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

  /** 重查助手；rest=true 回第 1 页（等价替代原 reloadAndRest） */
  const reloadTable = useCallback((rest = false) => {
    if (rest) {
      pageRef.current = 1;
      setDataPage(1);
    }
    actionRef.current?.reload();
  }, []);

  // ===== ★⑲ 表体定高测量契约 =====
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

  // ===== 筛选（受控态 + filterRef 快照，查询时生效）=====
  const [keyword, setKeyword] = useState('');
  const [groupType, setGroupType] = useState<string | undefined>(undefined);
  const [narcotic, setNarcotic] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<string | undefined>(undefined);
  const filterRef = useRef<{
    keyword?: string;
    groupType?: string;
    isNarcoticGroup?: string;
    status?: string;
  }>({});
  // 【反馈②】机构（miId）筛选暂不渲染：无机构 options 接口；后端支持后补 Select

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserGroupVO | null>(null);
  const [drawerGroup, setDrawerGroup] = useState<UserGroupVO | null>(null);
  const [grantGroup, setGrantGroup] = useState<UserGroupVO | null>(null);

  const activeFilters = useMemo<ActiveFilter[]>(() => {
    const arr: ActiveFilter[] = [];
    const k = keyword.trim();
    if (k) arr.push({ key: 'keyword', label: `关键字：${k}` });
    if (groupType != null)
      arr.push({
        key: 'groupType',
        label: `组类型：${findLabel(GROUP_TYPE_OPTIONS, groupType)}`,
      });
    if (narcotic != null)
      arr.push({
        key: 'isNarcoticGroup',
        label: `麻精组：${findLabel(NARCOTIC_OPTIONS, narcotic)}`,
      });
    if (status != null)
      arr.push({
        key: 'status',
        label: `状态：${findLabel(GROUP_STATUS_OPTIONS, status)}`,
      });
    return arr;
  }, [keyword, groupType, narcotic, status]);

  const doSearch = () => {
    filterRef.current = {
      keyword: keyword.trim() || undefined,
      groupType,
      isNarcoticGroup: narcotic,
      status,
    };
    reloadTable(true);
  };

  const doReset = () => {
    setKeyword('');
    setGroupType(undefined);
    setNarcotic(undefined);
    setStatus(undefined);
    filterRef.current = {};
    reloadTable(true);
  };

  const removeFilter = (key: FilterKey) => {
    if (key === 'keyword') setKeyword('');
    else if (key === 'groupType') setGroupType(undefined);
    else if (key === 'isNarcoticGroup') setNarcotic(undefined);
    else if (key === 'status') setStatus(undefined);
    const next = { ...filterRef.current };
    delete next[key];
    filterRef.current = next;
    reloadTable(true);
  };

  const openEdit = (r: UserGroupVO) => {
    setEditing(r);
    setFormOpen(true);
    // 详情覆盖回显（防列表行缺字段），失败保留行数据兜底
    fetchUserGroupDetail(r.id)
      .then(setEditing)
      .catch(() => {});
  };

  // ===== 行操作（失败 toast 后端原文 + throw 保持确认框开启；保持页码，末页删空由 request 回退兜底）=====
  const removeGroup = (r: UserGroupVO) => {
    Modal.confirm({
      title: `删除用户组「${r.groupName}」？`,
      content:
        '删除用户组将同时移出全部组内成员，且不可恢复（成员关系为物理删除），确定删除？',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteUserGroup(r.id);
          message.success('删除成功');
          reloadTable();
        } catch (e) {
          message.error((e as Error).message);
          throw e;
        }
      },
    });
  };

  const toggleStatus = (r: UserGroupVO) => {
    const disable = String(r.status) === GROUP_STATUS.NORMAL;
    Modal.confirm({
      title: disable
        ? `停用用户组「${r.groupName}」？`
        : `启用用户组「${r.groupName}」？`,
      content: disable
        ? '停用后组内成员将无法维护。'
        : '启用后组内成员可正常维护（过期组启用将被后端拦截并提示续期）。',
      okText: disable ? '停用' : '启用',
      okButtonProps: disable ? { danger: true } : undefined,
      onOk: async () => {
        try {
          const res = await changeUserGroupStatus(r.id, disable ? 2 : 1);
          message.success(res?.message || (disable ? '已停用' : '已启用'));
          reloadTable();
        } catch (e) {
          message.error((e as Error).message); // 过期组启用 → 后端文案原样
          throw e;
        }
      },
    });
  };

  // ===== 列定义（行/表头密度统一交 index.less 12px/10px）=====
  const columns: ProColumns<UserGroupVO>[] = [
    {
      title: '组编码',
      dataIndex: 'groupCode',
      width: '9%',
      align: 'center',
      ellipsis: true,
      render: (_, r) => r.groupCode || '-',
    },
    {
      title: '组名称',
      dataIndex: 'groupName',
      width: '12%',
      align: 'center',
      ellipsis: true,
      render: (_, r) => r.groupName || '-',
    },
    {
      title: '组类型',
      dataIndex: 'groupType',
      width: '7%',
      align: 'center',
      render: (_, r) => renderGroupType(r.groupType),
    },
    {
      title: '麻精组',
      dataIndex: 'isNarcoticGroup',
      width: '7%',
      align: 'center',
      render: (_, r) => renderNarcotic(r.isNarcoticGroup),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: '6%',
      align: 'center',
      render: (_, r) => renderGroupStatus(r.status),
    },
    {
      title: '成员数',
      dataIndex: 'memberCount',
      width: '6%',
      align: 'center',
      // 主入口：点击打开成员 Drawer（方案 §3.1）
      render: (_, r) => (
        <Button
          type="link"
          size="small"
          style={{ padding: 0 }}
          onClick={() => setDrawerGroup(r)}
        >
          {r.memberCount ?? 0}
        </Button>
      ),
    },
    {
      title: '负责人',
      dataIndex: 'ownerName',
      width: '9%',
      align: 'center',
      ellipsis: true,
      render: (_, r) => r.ownerName || '-',
    },
    {
      title: '失效日期',
      dataIndex: 'validTo',
      width: '12%',
      align: 'center',
      render: (_, r) => renderValidToCell(r.validTo),
    },
    {
      title: '到期动作',
      dataIndex: 'autoExpireAction',
      width: '9%',
      align: 'center',
      render: (_, r) => renderAutoExpire(r.autoExpireAction),
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: '11%',
      align: 'center',
      ellipsis: true,
      render: (_, r) => fmtFull(r.createTime),
    },
    {
      title: '操作',
      valueType: 'option',
      width: '12%',
      align: 'center',
      // 口径：≤4 平铺（编辑/成员管理/启停），删除+占位收「更多」Dropdown
      // ⚠️ 第一参是 dom 节点，必须占位 _（历史坑）
      render: (_, r) => {
        const items: MenuProps['items'] = [
          {
            key: 'bind',
            icon: <ApartmentOutlined />,
            label: '绑定授权',
            onClick: () => setGrantGroup(r), // v1.2 解封④
          },
          {
            key: 'audit',
            icon: <TeamOutlined />,
            label: '查看审计',
            onClick: () => history.push('/org/audit/auth'), // v1.2 解封⑥
          },
          { type: 'divider' as const },
          {
            key: 'delete',
            icon: <DeleteOutlined />,
            danger: true,
            label: '删除',
            onClick: () => removeGroup(r),
          },
        ];
        return (
          <Space size={0}>
            <Tooltip title="编辑">
              <Button
                type="text"
                size="small"
                style={{ padding: '0 4px' }}
                icon={
                  <EditOutlined style={{ color: '#8c8c8c', fontSize: 14 }} />
                }
                onClick={() => openEdit(r)}
              />
            </Tooltip>
            <Tooltip title="成员管理">
              <Button
                type="text"
                size="small"
                style={{ padding: '0 4px' }}
                icon={
                  <TeamOutlined style={{ color: '#8c8c8c', fontSize: 14 }} />
                }
                onClick={() => setDrawerGroup(r)}
              />
            </Tooltip>
            <Tooltip
              title={String(r.status) === GROUP_STATUS.NORMAL ? '停用' : '启用'}
            >
              <Button
                type="text"
                size="small"
                style={{ padding: '0 4px', color: '#8c8c8c' }}
                onClick={() => toggleStatus(r)}
              >
                {String(r.status) === GROUP_STATUS.NORMAL ? '停用' : '启用'}
              </Button>
            </Tooltip>
            <Dropdown menu={{ items }}>
              <Button
                type="text"
                size="small"
                style={{ padding: '0 4px' }}
                icon={<MoreIcon />}
              />
            </Dropdown>
          </Space>
        );
      },
    },
  ];

  return (
    <PageFill>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          background: '#fff',
          borderRadius: 8,
          padding: '12px 16px 8px',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* 筛选区（机构筛选待反馈②接口；新建按钮已移入下方工具条） */}
        <div
          style={{ display: 'flex', gap: 8, marginBottom: 8, flexShrink: 0 }}
        >
          <Input
            allowClear
            style={{ width: 240 }}
            placeholder="组名称 / 组编码"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onPressEnter={doSearch}
          />
          <Select
            allowClear
            style={{ width: 120 }}
            placeholder="组类型"
            options={GROUP_TYPE_OPTIONS}
            value={groupType}
            onChange={(v) => setGroupType(v)}
          />
          <Select
            allowClear
            style={{ width: 120 }}
            placeholder="麻精组"
            options={NARCOTIC_OPTIONS}
            value={narcotic}
            onChange={(v) => setNarcotic(v)}
          />
          <Select
            allowClear
            style={{ width: 110 }}
            placeholder="状态"
            options={GROUP_STATUS_OPTIONS}
            value={status}
            onChange={(v) => setStatus(v)}
          />
          <Button type="primary" onClick={doSearch}>
            查询
          </Button>
          <Button onClick={doReset}>重置</Button>
        </div>

        {activeFilters.length > 0 && (
          <div className="group-filter-tags">
            <span className="group-filter-tags__label">已选条件：</span>
            {activeFilters.map((f) => (
              <Tag
                key={f.key}
                closable
                className="group-filter-tags__item"
                onClose={() => removeFilter(f.key)}
              >
                {f.label}
              </Tag>
            ))}
          </div>
        )}

        {/* 工具条行（自画标题 + 新建 + 刷新；ProTable toolbar 已由 less 藏掉） */}
        <div className="group-toolbar">
          <span className="group-toolbar__title">用户组列表</span>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            新建用户组
          </Button>
          <span className="group-toolbar__divider" />
          <Button
            type="text"
            icon={<ReloadOutlined />}
            title="刷新"
            onClick={() => reloadTable()}
          />
        </div>

        {/* ★⑲ 表格填充区：--ubody-h 由本处写入，index.less 锁 min-height（满屏核心） */}
        <div
          ref={tableFillRef}
          className="group-table-fill"
          style={tableFillStyle}
        >
          <FillTable
            pro
            rowKey={(r: UserGroupVO) => String(r.id)}
            actionRef={actionRef}
            columns={columns}
            search={false}
            options={false} // ★toolbar 停用（标题/新建/刷新在上方工具条行）
            cardBordered={false}
            tableLayout="fixed"
            reservedHeight={TABLE_CHROME} // ★分页外移后内部仅需预留表头
            pagination={false} // ★内置分页停用，页码唯一来源 = 自管 ref
            // 麻精敏感组整行浅红底（§3.1）
            rowClassName={(r: UserGroupVO) =>
              String(r.isNarcoticGroup) === NARCOTIC.YES ? 'narcotic-row' : ''
            }
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无用户组"
                >
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => {
                      setEditing(null);
                      setFormOpen(true);
                    }}
                  >
                    新建用户组
                  </Button>
                </Empty>
              ),
            }}
            request={async () => {
              try {
                // 页码唯一来源 = 自管 ref（不读 params——ProTable 内部分页已停用）
                const res = await fetchUserGroupPage({
                  page: pageRef.current,
                  size: pageSizeRef.current,
                  ...filterRef.current,
                });
                const total = res.total ?? 0;
                setDataTotal(total);
                // 末页删空回退（删除末页最后一条后）：一次性重查，无循环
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

        {/* 通栏分页条：总数居左 + 条数切换 + 跳页；钉白卡底边（共享 TabPagination） */}
        <TabPagination
          current={dataPage}
          pageSize={dataPageSize}
          total={dataTotal}
          onChange={gotoPage}
        />
      </div>

      <GroupFormModal
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false);
          reloadTable(); // 保持页码；末页删空由 request 回退兜底
        }}
      />
      <MemberDrawer
        open={!!drawerGroup}
        group={drawerGroup}
        onClose={() => setDrawerGroup(null)}
        onMembersChanged={() => reloadTable()}
      />
      <GrantDrawer
        open={!!grantGroup}
        group={grantGroup}
        onClose={() => setGrantGroup(null)}
      />
    </PageFill>
  );
}

/** 「更多」图标小包装（保持列定义可读） */
function MoreIcon() {
  return <MoreOutlined style={{ color: '#8c8c8c', fontSize: 14 }} />;
}

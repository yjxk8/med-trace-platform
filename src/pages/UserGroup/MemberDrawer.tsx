/**
 * 成员管理 Drawer（P0 核心）—— 方案 §4.3
 * 顶部工具条（成员总数标题 + 刷新）→ 筛选（keyword + deptId + 批量加入/移出）
 * → 成员表（ghost 行「已注销用户」占位、禁勾）→ rowSelection 批量移出
 * 成员变更后 onMembersChanged() → 父列表刷新 memberCount
 *
 * 数据源：复用存量 getDeptTree（签名 { miId, deptStatus? }）；
 * 部门筛选项 = 树递归拍平（含各级子部门，禁用置灰）。
 * ⚠️ rowKey 为 u{userId}/g{绑定行id} 防撞前缀——批量移出前必须剥前缀取真实 userId
 * （直接 Number('u5') = NaN，已修）。
 *
 * ★2026-12-12 统一到「用户管理范式」终态（与 mi/mi-config/drugstock/txn 同构）：
 * - 分页终态迁移：pagination={false} + 自管 ref（request 不读 params）+ 外置 TabPagination
 *   + 末页删空回退；reloadAndRest → reloadTable(true)
 * - ⑲表体定高契约：ResizeObserver 实测 .member-fill 高度写 --ubody-h（弃
 *   calc(100vh-300px) 死值——抽屉头部/筛选行高度变化时自适配）；
 *   Drawer body 显式 flex column（styles.body）撑起 flex 链
 * - ⚠️ 抽屉每次打开必须重置 pageRef=1（自管 ref 不会随 destroyOnHidden 重挂载归零）
 * - 成员总数展示从 ProTable headerTitle 移入工具条行标题「成员列表（N）」
 */
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import {
  App,
  Button,
  Drawer,
  Input,
  Modal,
  Space,
  Tooltip,
  TreeSelect,
} from 'antd';
import type { CSSProperties, Key } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import FillTable from '@/components/FillTable';
import TabPagination from '@/components/TabPagination';
import { type DeptTreeNode, getDeptTree } from '@/services/org/dept';
import {
  batchRemoveMembers,
  fetchMembersPage,
  type MemberVO,
  type UserGroupVO,
} from '@/services/org/userGroup';
import MemberAddModal from './MemberAddModal';
import {
  fmtFull,
  JOIN_SOURCE_MAP,
  renderNarcotic,
  renderValidToCell,
} from './shared';
import './index.less';

/** 表头扣减常数（分页外移+藏 toolbar 后仅剩表头≈47+缓冲；密度由 index.less 12px/10px 提供） */
const TABLE_CHROME = 52;

interface Props {
  open: boolean;
  group: UserGroupVO | null;
  onClose: () => void;
  onMembersChanged: () => void;
}

const S = (v: string | number | null | undefined) => String(v ?? '');

export default function MemberDrawer({
  open,
  group,
  onClose,
  onMembersChanged,
}: Props) {
  const { message } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [keyword, setKeyword] = useState('');
  const [deptId, setDeptId] = useState<number | undefined>(undefined);
  const filterRef = useRef<{ keyword?: string; deptId?: number }>({});
  const [deptTree, setDeptTree] = useState<
    { title: string; value: number; disabled?: boolean }[]
  >([]);
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([]);
  const [addOpen, setAddOpen] = useState(false);

  // ===== ★分页终态（自管 ref；ProTable 内部分页已停用） =====
  const pageRef = useRef(1);
  const pageSizeRef = useRef(10);
  const [dataPage, setDataPage] = useState(1);
  const [dataPageSize, setDataPageSize] = useState(10);
  /** 成员总数（替代原 memberTotal）：request 回写，工具条行标题展示 */
  const [dataTotal, setDataTotal] = useState(0);

  const gotoPage = useCallback((p: number, ps?: number) => {
    const sizeChanged = ps != null && ps !== pageSizeRef.current;
    pageRef.current = Math.max(1, sizeChanged ? 1 : p);
    if (ps != null) pageSizeRef.current = ps;
    setDataPage(pageRef.current);
    setDataPageSize(pageSizeRef.current);
    actionRef.current?.reload();
  }, []);

  const reloadTable = useCallback((rest = false) => {
    if (rest) {
      pageRef.current = 1;
      setDataPage(1);
    }
    actionRef.current?.reload();
  }, []);

  // ===== ★⑲ 表体定高测量契约（deps 含 open：destroyOnHidden 重挂载后重测） =====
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
  }, [open]);
  const tableFillStyle = {
    flex: 1,
    minHeight: 0,
    height: '100%',
    position: 'relative',
    overflow: 'hidden',
    '--ubody-h': `${tableBodyHeight}px`,
  } as CSSProperties;

  useEffect(() => {
    if (!open || !group) return;
    setKeyword('');
    setDeptId(undefined);
    filterRef.current = {};
    setSelectedRowKeys([]);
    // ★抽屉每次打开重置分页（自管 ref 不随重挂载归零——必踩点）
    pageRef.current = 1;
    pageSizeRef.current = 10;
    setDataPage(1);
    setDataPageSize(10);
    setDataTotal(0);
    getDeptTree({ miId: Number(group.miId) })
      .then((t) => {
        // 递归拍平：树 → TreeSelect 平铺选项（含各级子部门；禁用置灰）
        const flat: {
          title: string;
          value: number;
          disabled?: boolean;
        }[] = [];
        const walk = (nodes: DeptTreeNode[]): void => {
          nodes.forEach((d) => {
            flat.push({
              title: d.deptName,
              value: d.id,
              disabled: String(d.deptStatus) === '2',
            });
            if (d.children?.length) walk(d.children);
          });
        };
        walk(t);
        setDeptTree(flat);
      })
      .catch((e) => message.error((e as Error).message));
  }, [open, group]); // eslint-disable-line react-hooks/exhaustive-deps

  const doSearch = () => {
    filterRef.current = {
      keyword: keyword.trim() || undefined,
      deptId,
    };
    reloadTable(true);
  };

  const doReset = () => {
    setKeyword('');
    setDeptId(undefined);
    filterRef.current = {};
    reloadTable(true);
  };

  const removeMembers = (ids: number[]) => {
    if (!group?.id || ids.length === 0) return;
    Modal.confirm({
      title: `移出 ${ids.length} 名成员？`,
      content: '移出后成员与该组解绑（物理删除成员关系），确定？',
      okText: '移出',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const res = await batchRemoveMembers(group.id, ids);
          message.success(`已移出 ${res?.removed ?? ids.length} 名成员`);
          setSelectedRowKeys([]);
          reloadTable(); // 保持页码；末页删空由 request 回退兜底
          onMembersChanged(); // 父列表 memberCount 同步
        } catch (e) {
          message.error((e as Error).message);
          throw e;
        }
      },
    });
  };

  const columns: ProColumns<MemberVO>[] = [
    {
      title: '账号',
      dataIndex: 'account',
      width: '12%',
      render: (_, r) =>
        r.account || <span style={{ color: '#bfbfbf' }}>已注销用户</span>, // ghost 行占位
    },
    {
      title: '姓名',
      dataIndex: 'name',
      width: '10%',
      render: (_, r) =>
        r.name || <span style={{ color: '#bfbfbf' }}>已注销用户</span>,
    },
    {
      title: '岗位',
      dataIndex: 'post',
      width: '11%',
      ellipsis: true,
      render: (_, r) => r.post || '-',
    },
    {
      title: '部门',
      dataIndex: 'deptName',
      width: '12%',
      ellipsis: true,
      render: (_, r) => r.deptName || '-',
    },
    {
      title: '加入来源',
      dataIndex: 'joinSource',
      width: '10%',
      // ⚠️ 枚举待后端确认（反馈⑨）：映射不到显原文
      render: (_, r) =>
        JOIN_SOURCE_MAP[S(r.joinSource)] || S(r.joinSource) || '-',
    },
    {
      title: '加入时间',
      dataIndex: 'validFrom',
      width: '14%',
      ellipsis: true,
      render: (_, r) => fmtFull(r.validFrom),
    },
    {
      title: '成员失效时间',
      dataIndex: 'validTo',
      width: '14%',
      ellipsis: true,
      render: (_, r) => fmtFull(r.validTo),
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: '13%',
      ellipsis: true,
      render: (_, r) => fmtFull(r.createTime),
    },
  ];

  return (
    <Drawer
      title={
        group ? (
          <Space size={8} wrap>
            <span>成员管理：{group.groupName}</span>
            <span style={{ color: '#8c8c8c', fontSize: 12 }}>
              {group.groupCode}
            </span>
            {renderNarcotic(group.isNarcoticGroup)}
            {group.validTo && (
              <Tooltip title="组失效日期">
                {renderValidToCell(group.validTo)}
              </Tooltip>
            )}
          </Space>
        ) : (
          '成员管理'
        )
      }
      open={open}
      onClose={onClose}
      size={920}
      destroyOnHidden
      // ★抽屉 body 显式 flex column：撑起「工具条 → 筛选行 → member-fill(flex:1) → 分页条」链
      styles={{
        body: { display: 'flex', flexDirection: 'column', overflow: 'hidden' },
      }}
    >
      {/* 工具条行（自画标题 + 刷新；ProTable toolbar 已由 less 藏掉） */}
      <div className="group-toolbar">
        <span className="group-toolbar__title">成员列表（{dataTotal}）</span>
        <span className="group-toolbar__divider" />
        <Button
          type="text"
          icon={<ReloadOutlined />}
          title="刷新"
          onClick={() => reloadTable()}
        />
      </div>

      {/* 筛选 + 批量操作行 */}
      <div
        style={{
          display: 'flex',
          gap: 8,
          marginBottom: 8,
          flexWrap: 'wrap',
          flexShrink: 0,
        }}
      >
        <Input
          allowClear
          style={{ width: 220 }}
          placeholder="姓名 / 账号 / 拼音码"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onPressEnter={doSearch}
        />
        <TreeSelect
          allowClear
          style={{ width: 200 }}
          placeholder="按部门筛选"
          treeData={deptTree}
          value={deptId}
          onChange={(v) => setDeptId(v)}
        />
        <Button type="primary" onClick={doSearch}>
          查询
        </Button>
        <Button onClick={doReset}>重置</Button>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          style={{ marginLeft: 'auto' }}
          onClick={() => setAddOpen(true)}
        >
          批量加入
        </Button>
        <Button
          danger
          disabled={selectedRowKeys.length === 0}
          onClick={() => {
            // 剥 u 前缀取真实 userId（ghost 行 g 前缀已禁勾，防御性过滤兜底）
            const ids = selectedRowKeys
              .map((k) => String(k))
              .filter((k) => k.startsWith('u'))
              .map((k) => Number(k.slice(1)))
              .filter((n) => !Number.isNaN(n));
            removeMembers(ids);
          }}
        >
          批量移出（{selectedRowKeys.length}）
        </Button>
      </div>

      {/* ★⑲ 表格填充区：--ubody-h 由本处写入，index.less 锁 min-height */}
      <div ref={tableFillRef} className="member-fill" style={tableFillStyle}>
        <FillTable
          pro
          search={false}
          options={false}
          rowKey={(r: MemberVO) =>
            r.userId != null ? `u${r.userId}` : `g${r.id}`
          }
          actionRef={actionRef}
          columns={columns}
          tableLayout="fixed"
          reservedHeight={TABLE_CHROME}
          pagination={false}
          rowSelection={{
            selectedRowKeys,
            onChange: (keys) => setSelectedRowKeys(keys),
            // ghost 行 userId=null 无法参与 batch-remove（按 userIds）→ 禁勾【反馈⑩】
            getCheckboxProps: (r: MemberVO) => ({ disabled: r.userId == null }),
          }}
          request={async () => {
            if (!group?.id) return { data: [], total: 0, success: false };
            try {
              // 页码唯一来源 = 自管 ref（不读 params）
              const res = await fetchMembersPage(group.id, {
                page: pageRef.current,
                size: pageSizeRef.current,
                ...filterRef.current,
              });
              const total = res.total ?? 0;
              setDataTotal(total);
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
              return { data: [], total: 0, success: false };
            }
          }}
        />
      </div>

      {/* 通栏分页条：钉抽屉底边 */}
      <TabPagination
        current={dataPage}
        pageSize={dataPageSize}
        total={dataTotal}
        onChange={gotoPage}
      />

      <MemberAddModal
        open={addOpen}
        group={group}
        onClose={() => setAddOpen(false)}
        onAdded={() => {
          reloadTable();
          onMembersChanged();
        }}
      />
    </Drawer>
  );
}

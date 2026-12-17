import {
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { App, Button, Checkbox, Empty, Input, Table } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import DraggableModal from '@/components/DraggableModal';
import TabPagination from '@/components/TabPagination';
import {
  type AvailableUserItem,
  bindDeptUsers,
  type DeptConfigTreeNode,
  type DeptUserItem,
  listDeptUsers,
  listUserAvailable,
  unbindDeptUsers,
} from '@/services/org/deptConfig';
import { hasPerm, PERM } from './constants';
import { useFillHeight } from './useFillHeight';
import './index.less';

const PAGE_SIZE = 20;
const itemMb = { marginBottom: 8 } as const;

export default function UserAssign({
  dept,
  bodyHeight,
}: {
  dept: DeptConfigTreeNode;
  bodyHeight?: number;
}) {
  const { message, modal } = App.useApp();
  const [list, setList] = useState<DeptUserItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  // ★主表:服务端分页,底部通栏分页条钉卡底(机构管理同款)
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  // ★⑲表体定高测量契约(用户管理/医疗机构同构):--dc-ubody 钉底 + scroll.y 内滚
  const { ref: fillRef, fillStyle, bodyH } = useFillHeight();

  // 绑定弹窗:候选 分页 + keyword 搜索
  const [bindOpen, setBindOpen] = useState(false);
  const [candidates, setCandidates] = useState<AvailableUserItem[]>([]);
  const [candTotal, setCandTotal] = useState(0);
  const [keyword, setKeyword] = useState('');
  const [bindIds, setBindIds] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [candPage, setCandPage] = useState(1);

  const load = useCallback(() => {
    setLoading(true);
    listDeptUsers({ deptId: dept.id, page, size: pageSize })
      .then((r) => {
        const recs = r?.records ?? [];
        const t = r?.total ?? 0;
        setList(recs);
        setTotal(t);
        // 解绑后当前页越界 → 回退最后一页
        if (!recs.length && t > 0 && page > 1) {
          setPage(Math.max(1, Math.ceil(t / pageSize)));
        }
      })
      .catch((e) => message.error((e as Error).message))
      .finally(() => setLoading(false));
  }, [dept.id, page, pageSize, message]);

  // dept 切换 / 翻页 / 改条数 → 重查;跨页不保留选中
  useEffect(() => {
    setSelectedIds([]);
    load();
  }, [load]);

  const loadCandidates = useCallback(
    (p = 1, kw = keyword) => {
      listUserAvailable({
        deptId: dept.id,
        keyword: kw || undefined,
        page: p,
        size: PAGE_SIZE,
      })
        .then((r) => {
          setCandidates(r?.records ?? []);
          setCandTotal(r?.total ?? 0);
          setCandPage(p);
        })
        .catch((e) => message.error((e as Error).message));
    },
    [dept.id, keyword, message],
  );

  const doUnbind = () => {
    modal.confirm({
      title: '解绑确认',
      content: `确定解除所选 ${selectedIds.length} 名人员与「${dept.deptName}」的绑定？`,
      okText: '解绑',
      okButtonProps: { danger: true },
      onOk: () =>
        unbindDeptUsers({ deptId: dept.id, userIds: selectedIds })
          .then(() => {
            message.success('解绑成功');
            setSelectedIds([]);
            load();
          })
          .catch((e) => message.error((e as Error).message)),
    });
  };

  const openBind = () => {
    setBindIds([]);
    setKeyword('');
    setCandPage(1);
    setBindOpen(true);
    loadCandidates(1, '');
  };

  const doBind = () => {
    if (!bindIds.length) {
      message.warning('请选择要绑定的人员');
      return;
    }
    setSubmitting(true);
    // ★整批语义:任一人员不可绑定 → 整批失败,message 含逐人原因,原样 toast
    bindDeptUsers({ deptId: dept.id, userIds: bindIds })
      .then(() => {
        message.success('绑定成功');
        setBindOpen(false);
        setPage(1);
        load();
      })
      .catch((e) => message.error((e as Error).message))
      .finally(() => setSubmitting(false));
  };

  return (
    // ★根节点显式像素高度(index.tsx 视口锚定下传):高度链免疫 less/antd 断链
    <div
      className="dc-tab-body"
      style={bodyHeight ? { height: bodyHeight } : undefined}
    >
      {/* 工具条:对齐机构管理(mi-toolbar)范式——图标+文字按钮,悬停有说明;
          解绑未勾选时置灰且 title 提示原因,避免"灰着不知道为啥" */}
      <div className="dc-toolbar">
        <span className="dc-toolbar__title">{dept.deptName} · 已配置人员</span>
        {hasPerm(PERM.USER) && (
          <>
            <Button type="primary" icon={<PlusOutlined />} onClick={openBind}>
              绑定人员
            </Button>
            <span className="dc-toolbar__divider" />
            <Button
              type="text"
              danger
              icon={<DeleteOutlined />}
              disabled={!selectedIds.length}
              title={
                selectedIds.length
                  ? `解绑选中的 ${selectedIds.length} 名人员`
                  : '先勾选要解绑的人员'
              }
              onClick={doUnbind}
            >
              解绑
            </Button>
          </>
        )}
        <Button
          type="text"
          icon={<ReloadOutlined />}
          title="刷新已配置人员列表"
          onClick={load}
        >
          刷新
        </Button>
        {!!selectedIds.length && (
          <span className="dc-toolbar__chip">
            已选 {selectedIds.length} 人
            <a onClick={() => setSelectedIds([])}>清空</a>
          </span>
        )}
      </div>

      {/* ★表体填充区:--dc-ubody 实测写入;行少表体撑满,行多表体内部滚动(表头固定) */}
      <div ref={fillRef} className="dc-table-fill" style={fillStyle}>
        <Table
          rowKey="userId"
          loading={loading}
          size="middle"
          columns={[
            { title: '姓名', dataIndex: 'name', ellipsis: true },
            { title: '账号', dataIndex: 'account', ellipsis: true },
            {
              title: '默认科室',
              dataIndex: 'isDefault',
              width: 100,
              render: (v) => (v === 1 ? '是' : '否'),
            },
            { title: '配置时间', dataIndex: 'createTime', width: 180 },
          ]}
          dataSource={list}
          pagination={false}
          scroll={{ y: bodyH }}
          rowSelection={{
            selectedRowKeys: selectedIds,
            onChange: (k) => setSelectedIds(k as number[]),
            columnWidth: 32,
          }}
        />
      </div>

      {/* 底部通栏分页条:钉白卡底边(服务端分页) */}
      <TabPagination
        current={page}
        pageSize={pageSize}
        total={total}
        onChange={(p, ps) => {
          if (ps !== pageSize) {
            setPage(1);
            setPageSize(ps);
          } else {
            setPage(p);
          }
        }}
      />

      <DraggableModal
        title={`绑定人员 — ${dept.deptName}`}
        open={bindOpen}
        onOk={doBind}
        confirmLoading={submitting}
        onCancel={() => setBindOpen(false)}
        width={640}
        centered
        destroyOnHidden
        okText="绑定"
        styles={{
          body: {
            maxHeight: 'calc(100vh - 210px)',
            overflowY: 'auto',
            paddingTop: 4,
          },
        }}
      >
        <div className="dc-bind-tip">
          仅列出该科室尚未绑定的人员；含重复挂载时整批失败并提示原因。
        </div>
        <Input.Search
          allowClear
          placeholder="搜索姓名/工号"
          prefix={<SearchOutlined />}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onSearch={(kw) => loadCandidates(1, kw)}
          style={itemMb}
        />
        <div className="dc-candidate-list">
          {candidates.map((c) => (
            <div key={c.id} className="dc-candidate-item">
              <Checkbox
                checked={bindIds.includes(c.id)}
                onChange={(e) =>
                  setBindIds((prev) =>
                    e.target.checked
                      ? [...prev, c.id]
                      : prev.filter((v) => v !== c.id),
                  )
                }
              />
              <span className="dc-candidate-item__name">{c.name}</span>
              <span className="dc-candidate-item__account">{c.account}</span>
              {c.post && (
                <span className="dc-candidate-item__post">{c.post}</span>
              )}
            </div>
          ))}
          {!candidates.length && (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无可绑定人员"
              style={{ padding: '16px 0' }}
            />
          )}
        </div>
        <TabPagination
          current={candPage}
          pageSize={PAGE_SIZE}
          total={candTotal}
          showSizeChanger={false}
          onChange={(p) => loadCandidates(p, keyword)}
        />
      </DraggableModal>
    </div>
  );
}

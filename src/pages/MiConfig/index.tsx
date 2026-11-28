/**
 * 机构参数配置（列表页）—— 契约：机构参数配置 v1 §三/§六
 * ★本轮（2026-11-27）：统一到「用户管理范式」终态（六页统一收官）：
 * ① 分页终态迁移（参照字典管理页）：pagination={false} + 自管 ref 分页 + 通栏分页条；
 *   末页删空自动回退；默认 20 行/页（原 10）
 * ② 满屏契约：--ubody-h 测高（TABLE_CHROME=52）+ reservedHeight=52 + index.less 新建
 * ③ 范式对齐：工具条 = 「配置列表」+ ＋新增 + 编辑/删除图标组 + 刷新 + 已选 chip；
 *   操作列整列删除（动作收进工具条）
 * ④ 行交互：行首 checkbox 多选、单击行勾选、双击行编辑；⑬任何 request 清选中
 * ⑤ Modal.confirm（静态）→ App.useApp().modal.confirm
 * 保留：后端固定排序（miId→configType→configName，前端不再排）/
 * 空名键「（类型默认）」渲染（§6.4）/删除复活语义文案（§6.1）/提交前查重（弹窗内）
 */
import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import {
  App,
  Button,
  Empty,
  Input,
  InputNumber,
  Pagination,
  Typography,
} from 'antd';
import type { CSSProperties, Key, MouseEvent as ReactMouseEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import FillTable from '@/components/FillTable';
import PageFill from '@/components/PageFill';
import {
  deleteMiConfig,
  getMiConfigPage,
  type MiConfigVO,
} from '@/services/org/miConfig';
import MiConfigFormModal from './MiConfigFormModal';
import { fmtFull, keyLabel, renderKeyName } from './shared';
import './index.less';

/** 表头扣减常数（分页外移后仅剩表头≈47+缓冲；微调口诀：表底被裁→调大；表底与分页条见缝→调小） */
const TABLE_CHROME = 52;

export default function MiConfigManage() {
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
  const [miId, setMiId] = useState<number | undefined>(undefined);
  const [configType, setConfigType] = useState('');
  const [configName, setConfigName] = useState('');
  const filterRef = useRef<{
    miId?: number;
    configType?: string;
    configName?: string;
  }>({});

  // ===== 弹窗状态 =====
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MiConfigVO | null>(null);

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
      miId,
      configType: configType.trim() || undefined,
      configName: configName.trim() || undefined,
    };
    pageRef.current = 1; // 筛选后页码重置
    setDataPage(1);
    actionRef.current?.reload();
  };
  const doReset = () => {
    setMiId(undefined);
    setConfigType('');
    setConfigName('');
    filterRef.current = {};
    pageRef.current = 1;
    setDataPage(1);
    actionRef.current?.reload();
  };

  // ===== 行选择（⑩ 多选；⑬ 任何 request 清空；⑱ 单击行切换/双击编辑）=====
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [selectedRows, setSelectedRows] = useState<MiConfigVO[]>([]);
  const clearSelection = () => {
    setSelectedKeys([]);
    setSelectedRows([]);
  };
  const rowSelection = {
    selectedRowKeys: selectedKeys,
    columnWidth: 32,
    onChange: (keys: readonly Key[], rows: readonly MiConfigVO[]) => {
      setSelectedKeys(keys.map(String));
      setSelectedRows([...rows]);
    },
  };
  const toggleRow = (r: MiConfigVO) => {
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
  const onRow = (r: MiConfigVO) => ({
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

  // ===== 工具条门控 =====
  const n = selectedRows.length;
  const single = n === 1 ? selectedRows[0] : null;

  /** §6.1 复活语义：软删行仍占唯一键，同键重建复活原行——文案不写「彻底删除/不可恢复」 */
  const removeConfig = (r: MiConfigVO) => {
    modal.confirm({
      title: `删除配置「${keyLabel(r)}」？`,
      content:
        '删除后该配置项立即不再生效；后续以相同机构 / 类型 / 名称新建时，将恢复本条记录并保留原创建时间。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const res = await deleteMiConfig(r.id);
          message.success(res?.message || '删除成功');
          actionRef.current?.reload(); // 保持页码（末页删空由 request 回退兜底）
        } catch (e) {
          message.error((e as Error).message);
          throw e; // 保持弹窗打开
        }
      },
    });
  };

  // ===== 列定义（操作列已删除——动作收进工具条）=====
  const columns: ProColumns<MiConfigVO>[] = [
    {
      title: '机构ID',
      dataIndex: 'miId',
      width: 90,
      align: 'center',
      render: (_, r) => r.miId ?? '-', // 【§八#1】org 模块就绪后换机构名称
    },
    {
      title: '配置类型',
      dataIndex: 'configType',
      width: 140,
      ellipsis: true,
      render: (_, r) => r.configType || 'default',
    },
    {
      title: '参数名称',
      dataIndex: 'configName',
      width: 170,
      ellipsis: true,
      render: (_, r) => renderKeyName(r.configName), // §6.4 空名键占位
    },
    {
      title: '参数值',
      dataIndex: 'configValue',
      ellipsis: true,
      render: (_, r) =>
        r.configValue ? (
          r.configValue
        ) : (
          <Typography.Text type="secondary">（空）</Typography.Text>
        ),
    },
    {
      title: '备注',
      dataIndex: 'remark',
      width: 180,
      ellipsis: true,
      render: (_, r) => r.remark || '-',
    },
    {
      title: '更新时间',
      dataIndex: 'updateTime',
      width: 170,
      align: 'center',
      render: (_, r) => fmtFull(r.updateTime),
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
        {/* 筛选区：miId / configType（精确）/ configName（模糊）；「新增配置」已移至工具条 */}
        <div
          style={{ display: 'flex', gap: 8, marginBottom: 8, flexShrink: 0 }}
        >
          <InputNumber
            min={1}
            style={{ width: 130 }}
            placeholder="机构ID"
            value={miId}
            onChange={(v) => setMiId(v ?? undefined)}
            onPressEnter={doSearch}
          />
          <Input
            allowClear
            style={{ width: 170 }}
            placeholder="配置类型（精确）"
            value={configType}
            onChange={(e) => setConfigType(e.target.value)}
            onPressEnter={doSearch}
          />
          <Input
            allowClear
            style={{ width: 180 }}
            placeholder="参数名称（模糊）"
            value={configName}
            onChange={(e) => setConfigName(e.target.value)}
            onPressEnter={doSearch}
          />
          <Button type="primary" onClick={doSearch}>
            查询
          </Button>
          <Button onClick={doReset}>重置</Button>
        </div>

        {/* 工具条（对齐用户管理 .user-toolbar 外观；操作列动作收进此处） */}
        <div className="mi-config-toolbar">
          <span className="mi-config-toolbar__title">配置列表</span>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            title="新增配置"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          />
          <span className="mi-config-toolbar__divider" />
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
            danger
            icon={<DeleteOutlined />}
            title="删除（选中 1 项）"
            disabled={single == null}
            onClick={() => {
              if (single) removeConfig(single);
            }}
          />
          <Button
            type="text"
            icon={<ReloadOutlined />}
            title="刷新"
            onClick={() => actionRef.current?.reload()}
          />
          {selectedKeys.length > 0 && (
            <span className="mi-config-toolbar__selchip">
              已选 {selectedKeys.length} 项<a onClick={clearSelection}>清空</a>
            </span>
          )}
        </div>

        {/* ⑲表格填充区：--ubody-h 由本处写入，index.less 锁 min-height（满屏核心） */}
        <div
          ref={tableFillRef}
          className="mi-config-table-fill"
          style={tableFillStyle}
        >
          <FillTable
            pro
            rowKey={(r: MiConfigVO) => String(r.id)}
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
            scroll={{ x: 900 }} // 窄屏下限（列宽合计 750 + 参数值列余量）；y 由 FillTable 覆写
            pagination={false} // ★内置分页停用，分页由底部通栏条承担（自管 ref 驱动）
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无配置"
                >
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => {
                      setEditing(null);
                      setFormOpen(true);
                    }}
                  >
                    新增配置
                  </Button>
                </Empty>
              ),
            }}
            request={async () => {
              // ⑬任何重查（换页/筛选/刷新）清空选中
              clearSelection();
              try {
                // 页码唯一来源 = 自管 ref（不读 params——ProTable 内部分页已停用）
                const res = await getMiConfigPage({
                  page: pageRef.current,
                  size: pageSizeRef.current,
                  ...filterRef.current,
                });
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

      <MiConfigFormModal
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false);
          actionRef.current?.reload(); // 保持页码
        }}
      />
    </PageFill>
  );
}

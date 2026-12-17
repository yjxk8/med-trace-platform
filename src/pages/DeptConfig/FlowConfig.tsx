import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  App,
  Button,
  Col,
  Divider,
  Form,
  Input,
  Popconfirm,
  Row,
  Select,
  Table,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import DeptSelect from '@/components/DeptSelect';
import DraggableModal from '@/components/DraggableModal';
import TabPagination from '@/components/TabPagination';
import {
  type DeptConfigTreeNode,
  deleteFlowConfig,
  type FlowConfigItem,
  type FlowTypeDictItem,
  listFlowConfig,
  listFlowTypeDict,
  saveFlowConfig,
} from '@/services/org/deptConfig';
import {
  DEPT_TYPE_FLOW_MAP,
  FLOW_TYPE_LABELS,
  FLOW_TYPE_OPTIONS,
  hasPerm,
  PERM,
  STATUS_OPTIONS,
  STATUS_TEXT,
  TARGET_TYPE_OPTIONS,
  TARGET_TYPE_TEXT,
} from './constants';
import { useFillHeight } from './useFillHeight';
import './index.less';

const itemMb = { marginBottom: 8 } as const;

/** 分区标题(MiFormModal 同款 Divider 压扁写法) */
const Section = ({ title }: { title: string }) => (
  <Divider
    orientation="start"
    orientationMargin={0}
    style={{ margin: '6px 0 10px' }}
  >
    <span style={{ fontSize: 13, fontWeight: 600 }}>{title}</span>
  </Divider>
);

export default function FlowConfig({
  dept,
  bodyHeight,
}: {
  dept: DeptConfigTreeNode;
  bodyHeight?: number;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [list, setList] = useState<FlowConfigItem[]>([]);
  const [loading, setLoading] = useState(false);
  // ★接口返回全量数组 → 前端切片分页,底部通栏分页条钉卡底
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FlowConfigItem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [targetType, setTargetType] = useState<string>('dept');
  // ★二级编码字典:接口 12 当前占位(code=400)→ listFlowTypeDict 已静默降级为 []
  const [dictItems, setDictItems] = useState<FlowTypeDictItem[]>([]);

  // ★⑲表体定高测量契约(机构管理同构)
  const { ref: fillRef, fillStyle, bodyH } = useFillHeight();

  const load = useCallback(() => {
    setLoading(true);
    listFlowConfig(dept.id)
      .then((r) => setList(r ?? []))
      .catch((e) => message.error((e as Error).message))
      .finally(() => setLoading(false));
  }, [dept.id, message]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    listFlowTypeDict().then(setDictItems); // 占位期返回空 → 二级编码控件隐藏,flowTypeCodes=[]
  }, []);

  // 前端切片 + 页码越界回退(删除末页最后一条时)
  const pageRows = useMemo(
    () => list.slice((page - 1) * pageSize, page * pageSize),
    [list, page, pageSize],
  );
  useEffect(() => {
    const maxPage = Math.max(Math.ceil(list.length / pageSize), 1);
    if (page > maxPage) setPage(maxPage);
  }, [list, page, pageSize]);

  /** ★一级流向:静态表 + deptType 数字键过滤(deptType 6/2 集合相同) */
  const flowOptions = FLOW_TYPE_OPTIONS.filter((o) =>
    (DEPT_TYPE_FLOW_MAP[dept.deptType] ?? []).includes(o.value),
  );

  /** targetDeptName 可能 null(目标科室已删/外部系统)→ #id 兜底 */
  const renderTargetDept = (row: FlowConfigItem) =>
    row.targetDeptName ??
    (row.targetDeptId != null ? `#${row.targetDeptId}` : '-');

  const openModal = (row?: FlowConfigItem) => {
    setEditing(row ?? null);
    setTargetType(row?.targetType ?? 'dept');
    form.setFieldsValue(
      row
        ? {
            flowType: row.flowType,
            targetType: row.targetType,
            targetDeptId: row.targetDeptId,
            flowTypeCodes: row.flowTypeCodes ?? [],
            status: row.status ?? 1,
            remark: row.remark, // ★修复:编辑回填备注(原写死 undefined,备注一编辑就清空)
          }
        : {
            flowType: undefined,
            targetType: 'dept',
            targetDeptId: undefined,
            flowTypeCodes: [],
            status: 1,
            remark: undefined,
          },
    );
    setModalOpen(true);
  };

  const submit = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    setSubmitting(true);
    saveFlowConfig({
      ...values,
      // ★接口 12 占位期间二级编码一律传 []
      flowTypeCodes: dictItems.length ? (values.flowTypeCodes ?? []) : [],
      id: editing?.id,
      deptId: dept.id,
    })
      .then(() => {
        message.success(editing ? '修改成功' : '新增成功');
        setModalOpen(false);
        load();
      })
      .catch((e) => message.error((e as Error).message)) // 校验失败 code=400 中文文案,原样 toast
      .finally(() => setSubmitting(false));
  };

  return (
    // ★根节点显式像素高度(index.tsx 视口锚定下传)
    <div
      className="dc-tab-body"
      style={bodyHeight ? { height: bodyHeight } : undefined}
    >
      {/* 工具条:对齐机构管理(mi-toolbar)范式——图标+文字按钮 */}
      <div className="dc-toolbar">
        <span className="dc-toolbar__title">{dept.deptName} · 出入库关系</span>
        {hasPerm(PERM.FLOW) && (
          <>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => openModal()}
            >
              新增规则
            </Button>
            <span className="dc-toolbar__divider" />
          </>
        )}
        <Button
          type="text"
          icon={<ReloadOutlined />}
          title="刷新规则列表"
          onClick={load}
        >
          刷新
        </Button>
      </div>

      {/* ★表体填充区:--dc-ubody 钉底 + scroll.y 内滚 */}
      <div ref={fillRef} className="dc-table-fill" style={fillStyle}>
        <Table
          rowKey="id"
          loading={loading}
          size="middle"
          columns={
            [
              {
                title: '流程类型',
                dataIndex: 'flowType',
                width: 160,
                render: (v, row) =>
                  row.flowTypeLabel ?? FLOW_TYPE_LABELS[v] ?? v,
              },
              {
                title: '目标类型',
                dataIndex: 'targetType',
                width: 110,
                render: (v: string) => TARGET_TYPE_TEXT[v] ?? v,
              },
              {
                title: '目标科室',
                dataIndex: 'targetDeptName',
                ellipsis: true,
                render: (_v, row) => renderTargetDept(row),
              },
              {
                title: '二级编码',
                dataIndex: 'flowTypeLabels',
                ellipsis: true,
                render: (labels: string[] | undefined) =>
                  labels?.length ? labels.join('、') : '-',
              },
              {
                title: '状态',
                dataIndex: 'status',
                width: 80,
                // ★域对齐:DDL 1启用 2停用(原 v===0 判停用会把 status=2 误显为启用)
                render: (v) => STATUS_TEXT[v] ?? '启用',
              },
              {
                title: '备注',
                dataIndex: 'remark',
                ellipsis: true,
                render: (v) => v ?? '—', // ★新增列(需后端 VO 透出 remark)
              },
              hasPerm(PERM.FLOW)
                ? {
                    title: '操作',
                    width: 120,
                    render: (_: any, row: FlowConfigItem) => (
                      <>
                        <a onClick={() => openModal(row)}>编辑</a>
                        <Popconfirm
                          title="确定删除该规则？"
                          onConfirm={() =>
                            deleteFlowConfig(row.id)
                              .then(() => {
                                message.success('删除成功');
                                load();
                              })
                              .catch((e) => message.error((e as Error).message))
                          }
                        >
                          <a style={{ marginLeft: 12, color: '#ff4d4f' }}>
                            删除
                          </a>
                        </Popconfirm>
                      </>
                    ),
                  }
                : null,
            ].filter(Boolean) as any
          }
          dataSource={pageRows}
          pagination={false}
          scroll={{ y: bodyH }}
        />
      </div>

      {/* 底部通栏分页条:钉白卡底边(前端切片) */}
      <TabPagination
        current={page}
        pageSize={pageSize}
        total={list.length}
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
        title={editing ? '编辑规则' : '新增规则'}
        open={modalOpen}
        onOk={submit}
        confirmLoading={submitting}
        onCancel={() => setModalOpen(false)}
        width={720}
        centered
        destroyOnHidden
        styles={{
          body: {
            maxHeight: 'calc(100vh - 210px)',
            overflowY: 'auto',
            paddingTop: 4,
          },
        }}
      >
        <Form form={form} layout="vertical">
          <Section title="规则信息" />
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="flowType"
                label="流程类型"
                rules={[{ required: true, message: '请选择流程类型' }]}
                style={itemMb}
              >
                <Select
                  options={flowOptions as any}
                  placeholder="请选择"
                  disabled={!!editing}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="targetType"
                label="目标类型"
                rules={[{ required: true }]}
                style={itemMb}
              >
                <Select
                  options={TARGET_TYPE_OPTIONS}
                  onChange={(v) => {
                    setTargetType(v);
                    if (v !== 'dept')
                      form.setFieldValue('targetDeptId', undefined);
                  }}
                />
              </Form.Item>
            </Col>
            {targetType === 'dept' && (
              <Col span={12}>
                <Form.Item
                  name="targetDeptId"
                  label="目标科室"
                  rules={[{ required: true, message: '请选择目标科室' }]}
                  style={itemMb}
                >
                  <DeptSelect placeholder="搜索/选择目标科室" />
                </Form.Item>
              </Col>
            )}
            {dictItems.length > 0 && (
              <Col span={12}>
                <Form.Item
                  name="flowTypeCodes"
                  label="二级编码"
                  style={itemMb}
                  extra={
                    <span style={{ fontSize: 12 }}>选填,细粒度出入库类型</span>
                  }
                >
                  <Select
                    mode="multiple"
                    allowClear
                    options={dictItems.map((d) => ({
                      value: d.dictCode,
                      label: d.dictLabel,
                    }))}
                    placeholder="选填"
                  />
                </Form.Item>
              </Col>
            )}
            <Col span={12}>
              <Form.Item name="status" label="状态" style={itemMb}>
                {/* ★新增控件:status 域 1/2;否则"停用"只能改库,界面上无入口 */}
                <Select options={STATUS_OPTIONS} />
              </Form.Item>
            </Col>
          </Row>
          <Section title="备注" />
          <Form.Item name="remark" style={{ marginBottom: 4 }}>
            <Input.TextArea rows={2} maxLength={200} placeholder="选填" />
          </Form.Item>
        </Form>
      </DraggableModal>
    </div>
  );
}

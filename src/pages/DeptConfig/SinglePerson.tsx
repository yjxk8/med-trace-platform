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
  TimePicker,
} from 'antd';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { useCallback, useEffect, useMemo, useState } from 'react';
import DeptSelect from '@/components/DeptSelect';
import DraggableModal from '@/components/DraggableModal';
import TabPagination from '@/components/TabPagination';
import {
  type DeptConfigTreeNode,
  deleteSinglePerson,
  listSinglePersons,
  type SinglePersonItem,
  saveSinglePerson,
} from '@/services/org/deptConfig';
import {
  DEPT_TYPE_FLOW_MAP,
  FLOW_TYPE_LABELS,
  FLOW_TYPE_OPTIONS,
  hasPerm,
  PERM,
  STATUS_OPTIONS,
  STATUS_TEXT,
} from './constants';
import { useFillHeight } from './useFillHeight';
import './index.less';

dayjs.extend(customParseFormat); // ★dayjs(str,'HH:mm') 解析需要该插件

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

export default function SinglePerson({
  dept,
  bodyHeight,
}: {
  dept: DeptConfigTreeNode;
  bodyHeight?: number;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [list, setList] = useState<SinglePersonItem[]>([]);
  const [loading, setLoading] = useState(false);
  // ★无分页接口返回全量数组 → 前端切片分页,底部通栏分页条钉卡底
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SinglePersonItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // ★⑲表体定高测量契约(机构管理同构)
  const { ref: fillRef, fillStyle, bodyH } = useFillHeight();

  const pageRows = useMemo(
    () => list.slice((page - 1) * pageSize, page * pageSize),
    [list, page, pageSize],
  );
  // 删除末页最后一条 → 页码回退
  useEffect(() => {
    const maxPage = Math.max(Math.ceil(list.length / pageSize), 1);
    if (page > maxPage) setPage(maxPage);
  }, [list, page, pageSize]);

  const load = useCallback(() => {
    setLoading(true);
    listSinglePersons(dept.id)
      .then((r) => setList(r ?? []))
      .catch((e) => message.error((e as Error).message))
      .finally(() => setLoading(false));
  }, [dept.id, message]);

  useEffect(() => {
    load();
  }, [load]);

  /** "22:00" → dayjs(仅时分,用于 TimePicker 回显) */
  function dayjsTime(hhmm: string) {
    return dayjs(hhmm, 'HH:mm');
  }

  const openModal = (row?: SinglePersonItem) => {
    setEditing(row ?? null);
    form.setFieldsValue(
      row
        ? {
            // ★契约对齐:flow_type 空=对所有流向生效(表注释口径)
            flowType: row.flowType,
            targetDeptId: row.targetDeptId, // 空=不区分目标科室
            range:
              row.startTime && row.endTime
                ? [dayjsTime(row.startTime), dayjsTime(row.endTime)]
                : undefined,
            status: row.status ?? 1,
            remark: row.remark,
          }
        : {
            flowType: undefined,
            targetDeptId: undefined,
            range: undefined,
            status: 1,
            remark: undefined,
          },
    );
    setOpen(true);
  };

  const submit = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    // ★跨天合法(start>end);start==end 后端 400,原样 toast
    const startTime = values.range?.[0]?.format('HH:mm');
    const endTime = values.range?.[1]?.format('HH:mm');
    if (startTime && endTime && startTime === endTime) {
      message.error('生效时间与失效时间不能相同');
      return;
    }
    setSubmitting(true);
    saveSinglePerson({
      id: editing?.id ?? null,
      deptId: dept.id,
      // ★契约对齐(表无 target_type 列,空=不区分):两个维度均可空通配
      flowType: values.flowType ?? null,
      targetDeptId: values.targetDeptId ?? null,
      startTime,
      endTime,
      remark: values.remark,
      status: values.status ?? 1,
    })
      .then(() => {
        message.success(editing ? '修改成功' : '新增成功');
        setOpen(false);
        load();
      })
      .catch((e) => message.error((e as Error).message))
      .finally(() => setSubmitting(false));
  };

  const flowOptions = FLOW_TYPE_OPTIONS.filter((o) =>
    (DEPT_TYPE_FLOW_MAP[dept.deptType] ?? []).includes(o.value),
  );

  const renderTargetDept = (row: SinglePersonItem) =>
    row.targetDeptId != null
      ? ((row as any).targetDeptName ?? `#${row.targetDeptId}`)
      : '不区分'; // ★表契约:空=不区分目标科室

  return (
    // ★根节点显式像素高度(index.tsx 视口锚定下传)
    <div
      className="dc-tab-body"
      style={bodyHeight ? { height: bodyHeight } : undefined}
    >
      {/* 工具条:对齐机构管理(mi-toolbar)范式——图标+文字按钮 */}
      <div className="dc-toolbar">
        <span className="dc-toolbar__title">
          {dept.deptName} · 单人例外规则
        </span>
        {hasPerm(PERM.SINGLE) && (
          <>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => openModal()}
            >
              新增例外
            </Button>
            <span className="dc-toolbar__divider" />
          </>
        )}
        <Button
          type="text"
          icon={<ReloadOutlined />}
          title="刷新例外规则列表"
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
                render: (v) => (v ? (FLOW_TYPE_LABELS[v] ?? v) : '不区分'), // ★空=通配所有流向
              },
              {
                title: '目标科室',
                dataIndex: 'targetDeptId',
                render: (_v, row) => renderTargetDept(row),
              },
              {
                title: '生效时间',
                dataIndex: 'startTime',
                width: 110,
                render: (v) => v ?? '-',
              },
              {
                title: '失效时间',
                dataIndex: 'endTime',
                width: 110,
                render: (v) => v ?? '-',
              },
              {
                title: '状态',
                dataIndex: 'status',
                width: 80,
                // ★域对齐:DDL 1启用 2停用
                render: (v) => STATUS_TEXT[v] ?? '启用',
              },
              {
                title: '备注',
                dataIndex: 'remark',
                ellipsis: true,
                render: (v) => v ?? '—',
              },
              hasPerm(PERM.SINGLE)
                ? {
                    title: '操作',
                    width: 110,
                    render: (_: any, row: SinglePersonItem) => (
                      <>
                        <a onClick={() => openModal(row)}>编辑</a>
                        <Popconfirm
                          title="确定删除该例外规则？"
                          onConfirm={() =>
                            deleteSinglePerson(row.id)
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
        title={editing ? '编辑例外规则' : '新增例外规则'}
        open={open}
        onOk={submit}
        confirmLoading={submitting}
        onCancel={() => setOpen(false)}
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
        <div className="dc-bind-tip">
          例外规则对「{dept.deptName}」科室全员生效；流程类型/目标科室不选 =
          对所有流向/目标生效；时间支持跨天，如 22:00–06:00。
        </div>
        <Form form={form} layout="vertical">
          <Section title="规则信息" />
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="flowType"
                label="流程类型"
                style={itemMb}
                extra={
                  <span style={{ fontSize: 12 }}>
                    选填；不选=对所有流向生效
                  </span>
                }
              >
                {/* ★契约对齐:flow_type 空=不区分 → 由必填改为选填(allowClear) */}
                <Select
                  options={flowOptions as any}
                  placeholder="请选择（选填）"
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="status" label="状态" style={itemMb}>
                {/* ★域对齐:1启用 2停用 */}
                <Select options={STATUS_OPTIONS} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="targetDeptId"
                label="目标科室"
                style={itemMb}
                extra={
                  <span style={{ fontSize: 12 }}>
                    选填；不选=不区分目标科室
                  </span>
                }
              >
                {/* ★契约对齐(表无 target_type 列):删掉"目标类型"下拉,目标科室直接选填 */}
                <DeptSelect
                  placeholder="搜索/选择目标科室（选填）"
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item
                name="range"
                label="生效区间"
                rules={[{ required: true, message: '请选择生效区间' }]}
                style={itemMb}
                extra={
                  <span style={{ fontSize: 12 }}>
                    HH:mm；开始&gt;结束=跨天（如 22:00–06:00）；两者相同会被拒绝
                  </span>
                }
              >
                <TimePicker.RangePicker
                  format="HH:mm"
                  style={{ width: '100%' }}
                  minuteStep={5}
                />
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

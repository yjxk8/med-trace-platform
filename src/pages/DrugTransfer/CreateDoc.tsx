/**
 * 新建出入库单 —— 重设计版（对标参考稿「新建入库待办」弹窗）
 */
import {
  MinusCircleOutlined,
  PlusCircleOutlined,
  PlusOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import {
  App,
  AutoComplete,
  Button,
  Col,
  DatePicker,
  Drawer,
  Form,
  Input,
  InputNumber,
  Row,
  Segmented,
  Select,
  Space,
  Table,
  Tooltip,
} from 'antd';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDict } from '@/hooks/useDict';
import type { TransferDeptOption } from '@/services/org/dept';
import {
  createDrugTransfer,
  type DrugTransferDetail,
  updateDrugTransfer,
} from '@/services/txn/drugTransfer';
import { dash, FlowCard, IO_TYPE_DICT_CODE, IO_TYPE_LABELS } from './shared';

/** 药品联想候选 */
export interface DrugCandidate {
  drugCode: string;
  drugName: string;
  spec?: string;
  ioUnit?: string;
  quantity?: number | null;
  factor?: number;
  retailPrice?: number;
  batchNumber?: string;
  expiryDate?: string;
}

/** 明细草稿行 */
interface DraftItem {
  key: number;
  drugCode?: string;
  drugName?: string;
  spec?: string;
  count?: number | null;
  ioUnit?: string;
  quantity?: number | null;
  factor?: number;
  retailPrice?: number;
  retailAmount?: number;
  batchNumber?: string;
  expiryDate?: string;
}

function calcRetailAmount(
  quantity?: number | null,
  retailPrice?: number | null,
) {
  return Number(((quantity ?? 0) * (retailPrice ?? 0)).toFixed(4));
}

interface CreateDocDrawerProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  onUpdated?: () => void;
  deptOptions: { label: string; value: string }[];
  transferDeptOptions: TransferDeptOption[];
  currentDept?: TransferDeptOption | null;
  currentUser?: { name?: string | null; account?: string | null } | null;
  initial?: DrugTransferDetail | null;
  searchDrugs?: (keyword: string) => Promise<DrugCandidate[]> | DrugCandidate[];
  operatorName?: string;
}

export default function CreateDocDrawer({
  open,
  onClose,
  onCreated,
  onUpdated,
  deptOptions,
  transferDeptOptions,
  currentDept,
  currentUser,
  initial,
  searchDrugs,
  operatorName,
}: CreateDocDrawerProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm();

  // ★出入库类型字典（YN0.2.14，走 useDict 公共缓存/Redis，失败降级 IO_TYPE_LABELS）
  const { batchTranslate } = useDict();
  const [ioTypeMap, setIoTypeMap] = useState<Record<string, string>>({});
  useEffect(() => {
    batchTranslate(IO_TYPE_DICT_CODE)
      .then((res) => {
        if (res && Object.keys(res).length > 0) {
          setIoTypeMap(res);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const seqRef = useRef(1);
  const nextKey = () => seqRef.current++;
  const [items, setItems] = useState<DraftItem[]>([]);
  const [itemsDirty, setItemsDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [optMap, setOptMap] = useState<
    Record<number, { loading: boolean; list: DrugCandidate[] }>
  >({});
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const searchVersionRef = useRef<Map<number, number>>(new Map());

  const direction = Form.useWatch('ioDirection', form) as number | undefined;
  const selectedIoType = Form.useWatch('ioType', form) as string | undefined;
  const supplierName = Form.useWatch('supplierName', form) as
    | string
    | undefined;
  const inCode = Form.useWatch('inPharmacyCode', form) as string | undefined;
  const outCode = Form.useWatch('outPharmacyCode', form) as string | undefined;
  const currentDeptType = Number(currentDept?.deptType);
  const fixedShipper = currentDeptType === 51 || currentDeptType === 52;
  const purchaseInbound =
    selectedIoType === '1001' || selectedIoType === 'PURCHASE_IN';
  const currentDeptOption = useMemo(
    () =>
      currentDept
        ? {
            label: `${currentDept.deptName}（${currentDept.deptCode}）`,
            value: currentDept.deptCode,
            deptCode: currentDept.deptCode,
            deptId: currentDept.deptId,
            deptName: currentDept.deptName,
            deptType: currentDept.deptType,
          }
        : null,
    [currentDept],
  );
  const allTransferDeptOptions = useMemo(() => {
    if (
      currentDeptOption &&
      !transferDeptOptions.some((o) => o.value === currentDeptOption.value)
    ) {
      return [...transferDeptOptions, currentDeptOption];
    }
    return transferDeptOptions;
  }, [currentDeptOption, transferDeptOptions]);
  const receiverTypes = currentDeptType === 51 ? [51, 52] : [51, 52, 7];
  const receiverOptions =
    purchaseInbound && currentDeptOption
      ? [currentDeptOption]
      : allTransferDeptOptions.filter(
          (o) =>
            receiverTypes.includes(o.deptType) &&
            o.value !== currentDept?.deptCode,
        );
  const shipperOptions = fixedShipper
    ? allTransferDeptOptions.filter((o) => o.value === currentDept?.deptCode)
    : allTransferDeptOptions;
  const executionDeptOptions =
    currentDept && !deptOptions.some((o) => o.value === currentDept.deptCode)
      ? [
          ...deptOptions,
          {
            label: `${currentDept.deptName}（${currentDept.deptCode}）`,
            value: currentDept.deptCode,
          },
        ]
      : deptOptions;
  const nameOf = (code?: string) =>
    allTransferDeptOptions.find((o) => o.value === code)?.label;

  const ioTypeOptions = useMemo(() => {
    const merged = { ...IO_TYPE_LABELS, ...ioTypeMap };
    const prefix = direction === 0 ? '2' : direction === 1 ? '1' : undefined;
    return Object.entries(merged)
      .filter(([code]) => (!prefix ? true : code.startsWith(prefix)))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([value, label]) => ({
        value,
        label: `${label} (${value})`,
      }));
  }, [direction, ioTypeMap]);

  useEffect(() => {
    if (!open) return;
    seqRef.current = 1;
    setOptMap({});
    setItemsDirty(false);
    searchVersionRef.current.clear();
    form.resetFields();
    if (initial) {
      form.setFieldsValue({
        ioDirection: initial.ioDirection ?? 1,
        ioType: initial.ioType ? String(initial.ioType) : undefined,
        deptCode: initial.deptCode,
        operatorNo: initial.operatorNo,
        operatorName: initial.operatorName,
        inPharmacyCode: initial.inPharmacyCode,
        outPharmacyCode: initial.outPharmacyCode,
        supplierName: initial.supplierName,
      });
      setItems(
        (initial.details ?? []).map((item) => ({
          key: nextKey(),
          drugCode: item.drugCode,
          drugName: item.drugName,
          count: item.count,
          ioUnit: item.ioUnit,
          quantity: item.quantity,
          factor: item.factor ?? 1,
          retailPrice: item.retailPrice,
          retailAmount:
            item.retailAmount ??
            calcRetailAmount(item.quantity, item.retailPrice),
          batchNumber: item.batchNumber,
          expiryDate: item.expiryDate,
        })),
      );
    } else {
      setItems([{ key: nextKey(), factor: 1 }]);
      form.setFieldsValue({
        ioDirection: 1,
      });
    }
    return () => {
      timersRef.current.forEach((t) => {
        clearTimeout(t);
      });
      timersRef.current.clear();
      searchVersionRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, initial, open]);

  // 当前科室/登录人可能在抽屉打开后才加载完成，只更新锁定字段，不重置已录入明细。
  useEffect(() => {
    if (!open) return;
    if (!initial) {
      form.setFieldsValue({
        deptCode: currentDept?.deptCode,
        operatorNo: currentUser?.account ?? undefined,
        operatorName:
          currentUser?.name ??
          currentUser?.account ??
          operatorName ??
          undefined,
      });
    }
    if (purchaseInbound) {
      form.setFieldsValue({
        inPharmacyCode: currentDept?.deptCode,
        outPharmacyCode: undefined,
      });
    } else if (fixedShipper) {
      form.setFieldValue('outPharmacyCode', currentDept?.deptCode);
    }
    if (
      !purchaseInbound &&
      (currentDeptType === 51 || currentDeptType === 52)
    ) {
      const receiverCode = form.getFieldValue('inPharmacyCode') as
        | string
        | undefined;
      const receiver = allTransferDeptOptions.find(
        (option) => option.value === receiverCode,
      );
      const allowedTypes = currentDeptType === 51 ? [51, 52] : [51, 52, 7];
      if (
        receiverCode &&
        (receiverCode === currentDept?.deptCode ||
          !receiver ||
          !allowedTypes.includes(receiver.deptType))
      ) {
        form.setFieldValue('inPharmacyCode', undefined);
      }
    }
  }, [
    allTransferDeptOptions,
    currentDept?.deptCode,
    currentDeptType,
    currentUser?.account,
    currentUser?.name,
    fixedShipper,
    form,
    initial,
    open,
    operatorName,
    purchaseInbound,
  ]);

  const patchRow = (key: number, patch: Partial<DraftItem>) => {
    setItemsDirty(true);
    setItems((prev) =>
      prev.map((r) => (r.key === key ? { ...r, ...patch } : r)),
    );
  };

  const insertAfter = (index: number) => {
    setItemsDirty(true);
    setItems((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, { key: nextKey(), factor: 1 });
      return next;
    });
  };

  const removeRow = (key: number) => {
    setItemsDirty(true);
    setItems((prev) => prev.filter((r) => r.key !== key));
  };

  const handleDrugSearch = (key: number, kw: string) => {
    const t = timersRef.current.get(key);
    if (t) clearTimeout(t);
    const version = (searchVersionRef.current.get(key) ?? 0) + 1;
    searchVersionRef.current.set(key, version);
    if (!searchDrugs || !kw.trim()) {
      setOptMap((m) => ({ ...m, [key]: { loading: false, list: [] } }));
      return;
    }
    setOptMap((m) => ({
      ...m,
      [key]: { loading: true, list: m[key]?.list ?? [] },
    }));
    timersRef.current.set(
      key,
      setTimeout(() => {
        Promise.resolve(searchDrugs(kw.trim()))
          .then((list) => {
            if (searchVersionRef.current.get(key) !== version) return;
            setOptMap((m) => ({
              ...m,
              [key]: { loading: false, list: list ?? [] },
            }));
          })
          .catch(() => {
            if (searchVersionRef.current.get(key) !== version) return;
            setOptMap((m) => ({
              ...m,
              [key]: { loading: false, list: [] },
            }));
          });
      }, 250),
    );
  };

  const handleDrugSelect = (key: number, o: DrugCandidate) => {
    setItemsDirty(true);
    setItems((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const factor = o.factor ?? 1;
        const quantity = row.count == null ? row.quantity : row.count * factor;
        return {
          ...row,
          drugCode: o.drugCode,
          drugName: o.drugName,
          spec: o.spec,
          ioUnit: o.ioUnit,
          factor,
          quantity,
          retailPrice: o.retailPrice,
          retailAmount: calcRetailAmount(quantity, o.retailPrice),
          ...(o.batchNumber ? { batchNumber: o.batchNumber } : {}),
          ...(o.expiryDate ? { expiryDate: o.expiryDate } : {}),
        };
      }),
    );
  };

  const swapParties = () => {
    if (fixedShipper) return;
    const { inPharmacyCode, outPharmacyCode } = form.getFieldsValue([
      'inPharmacyCode',
      'outPharmacyCode',
    ]);
    form.setFieldsValue({
      inPharmacyCode: outPharmacyCode,
      outPharmacyCode: inPharmacyCode,
    });
  };

  const filledRows = items.filter(
    (r) => (r.drugName ?? '').trim() || r.drugCode,
  );
  const totalQty = filledRows.reduce((s, r) => s + (r.count ?? 0), 0);

  const handleSubmit = async () => {
    let head: Record<string, unknown>;
    try {
      head = await form.validateFields();
    } catch {
      return;
    }
    if (!filledRows.length && !initial) {
      message.warning('请至少填写一种药品');
      return;
    }
    const bad = filledRows.find((r) => !r.count || r.count <= 0);
    if (bad) {
      message.warning(
        `「${(bad.drugName ?? '未命名药品').trim()}」请填写大于 0 的数量`,
      );
      return;
    }
    if (head.inPharmacyCode === head.outPharmacyCode) {
      message.warning('发货方与收货方不能相同');
      return;
    }
    const ioType = String(head.ioType ?? '').trim();
    if (!ioType) {
      message.warning('请选择出入库类型');
      return;
    }
    if (
      (head.ioDirection === 1 && !ioType.startsWith('1')) ||
      (head.ioDirection === 0 && !ioType.startsWith('2'))
    ) {
      message.warning('出入库类型与单据方向不一致');
      return;
    }
    const invalidIdentity = filledRows.find((r) => !r.drugCode);
    if (invalidIdentity) {
      message.warning('请选择药品字典中的药品');
      return;
    }
    const missingBatchOrExpiry = filledRows.find(
      (r) => !(r.batchNumber ?? '').trim() || !r.expiryDate,
    );
    if (missingBatchOrExpiry) {
      message.warning(
        `「${(missingBatchOrExpiry.drugName ?? '未命名药品').trim()}」请填写批次号和有效期`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const itemPayload = filledRows.map((r) => {
        const quantity = r.quantity ?? (r.count as number) * (r.factor ?? 1);
        return {
          drugCode: r.drugCode,
          drugName: (r.drugName ?? '').trim(),
          count: r.count as number,
          ioUnit: r.ioUnit,
          quantity,
          factor: r.factor ?? 1,
          retailPrice: r.retailPrice,
          retailAmount: calcRetailAmount(quantity, r.retailPrice),
          batchNumber: r.batchNumber,
          expiryDate: r.expiryDate,
        };
      });
      const payload: Record<string, unknown> = {
        ...head,
        ioType,
        operatorName: String(head.operatorName ?? '').trim() || undefined,
      };
      if (!initial || itemsDirty) {
        payload.items = itemPayload;
      }
      if (initial?.id) {
        await updateDrugTransfer({ ...payload, id: initial.id });
        message.success('修改成功');
        onUpdated?.();
      } else {
        await createDrugTransfer(payload);
        message.success('创建成功');
        onCreated();
      }
      onClose();
    } catch {
      // 请求拦截器已统一提示
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      title={
        initial
          ? direction === 0
            ? '编辑出库单'
            : '编辑入库单'
          : direction === 0
            ? '新建出库单'
            : '新建入库单'
      }
      width={920}
      open={open}
      onClose={onClose}
      maskClosable={false}
      footer={
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span style={{ color: '#8c8c8c', fontSize: 13 }}>
            已填 {filledRows.length} 种药品 · 数量合计 {totalQty}
          </span>
          <Space>
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" loading={submitting} onClick={handleSubmit}>
              {initial ? '确认修改' : '确认创建'}
            </Button>
          </Space>
        </div>
      }
    >
      <Form form={form} layout="vertical">
        <Form.Item name="operatorNo" hidden>
          <Input />
        </Form.Item>
        <Row gutter={16}>
          <Col flex="1 1 0">
            <Form.Item
              name="ioDirection"
              label="单据方向"
              rules={[{ required: true, message: '请选择方向' }]}
            >
              <Segmented
                block
                options={[
                  { label: '入库', value: 1 },
                  { label: '出库', value: 0 },
                ]}
                onChange={(val) => {
                  const nextDir = Number(val);
                  const curType = String(form.getFieldValue('ioType') ?? '');
                  if (
                    curType &&
                    ((nextDir === 1 && !curType.startsWith('1')) ||
                      (nextDir === 0 && !curType.startsWith('2')))
                  ) {
                    form.setFieldValue('ioType', undefined);
                  }
                }}
              />
            </Form.Item>
          </Col>
          <Col flex="1 1 0">
            <Form.Item
              name="ioType"
              label="出入库类型"
              rules={[{ required: true, message: '请选择出入库类型' }]}
            >
              <Select
                showSearch
                allowClear
                placeholder={
                  direction === 0 ? '请选择出库类型' : '请选择入库类型'
                }
                optionFilterProp="label"
                options={ioTypeOptions}
              />
            </Form.Item>
          </Col>
          <Col flex="1 1 0">
            <Form.Item name="deptCode" label="执行科室">
              <Select
                placeholder="当前登录科室"
                showSearch
                optionFilterProp="label"
                options={executionDeptOptions}
                disabled
              />
            </Form.Item>
          </Col>
          <Col flex="1 1 0">
            <Form.Item name="operatorName" label="操作人">
              <Input placeholder="当前登录人" disabled />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={10}>
            {purchaseInbound ? (
              <Form.Item
                name="supplierName"
                label={<span style={{ color: '#d46b08' }}>供货商 / SPD</span>}
                rules={[{ required: true, message: '请填写供货商或 SPD' }]}
              >
                <Input placeholder="手填供货商或 SPD 名称" allowClear />
              </Form.Item>
            ) : (
              <Form.Item
                name="outPharmacyCode"
                label={
                  <span style={{ color: '#d46b08' }}>
                    {fixedShipper
                      ? '发货方（当前登录科室）'
                      : '发货方（出库库房）'}
                  </span>
                }
                rules={[{ required: true, message: '请选择发货方' }]}
              >
                <Select
                  placeholder={fixedShipper ? '当前登录科室' : '请选择发货库房'}
                  showSearch
                  optionFilterProp="label"
                  options={shipperOptions}
                  disabled={fixedShipper}
                />
              </Form.Item>
            )}
          </Col>
          {!fixedShipper && !purchaseInbound && (
            <Col span={4} style={{ textAlign: 'center', paddingTop: 30 }}>
              <Tooltip title="交换发货方 / 收货方（调拨反向录入时一键对调）">
                <Button icon={<SwapOutlined />} onClick={swapParties} />
              </Tooltip>
            </Col>
          )}
          <Col span={10}>
            <Form.Item
              name="inPharmacyCode"
              label={
                <span style={{ color: '#0958d9' }}>收货方（入库库房）</span>
              }
              rules={[{ required: true, message: '请选择收货方' }]}
            >
              <Select
                placeholder="请选择收货库房"
                showSearch
                optionFilterProp="label"
                options={receiverOptions}
                disabled={purchaseInbound}
              />
            </Form.Item>
          </Col>
        </Row>
      </Form>

      <FlowCard
        outName={purchaseInbound ? supplierName : nameOf(outCode)}
        inName={nameOf(inCode)}
      />

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          margin: '4px 0 10px',
        }}
      >
        <div
          style={{
            width: 4,
            height: 15,
            borderRadius: 2,
            background: '#1677ff',
          }}
        />
        <span style={{ fontSize: 15, fontWeight: 600 }}>药品列表</span>
        <span style={{ fontSize: 12, color: '#8c8c8c' }}>
          {searchDrugs
            ? '支持名称/拼音联想，选中自动带出规格、单位'
            : '输入药品名称（联想数据源接入后自动带出规格、单位）'}
        </span>
      </div>

      <Table<DraftItem>
        size="middle"
        rowKey="key"
        tableLayout="fixed"
        pagination={false}
        dataSource={items}
        scroll={{ x: 1340 }}
        footer={() => (
          <Button
            type="dashed"
            block
            icon={<PlusOutlined />}
            onClick={() => insertAfter(items.length - 1)}
          >
            添加药品
          </Button>
        )}
        columns={[
          {
            title: '#',
            width: 44,
            align: 'center',
            render: (_: unknown, __: DraftItem, idx: number) => idx + 1,
          },
          {
            title: '药品名称',
            dataIndex: 'drugName',
            width: 280,
            render: (_: unknown, r: DraftItem) => (
              <AutoComplete
                style={{ width: 256, minWidth: 0 }}
                value={r.drugName}
                placeholder={
                  searchDrugs ? '名称/拼音检索，如 sftn' : '输入药品名称'
                }
                filterOption={false}
                popupMatchSelectWidth={420}
                notFoundContent={
                  searchDrugs
                    ? optMap[r.key]?.loading
                      ? '检索中…'
                      : '无匹配药品'
                    : null
                }
                options={(optMap[r.key]?.list ?? []).map((o) => ({
                  value: o.drugName,
                  raw: o,
                  label: (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 12,
                        maxWidth: 420,
                      }}
                    >
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {o.drugName}
                      </span>
                      <span
                        style={{
                          color: '#8c8c8c',
                          fontSize: 12,
                          flexShrink: 0,
                        }}
                      >
                        {dash(o.spec)}
                      </span>
                    </div>
                  ),
                }))}
                onSearch={(kw: string) => handleDrugSearch(r.key, kw)}
                onSelect={(_v: string, opt: unknown) => {
                  const raw = (opt as { raw?: DrugCandidate }).raw;
                  if (raw) handleDrugSelect(r.key, raw);
                }}
                onChange={(v: string) => {
                  if (r.drugCode && v !== r.drugName) {
                    patchRow(r.key, {
                      drugCode: undefined,
                      drugName: v,
                      spec: undefined,
                      ioUnit: undefined,
                      quantity: undefined,
                      factor: 1,
                      retailPrice: undefined,
                      retailAmount: 0,
                      batchNumber: undefined,
                      expiryDate: undefined,
                    });
                    return;
                  }
                  patchRow(r.key, { drugName: v });
                }}
              />
            ),
          },
          {
            title: '规格',
            dataIndex: 'spec',
            width: 120,
            render: (_: unknown, r: DraftItem) => (
              <Input
                value={r.spec}
                placeholder="自动带出，可改"
                onChange={(e) => patchRow(r.key, { spec: e.target.value })}
              />
            ),
          },
          {
            title: '数量',
            dataIndex: 'count',
            width: 100,
            align: 'right',
            render: (_: unknown, r: DraftItem) => (
              <InputNumber
                style={{ width: '100%' }}
                min={1}
                precision={0}
                placeholder="0"
                value={r.count ?? undefined}
                onChange={(v) =>
                  patchRow(r.key, {
                    count: v,
                    quantity: v == null ? v : v * (r.factor ?? 1),
                    retailAmount: calcRetailAmount(
                      v == null ? v : v * (r.factor ?? 1),
                      r.retailPrice,
                    ),
                  })
                }
              />
            ),
          },
          {
            title: '系数',
            dataIndex: 'factor',
            width: 82,
            align: 'right',
            render: (_: unknown, r: DraftItem) => (
              <InputNumber
                style={{ width: '100%' }}
                min={1}
                precision={0}
                value={r.factor ?? 1}
                onChange={(v) =>
                  patchRow(r.key, {
                    factor: v ?? 1,
                    quantity: r.count == null ? r.quantity : r.count * (v ?? 1),
                    retailAmount: calcRetailAmount(
                      r.count == null ? r.quantity : r.count * (v ?? 1),
                      r.retailPrice,
                    ),
                  })
                }
              />
            ),
          },
          {
            title: '零售价',
            dataIndex: 'retailPrice',
            width: 100,
            align: 'right',
            render: (_: unknown, r: DraftItem) => (
              <InputNumber
                style={{ width: '100%' }}
                min={0}
                precision={4}
                value={r.retailPrice}
                onChange={(v) =>
                  patchRow(r.key, {
                    retailPrice: v ?? undefined,
                    retailAmount: calcRetailAmount(r.quantity, v),
                  })
                }
              />
            ),
          },
          {
            title: '零售金额',
            dataIndex: 'retailAmount',
            width: 110,
            align: 'right',
            render: (_: unknown, r: DraftItem) => (
              <InputNumber
                style={{ width: '100%' }}
                precision={2}
                value={r.retailAmount}
                disabled
              />
            ),
          },
          {
            title: '基本数量',
            dataIndex: 'quantity',
            width: 100,
            align: 'right',
            render: (_: unknown, r: DraftItem) => (
              <InputNumber
                style={{ width: '100%' }}
                min={0}
                precision={0}
                value={r.quantity ?? undefined}
                disabled
              />
            ),
          },
          {
            title: '单位',
            dataIndex: 'ioUnit',
            width: 84,
            render: (_: unknown, r: DraftItem) => (
              <Input
                value={r.ioUnit}
                placeholder="自动带出"
                onChange={(e) => patchRow(r.key, { ioUnit: e.target.value })}
              />
            ),
          },
          {
            title: '批次号',
            dataIndex: 'batchNumber',
            width: 118,
            render: (_: unknown, r: DraftItem) => (
              <Input
                value={r.batchNumber}
                placeholder="无批次填 -"
                onChange={(e) =>
                  patchRow(r.key, { batchNumber: e.target.value })
                }
              />
            ),
          },
          {
            title: '有效期',
            dataIndex: 'expiryDate',
            width: 136,
            render: (_: unknown, r: DraftItem) => (
              <DatePicker
                style={{ width: '100%' }}
                value={r.expiryDate ? dayjs(r.expiryDate) : undefined}
                onChange={(d: Dayjs | null) =>
                  patchRow(r.key, { expiryDate: d?.format('YYYY-MM-DD') })
                }
              />
            ),
          },
          {
            title: '操作',
            key: 'ops',
            width: 84,
            align: 'center',
            render: (_: unknown, r: DraftItem, idx: number) => (
              <Space size={0}>
                <Tooltip title="在此行下方插入一行">
                  <Button
                    type="text"
                    size="small"
                    icon={
                      <PlusCircleOutlined
                        style={{ color: '#1677ff', fontSize: 18 }}
                      />
                    }
                    onClick={() => insertAfter(idx)}
                  />
                </Tooltip>
                <Tooltip title="删除本行">
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<MinusCircleOutlined style={{ fontSize: 18 }} />}
                    onClick={() => removeRow(r.key)}
                  />
                </Tooltip>
              </Space>
            ),
          },
        ]}
      />
    </Drawer>
  );
}

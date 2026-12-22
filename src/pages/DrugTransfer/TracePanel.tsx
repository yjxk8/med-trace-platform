/**
 * 单据追溯码面板（详情抽屉内嵌）
 * 前置约束（文档 §6.4）：
 * ① 生成码：单据须有明细且未生成过 → 已生成则隐藏按钮（4708 兜底）
 * ② 验收：★须先生成码，未生成时不渲染验收按钮（后端未生成码会静默跳过流转）
 * ③ 码状态 6/7 为终态：不允许再流转
 *
 * ⚠️ 租户铁律（§5.1-1）：miId 由服务层注入，本组件不出现 miId / getMiId / getOrgId
 * ⚠️ 错误处理（§6.5-4）：业务错误 HTTP 500 + {code,message}，拦截器已统一 toast
 *    → catch 里只做「刷新 / 隐藏按钮 / 高亮字段」等副作用，禁止再 message.error（双弹）
 */
import { QrcodeOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import {
  App,
  Button,
  Empty,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DrugTransferDetail } from '@/services/txn/drugTransfer';
import {
  type CheckLogItem,
  generateTraceCodes,
  listChecks,
  pageTraceCodes,
  TRACE_STATUS_MAP,
  type TraceCodeItem,
} from '@/services/txn/drugTransferTrace';
import CheckModal from './CheckModal';
import TraceTimelineDrawer from './TraceTimelineDrawer';

const mono: React.CSSProperties = {
  fontFamily: 'Consolas, Monaco, monospace',
  fontSize: 12,
  letterSpacing: 0.5,
};

export default function TracePanel({
  detail,
  onRefresh,
}: {
  detail: DrugTransferDetail;
  onRefresh: () => void;
}) {
  const { message } = App.useApp();
  const [codes, setCodes] = useState<TraceCodeItem[]>([]);
  const [codesTotal, setCodesTotal] = useState(0);
  const [checks, setChecks] = useState<CheckLogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [timelineCode, setTimelineCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [firstPage, checkList] = await Promise.all([
        pageTraceCodes({ inoutNo: detail.inoutNo, size: 500 }),
        listChecks(detail.inoutNo),
      ]);
      const allCodes = [...(firstPage.records ?? [])];
      const total = firstPage.total ?? allCodes.length;
      const pageCount = Math.ceil(total / 500);
      for (let current = 2; current <= pageCount; current += 1) {
        const nextPage = await pageTraceCodes({
          inoutNo: detail.inoutNo,
          page: current,
          size: 500,
        });
        allCodes.push(...(nextPage.records ?? []));
      }
      setCodes(allCodes);
      setCodesTotal(total);
      setChecks(checkList ?? []);
    } catch {
      // 拦截器已 toast，此处仅降级为空列表
      setCodes([]);
      setCodesTotal(0);
      setChecks([]);
    } finally {
      setLoading(false);
    }
  }, [detail.inoutNo]);

  useEffect(() => {
    void load();
  }, [load]);

  const expectedCodes = (detail.details ?? []).reduce(
    (sum, item) => sum + (item.quantity ?? 0),
    0,
  );
  const hasCodes = codesTotal > 0;
  const hasAllCodes = expectedCodes > 0 && codesTotal === expectedCodes;
  const checkCompleted = checks.length >= 2;

  /** 按状态汇总，用于顶部概览 */
  const summary = useMemo(() => {
    const m = new Map<number, number>();
    codes.forEach((c) => {
      m.set(c.codeStatus, (m.get(c.codeStatus) ?? 0) + 1);
    });
    return [...m.entries()];
  }, [codes]);

  /**
   * 生成追溯码：服务层注入 miId，页面只传业务参数
   * 4708 重复生成 / 4703 状态冲突 → 拦截器已 toast 后端原文，此处只刷新
   */
  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const r = await generateTraceCodes({ inoutNo: detail.inoutNo });
      message.success(r?.message ?? `已生成 ${r?.count ?? 0} 个追溯码`);
      await load();
      onRefresh(); // 主表状态可能变化，刷新详情
    } catch (e) {
      const code = (e as any)?.response?.data?.code ?? (e as any)?.code;
      if (code === 4708 || code === 4703) {
        await load(); // 副作用：刷新后隐藏生成按钮 / 同步最新状态
      }
      // 其余错误：拦截器已统一 toast，不再重复弹
    } finally {
      setGenerating(false);
    }
  };

  const columns: ColumnsType<TraceCodeItem> = [
    {
      title: '追溯码',
      dataIndex: 'traceCode',
      width: 210,
      render: (_, r) => (
        <Tooltip title={r.traceCode}>
          <span style={mono}>{r.traceCode}</span>
        </Tooltip>
      ),
    },
    { title: '药品名称', dataIndex: 'drugName', ellipsis: true, width: 150 },
    { title: '批次号', dataIndex: 'batchNumber', width: 110, ellipsis: true },
    { title: '有效期', dataIndex: 'expiryDate', width: 110 },
    {
      title: '状态',
      dataIndex: 'codeStatus',
      width: 110,
      render: (_, r) => {
        const it = TRACE_STATUS_MAP[r.codeStatus];
        return it ? <Tag color={it.color}>{it.label}</Tag> : r.codeStatus;
      },
    },
    {
      title: '临床使用',
      dataIndex: 'used',
      width: 90,
      render: (_, r) =>
        r.used ? (
          <Tag color="green">已使用</Tag>
        ) : (
          <span style={{ color: '#bfbfbf' }}>—</span>
        ),
    },
    {
      title: '操作',
      key: 'ops',
      width: 88,
      render: (_, r) => (
        <Button
          type="link"
          size="small"
          onClick={() => setTimelineCode(r.traceCode)}
        >
          轨迹
        </Button>
      ),
    },
  ];

  return (
    <div>
      {/* 概览条：码总数 + 各状态分布 + 主操作 */}
      <Space wrap size={[8, 8]} style={{ marginBottom: 12 }}>
        <Typography.Text strong>
          共 {codesTotal} 个码（应有 {expectedCodes} 个）
        </Typography.Text>
        {summary.map(([st, n]) => (
          <Tag key={st} color={TRACE_STATUS_MAP[st]?.color}>
            {TRACE_STATUS_MAP[st]?.label ?? st} × {n}
          </Tag>
        ))}
        <Space style={{ marginLeft: 'auto' }}>
          {!hasCodes ? (
            <Button
              type="primary"
              icon={<QrcodeOutlined />}
              loading={generating}
              onClick={handleGenerate}
            >
              生成追溯码
            </Button>
          ) : hasAllCodes && !checkCompleted ? (
            <Button
              icon={<SafetyCertificateOutlined />}
              onClick={() => setCheckOpen(true)}
            >
              {checks.length === 0 ? '首次确认验收' : '由另一人复核'}
            </Button>
          ) : checkCompleted ? (
            <Tag color="green">双人验收完成</Tag>
          ) : (
            <Tag color="red">追溯码不完整，暂不能验收</Tag>
          )}
        </Space>
      </Space>

      <Table<TraceCodeItem>
        size="small"
        rowKey="id"
        loading={loading}
        pagination={false}
        dataSource={codes}
        columns={columns}
        scroll={{ x: 860 }}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="尚未生成追溯码"
            />
          ),
        }}
      />

      <CheckModal
        open={checkOpen}
        onClose={() => setCheckOpen(false)}
        inoutNo={detail.inoutNo}
        completed={checkCompleted}
        onSuccess={() => {
          void load();
          onRefresh();
        }}
      />
      <TraceTimelineDrawer
        traceCode={timelineCode}
        onClose={() => setTimelineCode(null)}
      />
    </div>
  );
}

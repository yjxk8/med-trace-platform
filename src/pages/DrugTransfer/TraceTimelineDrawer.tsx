/** 追溯码流转轨迹（时间线）：详情面板 / 追溯码管理页 共用 */
import { Drawer, Empty, Spin, Tag, Timeline, Typography } from 'antd';
import { useEffect, useState } from 'react';
import {
  getTraceTimeline,
  TRACE_BIZ_TYPE,
  TRACE_OPERATE_TYPE,
  TRACE_STATUS_MAP,
  type TraceTimelineItem,
} from '@/services/txn/drugTransferTrace';

export default function TraceTimelineDrawer({
  traceCode,
  onClose,
}: {
  traceCode?: string | null;
  onClose: () => void;
}) {
  const [list, setList] = useState<TraceTimelineItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!traceCode) return;
    setLoading(true);
    getTraceTimeline(traceCode)
      .then((r) => setList(r ?? []))
      .catch(() => setList([]))
      .finally(() => setLoading(false));
  }, [traceCode]);

  return (
    <Drawer
      width={560}
      open={!!traceCode}
      onClose={onClose}
      title={`流转轨迹 ${traceCode ?? ''}`}
    >
      <Spin spinning={loading}>
        {!list.length ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无流转记录"
          />
        ) : (
          <Timeline
            items={list.map((t) => ({
              children: (
                <div style={{ paddingBottom: 4 }}>
                  <div
                    style={{
                      display: 'flex',
                      gap: 6,
                      alignItems: 'center',
                      flexWrap: 'wrap',
                    }}
                  >
                    <Tag color="blue">
                      {TRACE_OPERATE_TYPE[t.operateType ?? -1] ?? t.operateType}
                    </Tag>
                    <span style={{ fontSize: 12, color: '#8c8c8c' }}>
                      {TRACE_BIZ_TYPE[t.bizType ?? -1] ?? t.bizType}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>
                    {t.fromCodeStatus != null && (
                      <Tag color={TRACE_STATUS_MAP[t.fromCodeStatus]?.color}>
                        {TRACE_STATUS_MAP[t.fromCodeStatus]?.label ??
                          t.fromCodeStatus}
                      </Tag>
                    )}
                    {t.fromCodeStatus != null && (
                      <span style={{ color: '#8c8c8c' }}>→</span>
                    )}
                    {t.toCodeStatus != null && (
                      <Tag color={TRACE_STATUS_MAP[t.toCodeStatus]?.color}>
                        {TRACE_STATUS_MAP[t.toCodeStatus]?.label ??
                          t.toCodeStatus}
                      </Tag>
                    )}
                  </div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t.operateName ?? '-'}（{t.operateNo ?? '-'}） ·{' '}
                    {t.operateTime ?? '-'}
                    {t.remark ? ` · ${t.remark}` : ''}
                  </Typography.Text>
                </div>
              ),
            }))}
          />
        )}
      </Spin>
    </Drawer>
  );
}

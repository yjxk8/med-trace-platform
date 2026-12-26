/**
 * 出入库统计四指标卡片（样式与「药品库存」页 StatsCards 完全一致）
 * 结构：彩色圆角图标块 + 大数字 + 灰色标题（含口径 tooltip）
 *
 * 隔离原则：stats 失败只影响卡片区（内联 Alert + 重试），不影响表格、不弹全局错误
 */
import {
  CalendarOutlined,
  ExportOutlined,
  ImportOutlined,
  QuestionCircleOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { Alert, Button, Tooltip } from 'antd';
import { useEffect, useState } from 'react';
import { getTransferStats } from '@/services/txn/drugTransfer';

const nf = new Intl.NumberFormat('zh-CN');

/** ⚠️ 字段名以后端 StatsVO 实际返回为准，联调时对一次 */
interface StatsVO {
  todayIn?: number;
  todayOut?: number;
  pending?: number;
  monthCount?: number;
}

interface Props {
  /** 刷新计数器：每次提交查询 / 重置 / 新建 / 编辑 / 删除后 +1，强制重拉 */
  refreshKey: number;
  /** 当前工作科室编码；传入后按科室统计 */
  deptCode?: string | null;
}

export default function StatsCards({ refreshKey, deptCode }: Props) {
  const [data, setData] = useState<StatsVO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadFlag, setReloadFlag] = useState(0);

  useEffect(() => {
    let cancelled = false; // 竞态守卫：连续刷新时丢弃过期响应
    setError(null);
    setLoading(true);
    getTransferStats(deptCode ? { deptCode } : undefined)
      .then((res) => {
        if (!cancelled) setData(res as unknown as StatsVO);
      })
      .catch((e) => {
        if (cancelled) return;
        setData(null);
        setError((e as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey, reloadFlag, deptCode]);

  if (error) {
    return (
      <Alert
        type="error"
        showIcon
        style={{ flexShrink: 0 }}
        message="出入库统计加载失败"
        description={error}
        action={
          <Button
            size="small"
            danger
            onClick={() => setReloadFlag((n) => n + 1)}
          >
            重试
          </Button>
        }
      />
    );
  }

  const scopeLabel = deptCode ? `当前科室（${deptCode}）` : '全机构';

  const items: {
    title: string;
    value?: number;
    tip: string;
    icon: React.ReactNode;
    bg: string;
    warn?: boolean;
  }[] = [
    {
      title: '今日入库',
      value: data?.todayIn,
      tip: `${scopeLabel}今日（服务端自然日）创建的入库方向单据数`,
      icon: <ImportOutlined />,
      bg: '#1677ff',
    },
    {
      title: '今日出库',
      value: data?.todayOut,
      tip: `${scopeLabel}今日（服务端自然日）创建的出库方向单据数`,
      icon: <ExportOutlined />,
      bg: '#16a34a',
    },
    {
      title: '待验收',
      value: data?.pending,
      tip: `${scopeLabel}单据状态 = 待验收（inout_status=2）的单据数；需先生成追溯码才能验收`,
      icon: <SafetyCertificateOutlined />,
      bg: '#fa8c16',
      warn: true,
    },
    {
      title: '本月单据',
      value: data?.monthCount,
      tip: `${scopeLabel}本月（服务端自然月）创建的出入库单据总数，含入库与出库`,
      icon: <CalendarOutlined />,
      bg: '#722ed1',
    },
  ];

  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', flexShrink: 0 }}>
      {items.map((it) => (
        <div
          key={it.title}
          style={{
            flex: '1 1 220px',
            minWidth: 220,
            background: '#fff',
            borderRadius: 8,
            padding: '12px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 8,
              background: it.bg,
              color: '#fff',
              fontSize: 20,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {it.icon}
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 20,
                fontWeight: 600,
                lineHeight: 1.2,
                color: it.warn && (it.value ?? 0) > 0 ? '#d46b08' : undefined,
              }}
            >
              {loading ? '--' : nf.format(it.value ?? 0)}
            </div>
            <div
              style={{ color: '#8c8c8c', fontSize: 13, whiteSpace: 'nowrap' }}
            >
              {it.title}
              <Tooltip title={it.tip}>
                <QuestionCircleOutlined
                  style={{ marginLeft: 4, fontSize: 11, color: '#c0c0c0' }}
                />
              </Tooltip>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * 出入库模块共享渲染：通用函数复用 drugStock 模块沉淀（单一来源，勿复制）
 * 本模块新增：方向/状态/打印徽标渲染、YN0.2.14 字典常量与兜底对照表
 */
import { DoubleRightOutlined } from '@ant-design/icons';
import { Tag, Tooltip } from 'antd';

import {
  dash,
  expiryFlag,
  fmtDate,
  fmtFull,
  renderBatch,
  renderExpiry,
  truncateText,
} from '../drugStock/shared';

export {
  dash,
  expiryFlag,
  fmtDate,
  fmtFull,
  renderBatch,
  renderExpiry,
  truncateText,
};

/** 出入库类型字典编码（对齐药品模块 dictCodes.ts，走公共层/Redis 缓存） */
export const IO_TYPE_DICT_CODE = 'YN0.2.14';

/** 出入库类型兜底对照表（Redis 未命中/降级时使用；业务表只存 value/code） */
export const IO_TYPE_LABELS: Record<string, string> = {
  '1001': '购买入库',
  '1002': '返库入库',
  '1003': '跨院调拨入',
  '1004': '正常入库',
  '1005': '处方退药',
  '1006': '调拨入库',
  '1007': '科研退库',
  '1008': '三级备用退',
  '1009': '领药入库',
  '1010': '备用入库',
  '1011': '还药入库',
  '1012': '药箱入库',
  '1013': '撤销入库',
  '2001': '退货出库',
  '2002': '发放出库',
  '2003': '跨院调拨出',
  '2004': '破损出库',
  '2005': '药房退库',
  '2006': '处方出库',
  '2007': '调拨出库',
  '2008': '科研出库',
  '2009': '三级备用出',
  '2010': '撤销备用',
  '2011': '领药退库',
  '2012': '取药出库',
  '2013': '药箱出库',
  '2014': '药箱撤销',
  '2015': '药箱取药',
};

export interface IoTypeOption {
  label: string;
  value: string;
}

export const IO_TYPE_FALLBACK_OPTIONS: IoTypeOption[] = Object.entries(
  IO_TYPE_LABELS,
).map(([value, label]) => ({
  value,
  label: `${label} (${value})`,
}));

/** 方向：入库=蓝 / 出库=橙 */
export function renderDirection(v?: number | null) {
  if (Number(v) === 1) return <Tag color="blue">入库</Tag>;
  if (Number(v) === 0) return <Tag color="orange">出库</Tag>;
  return dash(v == null ? v : String(v));
}

/** 单据状态 */
export function renderDocStatus(v?: number | null) {
  if (Number(v) === 1) return <Tag color="orange">暂存</Tag>;
  if (Number(v) === 2) return <Tag color="green">待验收</Tag>;
  if (Number(v) === 3) return <Tag color="green">已验收</Tag>;
  if (Number(v) === 4) return <Tag color="blue">已打印</Tag>;
  if (Number(v) === 9) return <Tag color="red">已作废</Tag>;
  return dash(v == null ? v : String(v));
}

/** 打印徽标 */
export function renderPrintBadge(
  printStatus?: number | null,
  printCount?: number | null,
) {
  if (Number(printStatus) !== 2) return null;
  return <Tag>已打印{printCount ? ` ×${printCount}` : ''}</Tag>;
}

/** 库房流向单元格 */
export function renderCounterparty(
  ioDirection: number | undefined,
  inName?: string | null,
  outName?: string | null,
) {
  const isIn = ioDirection === 1;
  const name = isIn ? inName : outName;
  return (
    <Tooltip title={`收 ${dash(inName)} · 发 ${dash(outName)}`}>
      <span style={{ cursor: 'default' }}>{dash(name)}</span>
    </Tooltip>
  );
}

/** HIS 扩展单-单据状态 */
export function renderExtendStatus(v?: string | null) {
  if (v === '0') return <Tag color="orange">待办</Tag>;
  if (v === '1') return <Tag color="green">已办</Tag>;
  return dash(v);
}

/** HIS 扩展单-验收状态 */
export function renderCheckStatus(v?: number | null) {
  const map: Record<number, { label: string; color: string }> = {
    0: { label: '待处理', color: 'orange' },
    1: { label: '已处理', color: 'green' },
    2: { label: '验收失败', color: 'red' },
    3: { label: '待认证', color: 'blue' },
  };
  const it = v != null ? map[v] : undefined;
  return it ? (
    <Tag color={it.color}>{it.label}</Tag>
  ) : (
    dash(v == null ? null : String(v))
  );
}

/** HIS 扩展单-方向 */
export function renderExtendOperation(v?: string | null) {
  if (v === '入库') return <Tag color="blue">入库</Tag>;
  if (v === '出库') return <Tag color="orange">出库</Tag>;
  return dash(v);
}

export const DIRECTIONS = [
  { label: '入库', value: 1 },
  { label: '出库', value: 0 },
];

/**
 * 流向对照卡：左=出库方（发货）→ 右=入库方（收货）
 */
export function FlowCard({
  outName,
  inName,
}: {
  outName?: string | null;
  inName?: string | null;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'stretch',
        borderRadius: 8,
        overflow: 'hidden',
        border: '1px solid #f0f0f0',
        marginBottom: 16,
      }}
    >
      <div
        style={{
          flex: 1,
          padding: '12px 16px',
          textAlign: 'center',
          background: '#fff7e6',
        }}
      >
        <Tag color="orange" style={{ marginBottom: 4 }}>
          出库
        </Tag>
        <div
          style={{
            fontSize: 16,
            fontWeight: 600,
            lineHeight: '22px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={outName ?? ''}
        >
          {dash(outName)}
        </div>
        <div style={{ fontSize: 12, color: '#8c8c8c' }}>发货方（出库库房）</div>
      </div>
      <div
        style={{
          width: 110,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#fafafa',
        }}
      >
        <DoubleRightOutlined style={{ fontSize: 22, color: '#1677ff' }} />
        <span style={{ fontSize: 12, color: '#8c8c8c', marginTop: 2 }}>
          药品流向
        </span>
      </div>
      <div
        style={{
          flex: 1,
          padding: '12px 16px',
          textAlign: 'center',
          background: '#e6f4ff',
        }}
      >
        <Tag color="blue" style={{ marginBottom: 4 }}>
          入库
        </Tag>
        <div
          style={{
            fontSize: 16,
            fontWeight: 600,
            lineHeight: '22px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={inName ?? ''}
        >
          {dash(inName)}
        </div>
        <div style={{ fontSize: 12, color: '#8c8c8c' }}>收货方（入库库房）</div>
      </div>
    </div>
  );
}

export const renderStatus = renderDocStatus;

export function renderFlowCard({
  outPharmacyName,
  inPharmacyName,
}: {
  outPharmacyName?: string | null;
  inPharmacyName?: string | null;
}) {
  return <FlowCard outName={outPharmacyName} inName={inPharmacyName} />;
}

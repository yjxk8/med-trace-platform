/**
 * 统一底部通栏分页条(对齐用户管理页终版形态:总数居左 + small 分页 + 条数切换 + 跳页)
 * ★2026-12-12 从 pages/DeptConfig 迁移为全局共享并升级:
 * - 补 showQuickJumper 跳页(用户管理/字典管理同款);DeptConfig 三 Tab 用法零变化
 * - unit 参数(默认 '条'):库存页传 "组" 显示「共 N 组」
 * - 布局契约:父容器 flex column,本组件 flexShrink:0 → 结构性钉白卡底边;
 *   配合页面⑲表体定高契约(--ubody-h)保证行数不足时仍贴底
 */
import { Pagination } from 'antd';

type Props = {
  current: number;
  pageSize: number;
  total: number;
  onChange: (page: number, pageSize: number) => void;
  /** 弹窗内窄列表可关掉每页条数切换 */
  showSizeChanger?: boolean;
  /** 数量单位文案(默认 '条';库存页传 '组') */
  unit?: string;
};

export default function TabPagination({
  current,
  pageSize,
  total,
  onChange,
  showSizeChanger = true,
  unit = '条',
}: Props) {
  return (
    <div
      style={{
        flexShrink: 0,
        marginTop: 8,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <span style={{ color: 'rgba(0,0,0,0.45)' }}>
        共 {total} {unit}
      </span>
      <Pagination
        size="small"
        current={current}
        pageSize={pageSize}
        total={total}
        showSizeChanger={showSizeChanger}
        showQuickJumper
        pageSizeOptions={[10, 20, 50]}
        onChange={onChange}
      />
    </div>
  );
}

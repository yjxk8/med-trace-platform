// 三 Tab 统一底部通栏分页条(样式同字典管理右栏:共 N 条 + small 分页)
import { Pagination } from 'antd';

type Props = {
  current: number;
  pageSize: number;
  total: number;
  onChange: (page: number, pageSize: number) => void;
  /** 弹窗内窄列表可关掉每页条数切换 */
  showSizeChanger?: boolean;
};

export default function TabPagination({
  current,
  pageSize,
  total,
  onChange,
  showSizeChanger = true,
}: Props) {
  return (
    <div
      style={{
        flexShrink: 0,
        paddingTop: 8,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <span style={{ color: 'rgba(0,0,0,0.45)' }}>共 {total} 条</span>
      <Pagination
        size="small"
        current={current}
        pageSize={pageSize}
        total={total}
        showSizeChanger={showSizeChanger}
        pageSizeOptions={[10, 20, 50]}
        onChange={onChange}
      />
    </div>
  );
}

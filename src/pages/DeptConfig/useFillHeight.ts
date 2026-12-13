import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';

/** 表头扣减常数:表头≈47+缓冲。表底被裁→调大;表底与分页条见缝→调小 */
export const TABLE_CHROME = 52;

/**
 * 表体定高测量:实测填充区高度 → 写入 --dc-ubody(less 给 .ant-table-body 补
 * min-height,行少也撑满),并返回 scroll.y(行多时表体内部滚动,表头固定)。
 * 依赖:上层 Tabs 已有显式像素高度(index.tsx 视口锚定),本 hook 只管自己这一层。
 */
export function useFillHeight() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [bodyH, setBodyH] = useState(360);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const calc = () => {
      const byParent = el.clientHeight - TABLE_CHROME;
      const byViewport = window.innerHeight - 190;
      setBodyH(Math.max(200, Math.min(byParent, byViewport)));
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
  const fillStyle = {
    flex: 1,
    minHeight: 0,
    position: 'relative',
    overflow: 'hidden',
    '--dc-ubody': `${bodyH}px`,
  } as CSSProperties;
  return { ref, fillStyle, bodyH };
}

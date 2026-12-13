// src/pages/DeptConfig/index.tsx
// 满屏契约(终版:像素显式锚定,不依赖 Tabs 内部 CSS 高度链):
// ★视口锚定算出"Tab 内容区"像素高度(右栏顶边→视口底,减去实测 Tabs 导航条占高),
//   作为 bodyHeight 传给三个 Tab,显式写在 Tab 根节点内联样式上——免疫 less/antd 断链
// ★本版修复:tabsRef 不能挂在 antd <Tabs> 上——antd Tabs 的 ref 不是 DOM 元素
//   (转发的是组件内部对象),querySelector 直接抛 TypeError → ErrorBoundary 白屏
//   (日志:tabsRef.current?.querySelector is not a function)。
//   改为普通 <div ref={tabsRef}> 包裹 Tabs,在 div 上查 .ant-tabs-nav,必为真 DOM
// ★destroyInactiveTabPane → destroyOnHidden(antd v5 新 API,消弃用警告)
// 其余不变:方案A树+搜索、机构切换重查、普通用户单科室自动选中、showSider 声明前置(TDZ)

import { ApartmentOutlined, SearchOutlined } from '@ant-design/icons';
import { useModel } from '@umijs/max';
import { Empty, Input, Spin, Tabs, Tag, Tree } from 'antd';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import PageFill from '@/components/PageFill';
import {
  type DeptConfigTreeNode,
  getDeptConfigTree,
} from '@/services/org/deptConfig';
import { useOrgId } from '@/utils/orgContext';
import { DEPT_TYPE_TAG } from './constants';
import FlowConfig from './FlowConfig';
import SinglePerson from './SinglePerson';
import UserAssign from './UserAssign';
import './index.less';

/** Tabs 底边到视口的预留间距(仅链异常时的回退口径):页面出滚动条→调大;底部留缝→调小 */
const BOTTOM_GAP = 16;
/** Tabs 导航条占高估算值(含下边距),仅首帧兜底,挂载后实测覆盖 */
const TAB_CHROME_EST = 58;

/** 叶子节点 = 无子节点;只有叶子才能进行科室配置管理(需求3) */
function isLeaf(n: DeptConfigTreeNode): boolean {
  return !n.children?.length;
}

/** 命中片段高亮 */
function highlight(name: string, kw: string): React.ReactNode {
  if (!kw || !name) return name;
  const idx = name.toLowerCase().indexOf(kw.toLowerCase());
  if (idx < 0) return name;
  return (
    <>
      {name.slice(0, idx)}
      <span className="dc-hit">{name.slice(idx, idx + kw.length)}</span>
      {name.slice(idx + kw.length)}
    </>
  );
}

/** 节点标题:非叶子=纯名称;叶子=绿点+名称+类型标签(停用叶子灰显、无绿点) */
function renderTitle(n: DeptConfigTreeNode, kw: string) {
  const leaf = isLeaf(n);
  const ok = n.deptStatus === 1;
  const t = leaf && ok ? DEPT_TYPE_TAG[n.deptType] : undefined;
  return (
    <span className="dc-tree-title">
      {leaf && ok && <span className="dc-leaf-dot" />}
      <span className={leaf && !ok ? 'dc-tree-title__disabled' : ''}>
        {highlight(n.deptName, kw)}
      </span>
      {t && <Tag color={t.color}>{t.text}</Tag>}
    </span>
  );
}

/** 搜索过滤:保留"自身命中或有后代命中"的节点,其余剪掉 */
function filterTree(
  nodes: DeptConfigTreeNode[],
  kw: string,
): DeptConfigTreeNode[] {
  if (!kw) return nodes;
  const walk = (n: DeptConfigTreeNode): DeptConfigTreeNode | null => {
    const kids = (n.children ?? [])
      .map(walk)
      .filter((x): x is DeptConfigTreeNode => x !== null);
    const self = n.deptName?.toLowerCase().includes(kw.toLowerCase());
    return self || kids.length ? { ...n, children: kids } : null;
  };
  return nodes.map(walk).filter((x): x is DeptConfigTreeNode => x !== null);
}

function countNodes(nodes: DeptConfigTreeNode[]): number {
  return nodes.reduce((s, n) => s + 1 + countNodes(n.children ?? []), 0);
}

export default function DeptConfig() {
  const { initialState } = useModel('@@initialState');
  const isAdmin = !!initialState?.perm?.isAdmin;
  const orgId = useOrgId();

  const [tree, setTree] = useState<DeptConfigTreeNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<React.Key[]>([]);
  const [selected, setSelected] = useState<DeptConfigTreeNode | null>(null);
  const [activeTab, setActiveTab] = useState('user');

  // ★视口锚定:量右栏顶边 → Tabs 区域总高
  const rightRef = useRef<HTMLDivElement | null>(null);
  const [tabsH, setTabsH] = useState<number | undefined>(undefined);

  // ★Tabs 导航条实测占高:ref 挂在包裹 Tabs 的普通 div 上(真 DOM),
  //   ★不能挂 antd <Tabs> 本身——其 ref 非 DOM 元素,querySelector 会抛 TypeError
  const tabsWrapRef = useRef<HTMLDivElement | null>(null);
  const [tabChrome, setTabChrome] = useState(TAB_CHROME_EST);

  // ★左栏显隐:声明必须位于所有使用点之前(TDZ:const 先用后声明整页崩溃)
  const showSider = isAdmin || tree.length > 1;

  // 加载科室树;机构切换(orgId 变化)重查并清选中(旧科室属于原机构)
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setSelected(null);
    setKeyword('');
    // 机构由登录态+X-Org-Id 决定(前端不传);后端已按角色返回对应树
    getDeptConfigTree()
      .then((t) => alive && setTree(t ?? []))
      .catch((e) =>
        console.error('[deptConfig] 树加载失败:', (e as Error).message),
      )
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [orgId]);

  // 顶边会因页签条/面包屑/侧栏折叠而变,布局稳定后校准:
  // 首帧立即算 + RO 观察右栏及其父容器 + window resize + 300ms 兜底
  useEffect(() => {
    const el = rightRef.current;
    if (!el) return;
    const calc = () => {
      const top = el.getBoundingClientRect().top;
      const h = Math.round(window.innerHeight - top - BOTTOM_GAP);
      if (h > 0) setTabsH(Math.max(360, h));
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    window.addEventListener('resize', calc);
    const timer = window.setTimeout(calc, 300);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', calc);
      clearTimeout(timer);
    };
  }, [selected, showSider]); // 选中态/左栏显隐会改变布局,重测

  // Tabs 挂载后实测导航条高度(布局 effect:绘制前完成,估算值不会闪现)
  useLayoutEffect(() => {
    if (!selected) return;
    // ★tabsWrapRef 是普通 div,querySelector 恒可用(修复点)
    const nav = tabsWrapRef.current?.querySelector(
      '.ant-tabs-nav',
    ) as HTMLElement | null;
    if (!nav) return;
    const cs = window.getComputedStyle(nav);
    const h =
      nav.getBoundingClientRect().height + parseFloat(cs.marginBottom || '0');
    if (h > 0) setTabChrome(Math.round(h));
  }, [selected, tabsH]);

  // ★Tab 内容区显式像素高度 = Tabs 区域总高 − 导航条实测占高
  const tabBodyH =
    tabsH == null ? undefined : Math.max(200, Math.round(tabsH - tabChrome));

  const filtered = useMemo(
    () => filterTree(tree, keyword.trim()),
    [tree, keyword],
  );

  // 展开策略:搜索→展开全部命中路径;默认→展开前两级
  useEffect(() => {
    const keys: React.Key[] = [];
    if (keyword.trim()) {
      const walk = (nodes: DeptConfigTreeNode[]) =>
        nodes.forEach((n) => {
          if (n.children?.length) {
            keys.push(n.id);
            walk(n.children);
          }
        });
      walk(filtered);
    } else {
      const walk = (nodes: DeptConfigTreeNode[], depth: number) =>
        nodes.forEach((n) => {
          if (depth < 2 && n.children?.length) {
            keys.push(n.id);
            walk(n.children, depth + 1);
          }
        });
      walk(tree, 0);
    }
    setExpandedKeys(keys);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, filtered, keyword]);

  // 需求2:树仅 1 个叶子节点(普通用户/单科室机构)→ 自动选中直接配置
  useEffect(() => {
    if (!selected && tree.length === 1 && isLeaf(tree[0])) {
      setSelected(tree[0]);
    }
  }, [tree, selected]);

  const treeData = useMemo(
    () =>
      filtered.map(function walk(n): any {
        return {
          key: n.id,
          title: renderTitle(n, keyword.trim()),
          children: n.children?.length ? n.children.map(walk) : undefined,
          raw: n,
        };
      }),
    [filtered, keyword],
  );

  /** 标题点击分流:非叶子=展开/收起;叶子=选中(停用叶子忽略) */
  const handleSelect = (_keys: React.Key[], info: { node: any }) => {
    const raw = info.node.raw as DeptConfigTreeNode | undefined;
    if (!raw) return;
    if (!isLeaf(raw)) {
      setExpandedKeys((prev) =>
        prev.includes(raw.id)
          ? prev.filter((k) => k !== raw.id)
          : [...prev, raw.id],
      );
      return;
    }
    if (raw.deptStatus !== 1) return;
    setSelected(raw);
  };

  const hitCount = keyword.trim() ? countNodes(filtered) : 0;

  return (
    <PageFill>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          background: '#fff',
          borderRadius: 8,
          padding: '12px 16px',
          display: 'flex',
          gap: 12,
          overflow: 'hidden',
        }}
      >
        {/* 左栏:科室树(方案A;普通用户单科室不渲染,需求2) */}
        {showSider && (
          <div
            style={{
              width: 300,
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
              borderRight: '1px solid #f0f0f0',
              paddingRight: 12,
            }}
          >
            <div className="dc-left__title">
              <ApartmentOutlined /> 科室列表
            </div>
            <div className="dc-search">
              <Input
                allowClear
                prefix={<SearchOutlined style={{ color: '#bfbfbf' }} />}
                placeholder="搜索科室名称"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>
            <div className="dc-left__count">
              {keyword.trim()
                ? `匹配 ${hitCount} 个科室`
                : '● 绿点 = 可配置科室；上级仅用于展开'}
            </div>
            <div className="dc-left__tree">
              {loading ? (
                <Spin style={{ display: 'block', margin: '40px auto' }} />
              ) : treeData.length ? (
                <Tree
                  blockNode
                  treeData={treeData}
                  expandedKeys={expandedKeys}
                  onExpand={(keys) => setExpandedKeys(keys)}
                  onSelect={handleSelect}
                  selectedKeys={selected ? [selected.id] : []}
                />
              ) : (
                <Empty
                  description={keyword.trim() ? '无匹配科室' : '暂无科室'}
                  style={{ marginTop: 40 }}
                />
              )}
            </div>
          </div>
        )}

        {/* 右栏:量顶边锚点(本身不设高,由 PageFill 链拉伸) */}
        <div
          ref={rightRef}
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
          }}
        >
          {selected ? (
            // ★普通 div 包裹 Tabs:ref 挂 div(真 DOM);Tabs 已测导航条占高后,
            //   Tabs 区域总高 = 导航条(实测) + tabBodyH(显式像素) = tabsH,精确填满无空白
            <div
              ref={tabsWrapRef}
              style={{
                ...(tabsH != null
                  ? { height: tabsH } // 已测得:像素定高,免疫外层链波动
                  : { flex: 1 }), // 首帧未测:先拉伸占位
                minWidth: 0,
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <Tabs
                className="dc-tabs"
                activeKey={activeTab}
                onChange={setActiveTab}
                destroyOnHidden
                items={[
                  {
                    key: 'user',
                    label: '人员配置',
                    children: (
                      <UserAssign dept={selected} bodyHeight={tabBodyH} />
                    ),
                  },
                  {
                    key: 'flow',
                    label: '出入库关系',
                    children: (
                      <FlowConfig dept={selected} bodyHeight={tabBodyH} />
                    ),
                  },
                  {
                    key: 'single',
                    label: '单人例外',
                    children: (
                      <SinglePerson dept={selected} bodyHeight={tabBodyH} />
                    ),
                  },
                ]}
              />
            </div>
          ) : (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Empty
                description={
                  loading
                    ? '加载中...'
                    : tree.length === 0
                      ? isAdmin
                        ? '暂无科室'
                        : '您尚未分配科室，请联系管理员'
                      : '请选择左侧带绿点的科室进行配置'
                }
              />
            </div>
          )}
        </div>
      </div>
    </PageFill>
  );
}

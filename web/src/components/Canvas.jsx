import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  MiniMap,
  MarkerType,
  useNodesState,
  useEdgesState,
  ReactFlowProvider,
} from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import {
  ArrowsClockwise,
  CornersOut,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Sparkle,
  UploadSimple,
  WarningCircle,
} from '@phosphor-icons/react';
import ImageNode, { PendingNodeMemo } from './ImageNode.jsx';
import { useStore } from '../store.js';
import { nodeImage } from '../api.js';

const NODE_W = 236;
const NODE_H = 216;
// 适配画布时给顶部浮岛、底部命令栏留出的边距（像素）。
// 不用 React Flow 自带的 fitView：它的 padding 在这个版本里对不对称边距的解释不可靠。
const INSETS = { top: 96, right: 48, bottom: 190, left: 48 };
// 窄屏：命令栏更高、画布控制簇挪到了左上角品牌浮岛下面，边距跟着变
const INSETS_NARROW = { top: 124, right: 24, bottom: 200, left: 24 };

function fitNodes(rf, nodes, { duration = 700, maxZoom = 1 } = {}) {
  const real = nodes.filter((n) => n.type === 'image' && n.position);
  if (!real.length) return;
  // 卡片尺寸固定，直接用位置 + 常量算包围盒：
  // 首次适配时节点可能还没被测量，用 measured 会拿到 0 而不生效。
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of real) {
    const w = n.measured?.width || NODE_W;
    const h = n.measured?.height || NODE_H;
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + w);
    maxY = Math.max(maxY, n.position.y + h);
  }
  const bw = maxX - minX;
  const bh = maxY - minY;
  if (!bw || !bh) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const ins = w < 1024 ? INSETS_NARROW : INSETS;
  const availW = Math.max(240, w - ins.left - ins.right);
  const availH = Math.max(240, h - ins.top - ins.bottom);
  const zoom = Math.min(maxZoom, availW / bw, availH / bh);
  const x = ins.left + (availW - bw * zoom) / 2 - minX * zoom;
  const y = ins.top + (availH - bh * zoom) / 2 - minY * zoom;
  rf.setViewport({ x, y, zoom }, { duration });
}
/**
 * 首次适配要等 React Flow 内部 store 真正拿到节点：
 * 树是异步到的，setNodes 触发的重渲染还没提交时，rf.getNodes() 仍是空数组，
 * 直接适配会静默失败（手动点「适应画布」时节点早已就位，所以那条路一直正常）。
 * 这里逐帧重试，节点就位后一次性吸附，不做动画。
 */
function fitWhenReady(rf, attempt = 0) {
  if (!rf) return;
  const nodes = rf.getNodes();
  if (!nodes.some((n) => n.type === 'image' && n.position)) {
    if (attempt < 45) requestAnimationFrame(() => fitWhenReady(rf, attempt + 1));
    return;
  }
  fitNodes(rf, nodes, { duration: 0 });
}

const nodeTypes = { image: ImageNode, pending: PendingNodeMemo };

const posKey = (pid) => `studio.pos.${pid}`;
function readPositions(pid) {
  if (!pid) return {};
  try {
    return JSON.parse(localStorage.getItem(posKey(pid)) || '{}') || {};
  } catch {
    return {};
  }
}
function writePositions(pid, map) {
  if (!pid) return;
  try {
    localStorage.setItem(posKey(pid), JSON.stringify(map));
  } catch {
    /* 忽略 */
  }
}

function computeLayout(items) {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: 'LR', nodesep: 30, ranksep: 92, marginx: 40, marginy: 40 });
  g.setDefaultEdgeLabel(() => ({}));
  items.forEach((n) => g.setNode(n.id, { width: NODE_W, height: NODE_H }));
  items.forEach((n) => {
    if (n.parentId && items.some((x) => x.id === n.parentId)) g.setEdge(n.parentId, n.id);
  });
  dagre.layout(g);
  const pos = {};
  items.forEach((n) => {
    const p = g.node(n.id);
    if (p) pos[n.id] = { x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 };
  });
  return pos;
}

/** 选中节点到根的路径边，用于高亮 */
function pathEdgeIds(tree, selectedId) {
  const byId = new Map(tree.map((n) => [n.id, n]));
  const ids = new Set();
  let cur = byId.get(selectedId);
  while (cur?.parentId) {
    ids.add(`${cur.parentId}->${cur.id}`);
    cur = byId.get(cur.parentId);
  }
  return ids;
}

function CanvasInner() {
  const tree = useStore((s) => s.tree);
  const pending = useStore((s) => s.pending);
  const treeError = useStore((s) => s.treeError);
  const selectedId = useStore((s) => s.selectedId);
  const inspectorOpen = useStore((s) => s.inspectorOpen);
  const projectId = useStore((s) => s.projectId);
  const projects = useStore((s) => s.projects);
  const relayoutNonce = useStore((s) => s.relayoutNonce);
  const select = useStore((s) => s.select);
  const branchFrom = useStore((s) => s.branchFrom);
  const deleteNode = useStore((s) => s.deleteNode);
  const addRefFromFiles = useStore((s) => s.addRefFromFiles);
  const focusPrompt = useStore((s) => s.focusPrompt);
  const setToast = useStore((s) => s.setToast);

  // 注意：不能用 useReactFlow()——它每次渲染都返回新对象，
  // 放进 effect 依赖会形成「适配镜头 → 重渲染 → 再适配」的死循环。
  const rfRef = useRef(null);
  const treeRef = useRef(tree);
  treeRef.current = tree;

  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [dropping, setDropping] = useState(false);

  const knownIds = useRef(new Set());
  // 用户自己拖拽 / 缩放 / 平移过镜头后，就不再替他自动适配
  const userMoved = useRef(false);
  const projectRef = useRef(projectId);
  const lastLen = useRef(0);
  const fitPending = useRef(false);
  const project = projects.find((p) => p.id === projectId);

  const download = useCallback(
    (node) => {
      const a = document.createElement('a');
      a.href = nodeImage(projectId, node.id);
      a.download = `${node.id}.${(node.file || '').split('.').pop() || 'png'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    },
    [projectId],
  );

  const askDelete = useCallback(
    (node) => {
      if (window.confirm(`从时间树移除节点 ${node.id}？磁盘文件会保留，不影响其它分支。`)) deleteNode(node);
    },
    [deleteNode],
  );

  // ---- 节点与边 ----
  useEffect(() => {
    const items = [...tree, ...pending.map((p) => ({ id: p.id, parentId: p.parentId }))];
    const layout = computeLayout(items);
    const stored = readPositions(projectId);
    const hot = pathEdgeIds(tree, selectedId);

    setNodes((prev) => {
      const prevMap = new Map(prev.map((n) => [n.id, n]));
      const real = tree.map((n) => ({
        id: n.id,
        type: 'image',
        position: prevMap.get(n.id)?.position || stored[n.id] || layout[n.id] || { x: 0, y: 0 },
        selected: n.id === selectedId,
        data: { node: n, projectId, onBranch: branchFrom, onDownload: download, onDelete: askDelete },
      }));
      const pend = pending.map((p) => ({
        id: p.id,
        type: 'pending',
        position: layout[p.id] || { x: 0, y: 0 },
        selectable: false,
        draggable: false,
        data: { pending: p },
      }));
      return [...real, ...pend];
    });

    setEdges(
      items
        .filter((n) => n.parentId && items.some((x) => x.id === n.parentId))
        .map((n) => {
          const id = `${n.parentId}->${n.id}`;
          const isHot = hot.has(id);
          const isPending = n.id.startsWith('pending-');
          return {
            id,
            source: n.parentId,
            target: n.id,
            type: 'smoothstep',
            className: isHot || isPending ? 'hot' : '',
            style: isPending ? { strokeDasharray: '4 5' } : undefined,
            markerEnd: {
              type: MarkerType.ArrowClosed,
              width: 13,
              height: 13,
              color: isHot || isPending ? 'var(--c-accent)' : 'var(--edge)',
            },
          };
        }),
    );
  }, [tree, pending, selectedId, projectId, setNodes, setEdges, branchFrom, download, askDelete]);

  // ---- 切换项目：清掉记忆并整体适配 ----
  useEffect(() => {
    if (projectRef.current !== projectId) {
      projectRef.current = projectId;
      knownIds.current = new Set();
      lastLen.current = 0;
      userMoved.current = false;
    }
  }, [projectId]);

  useEffect(() => {
    if (!tree.length) {
      lastLen.current = 0;
      return undefined;
    }
    // 只在节点数量真的变化时动镜头，避免重复触发
    if (tree.length === lastLen.current) return undefined;
    const fresh = tree.filter((n) => !knownIds.current.has(n.id));
    tree.forEach((n) => knownIds.current.add(n.id));
    const first = lastLen.current === 0;
    lastLen.current = tree.length;

    if (first) {
      if (rfRef.current) fitWhenReady(rfRef.current);
      else fitPending.current = true; // 画布实例还没就绪，等 onInit 补做
    } else if (fresh.length) {
      // 新结果出现时把镜头带过去，而不是让用户自己找
      requestAnimationFrame(() => {
        const rf = rfRef.current;
        const target = fresh[fresh.length - 1];
        const node = rf?.getNode(target.id);
        if (node) {
          rf.setCenter(node.position.x + NODE_W / 2, node.position.y + NODE_H / 2, {
            zoom: Math.min(1, Math.max(0.6, rf.getZoom())),
            duration: 800,
          });
        }
      });
    }
    // 不要在清理函数里取消排队中的 rAF：StrictMode 会把 effect 跑两遍，
    // 第一次排队的适配被取消、第二次又因「数量没变」提前返回，就再也不会适配了。
    return undefined;
  }, [tree]);

  // ---- 窗口尺寸变化：用户没动过镜头就重新适配（面板拉窄、窗口缩放都算） ----
  useEffect(() => {
    let timer = null;
    const onResize = () => {
      if (userMoved.current) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (rfRef.current) fitWhenReady(rfRef.current);
      }, 180);
    };
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // ---- 重新布局 ----
  useEffect(() => {
    if (!relayoutNonce) return;
    const rf = rfRef.current;
    const layout = computeLayout(treeRef.current);
    setNodes((ns) => ns.map((n) => (layout[n.id] ? { ...n, position: layout[n.id] } : n)));
    writePositions(projectId, {});
    if (rf) requestAnimationFrame(() => fitNodes(rf, rf.getNodes()));
  }, [relayoutNonce, projectId, setNodes]);

  // ---- 选中节点并打开检查器时，把节点挪到未被遮挡的可见区域 ----
  useEffect(() => {
    const rf = rfRef.current;
    if (!rf || !inspectorOpen || !selectedId) return;
    if (typeof window !== 'undefined' && window.innerWidth < 1024) return;
    const node = rf.getNode(selectedId);
    if (!node) return;
    const zoom = rf.getZoom();
    rf.setCenter(node.position.x + NODE_W / 2 + 200 / zoom, node.position.y + NODE_H / 2 + 30 / zoom, {
      zoom,
      duration: 600,
    });
  }, [inspectorOpen, selectedId]);

  const onNodeDragStop = useCallback(() => {
    const rf = rfRef.current;
    if (!rf) return;
    const map = {};
    rf.getNodes().forEach((n) => {
      if (n.type === 'image') map[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
    });
    writePositions(projectId, map);
  }, [projectId]);

  const nodeColor = useCallback((n) => {
    if (n.type === 'pending') return 'var(--c-accent)';
    return n.data?.node?.mode === 'edit' ? 'var(--c-warn)' : 'var(--c-ink-3)';
  }, []);

  const isEmpty = tree.length === 0 && pending.length === 0;

  const controls = [
    { icon: MagnifyingGlassPlus, label: '放大', action: () => rfRef.current?.zoomIn({ duration: 300 }) },
    { icon: MagnifyingGlassMinus, label: '缩小', action: () => rfRef.current?.zoomOut({ duration: 300 }) },
    {
      icon: CornersOut,
      label: '适应画布',
      action: () => rfRef.current && fitNodes(rfRef.current, rfRef.current.getNodes(), { duration: 600 }),
    },
    { icon: ArrowsClockwise, label: '重新布局', action: () => useStore.getState().relayout() },
  ];

  return (
    <div
      className="relative h-full w-full"
      onDragOver={(e) => {
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        if (e.dataTransfer?.files?.length) {
          addRefFromFiles(e.dataTransfer.files);
          setToast('已加入参考图');
        }
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_, n) => select(n.id)}
        onPaneClick={() => select(null)}
        onNodeDragStop={onNodeDragStop}
        onMoveStart={(event) => {
          // React Flow 对程序触发的移动传 null，只有真实手势才会带 event
          if (event) userMoved.current = true;
        }}
        minZoom={0.15}
        maxZoom={2.2}
        nodesDraggable
        deleteKeyCode={null}
        onInit={(instance) => {
          rfRef.current = instance;
          if (fitPending.current) {
            fitPending.current = false;
            fitWhenReady(instance);
          }
        }}
        proOptions={{ hideAttribution: false }}
        className="[&_.react-flow\_\_pane]:cursor-grab"
      >
        <Background variant={BackgroundVariant.Dots} gap={26} size={1.1} color="var(--grid-dot)" />
        <MiniMap
          position="bottom-left"
          pannable
          zoomable
          nodeColor={nodeColor}
          maskColor="var(--scrim)"
          className={inspectorOpen ? '!hidden' : '!hidden lg:!block'}
          style={{ width: 168, height: 112, marginLeft: 20, marginBottom: 152 }}
        />
      </ReactFlow>

      {/* 画布控制簇 */}
      <div className="pointer-events-auto absolute left-3 top-[84px] z-20 flex items-center gap-1 rounded-full border border-hairline bg-surface/95 p-1 shadow-sm lg:left-5 lg:top-auto lg:bottom-[284px]">
        {controls.map(({ icon: Icon, label, action }) => (
          <button
            key={label}
            type="button"
            onClick={action}
            title={label}
            aria-label={label}
            className="grid size-8 shrink-0 place-items-center rounded-full text-ink-2 transition-colors duration-200 hover:bg-shell hover:text-ink active:scale-95"
          >
            <Icon size={15} weight="regular" className="shrink-0" />
          </button>
        ))}
      </div>

      {treeError && (
        <div className="pointer-events-auto absolute left-1/2 top-20 z-20 flex -translate-x-1/2 items-start gap-2 rounded-full border border-err/30 bg-surface/90 px-4 py-2 text-[14.5px] text-err backdrop-blur-xl">
          <WarningCircle size={14} weight="light" className="mt-px shrink-0" />
          <span>读取归档失败：{treeError}</span>
        </div>
      )}

      {isEmpty && !treeError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-6 pb-40">
          <div className="animate-rise pointer-events-auto flex max-w-[460px] flex-col items-center gap-3 text-center">
            <span className="grid size-12 place-items-center rounded-full border border-hairline bg-surface/70 text-ink-3 backdrop-blur-xl">
              <Sparkle size={20} weight="light" />
            </span>
            <p className="text-[18px] font-medium tracking-tight text-ink">
              {project ? `「${project.name}」还是空的` : '还没有项目'}
            </p>
            <p className="text-pretty max-w-[380px] text-[15px] leading-relaxed text-ink-3">
              在下方写下第一条 Prompt，生成结果会落到这里并自动归档。每个节点都能拖动，也能「基于此编辑」开出新分支。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2.5 pt-1">
              <button
                type="button"
                onClick={focusPrompt}
                className="pill shrink-0 whitespace-nowrap px-4 py-2 text-[14.5px] font-medium"
              >
                <Sparkle size={13} weight="light" className="shrink-0" />
                写第一条 Prompt
              </button>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[14px] text-ink-3">
                <UploadSimple size={13} weight="light" className="shrink-0" />
                也可直接把图片拖进来当参考图
              </span>
            </div>
          </div>
        </div>
      )}

      {dropping && (
        <div className="pointer-events-none absolute inset-3 z-30 grid place-items-center rounded-[28px] border border-dashed border-accent/60 bg-accent-soft/40 backdrop-blur-sm">
          <span className="rounded-full border border-hairline bg-surface/90 px-4 py-2 text-[15px] text-ink">
            松手，把图片加入参考图
          </span>
        </div>
      )}
    </div>
  );
}

export default function Canvas() {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  );
}

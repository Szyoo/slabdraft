<script lang="ts">
import type { SheetSnap, SheetView } from '../sheet';

/** 点选结果：对象上的点，或线上的一个位置（t 为 0–1） */
export interface SnapPick {
  face: SheetSnap['face'];
  key: string;
  kind: 'point' | 'line';
  t?: number;
  /** 选中位置（图纸坐标） */
  at: { x: number; y: number };
  /** 选中的线（图纸坐标），用于高亮 */
  line?: { a: { x: number; y: number }; b: { x: number; y: number } };
}

interface Props {
  svg: string;
  paper: { width: number; height: number };
  snaps: SheetSnap[];
  /** 放大倍数，1 表示图纸宽度适应窗口 */
  zoom?: number;
  /** 加尺寸模式：在图上依次选两个点或线 */
  measuring?: boolean;
  onmeasure?: (a: SnapPick, b: SnapPick) => void;
  /** 各视图在图纸上的位置，拖动尺寸时换算坐标 */
  views?: SheetView[];
  /** 删除图上选中的尺寸（连成一串的整串） */
  ondeletedim?: (ids: string[]) => void;
  /** 选中的尺寸换位置：板外 → 贴着一侧 → 贴着另一侧 */
  onmovedim?: (ids: string[]) => void;
  /** 拖动选中的尺寸：尺寸线放到视图坐标 at（横向尺寸为 y，竖向为 x） */
  ondragdim?: (ids: string[], at: number) => void;
  /** 从连续尺寸里拆出点中的一道，其余仍连在一起；chainIds 为整串 */
  onsplitdim?: (id: string, chainIds: string[]) => void;
  /** 拖动引出文字：拐点放到视图坐标 at；null 恢复自动位置 */
  oncallout?: (key: string, at: { x: number; y: number } | null) => void;
}
let {
  svg,
  paper,
  snaps,
  zoom = $bindable(1),
  measuring = $bindable(false),
  onmeasure,
  ondeletedim,
  onmovedim,
  ondragdim,
  onsplitdim,
  oncallout,
  views = [],
}: Props = $props();

/** 图上选中的尺寸：连成一串的按串选，否则按单道 */
let selected = $state<{ chain: string | null; id: string } | null>(null);
/** 选中的尺寸元素（重画后按串或 id 重新找） */
let selEls = $state<Element[]>([]);
const selIds = $derived(selEls.map((el) => el.getAttribute('data-dim') ?? ''));

function selectionEls(sel: { chain: string | null; id: string } | null): Element[] {
  if (!sel || !sheetEl) return [];
  const q = sel.chain
    ? `[data-chain="${CSS.escape(sel.chain)}"]`
    : `[data-dim="${CSS.escape(sel.id)}"]`;
  return [...sheetEl.querySelectorAll(q)];
}

/** 拆出点中的那一道，选中改为只选它 */
function splitSelected() {
  if (!selected || selIds.length < 2) return;
  onsplitdim?.(selected.id, selIds);
  selected = { chain: null, id: selected.id };
}

/** 图上选中的引出文字 */
let selCallout = $state<string | null>(null);
$effect(() => {
  void svg;
  for (const el of sheetEl.querySelectorAll('.co.sel')) el.classList.remove('sel');
  if (!selCallout) return;
  const el = sheetEl.querySelector(`[data-callout="${CSS.escape(selCallout)}"]`);
  if (el) el.classList.add('sel');
  else selCallout = null;
});

/** 光标下的引出文字 */
function calloutAt(cx: number, cy: number): Element | null {
  return (
    document
      .elementsFromPoint(cx, cy)
      .find((el) => el.closest('[data-callout]'))
      ?.closest('[data-callout]') ?? null
  );
}

// 拖动引出文字：按下时记住拐点和光标位置（图纸坐标），按位移挪动拐点
let coDrag: {
  key: string;
  face: string;
  e: { x: number; y: number };
  p: { x: number; y: number };
} | null = null;
function dragCallout(cx: number, cy: number) {
  const d = coDrag;
  if (!d) return;
  const v = views.find((x) => x.face === d.face);
  if (!v) return;
  const p = toPaper(cx, cy);
  const ex = d.e.x + p.x - d.p.x;
  const ey = d.e.y + p.y - d.p.y;
  const at = { x: Math.round((ex - v.ox) / v.k), y: Math.round((v.oy - ey) / v.k) };
  cancelAnimationFrame(dragFrame);
  dragFrame = requestAnimationFrame(() => oncallout?.(d.key, at));
}

function deleteSelected() {
  if (selIds.length === 0) return;
  ondeletedim?.(selIds);
  selected = null;
}

// 选中的尺寸标蓝；重画或尺寸已删时同步
$effect(() => {
  void svg;
  const els = selectionEls(selected);
  for (const el of sheetEl.querySelectorAll('.md.sel')) el.classList.remove('sel');
  for (const el of els) el.classList.add('sel');
  selEls = els;
  if (selected && els.length === 0) selected = null;
});

/** 光标下的尺寸 */
function dimAt(cx: number, cy: number): Element | null {
  return (
    document
      .elementsFromPoint(cx, cy)
      .find((el) => el.closest('[data-dim]'))
      ?.closest('[data-dim]') ?? null
  );
}

// 拖动选中的尺寸
let dimDrag: { face: string; axis: string } | null = null;
let dragFrame = 0;
function dragTo(cx: number, cy: number) {
  if (!dimDrag) return;
  const v = views.find((x) => x.face === dimDrag?.face);
  if (!v) return;
  const p = toPaper(cx, cy);
  const at = dimDrag.axis === 'x' ? (v.oy - p.y) / v.k : (p.x - v.ox) / v.k;
  const ids = selIds;
  cancelAnimationFrame(dragFrame);
  dragFrame = requestAnimationFrame(() => ondragdim?.(ids, Math.round(at)));
}

let sheetEl: HTMLDivElement;
let hover = $state<SnapPick | null>(null);
let first = $state<SnapPick | null>(null);

/** 屏幕坐标 → 图纸坐标（毫米） */
function toPaper(cx: number, cy: number) {
  const r = sheetEl.getBoundingClientRect();
  const s = paper.width / r.width;
  return { x: (cx - r.left) * s, y: (cy - r.top) * s, s };
}

/**
 * 光标附近的吸附目标：点优先（屏幕 12px 内），其次水平 / 竖直线（8px 内）。
 * 已选第一项时只找同一视图的
 */
function nearest(cx: number, cy: number): SnapPick | null {
  const p = toPaper(cx, cy);
  let best: SnapPick | null = null;
  let bd = 12 * p.s;
  for (const q of snaps) {
    if (first && q.face !== first.face) continue;
    if (q.geom.kind !== 'point') continue;
    const d = Math.hypot(q.geom.p.x - p.x, q.geom.p.y - p.y);
    if (d < bd) {
      bd = d;
      best = { face: q.face, key: q.key, kind: 'point', at: q.geom.p };
    }
  }
  if (best) return best;
  bd = 8 * p.s;
  for (const q of snaps) {
    if (first && q.face !== first.face) continue;
    if (q.geom.kind !== 'line') continue;
    const { a, b } = q.geom;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) continue;
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const at = { x: a.x + dx * t, y: a.y + dy * t };
    const d = Math.hypot(at.x - p.x, at.y - p.y);
    if (d < bd) {
      bd = d;
      best = { face: q.face, key: q.key, kind: 'line', t, at, line: { a, b } };
    }
  }
  return best;
}

function pick(cx: number, cy: number) {
  const q = nearest(cx, cy);
  if (!q) return;
  if (!first) {
    first = q;
    return;
  }
  if (q.key === first.key) return;
  onmeasure?.(first, q);
  // 接着从这一点往下选，连成连续尺寸
  first = q;
}

function cancel() {
  if (first) first = null;
  else measuring = false;
}

$effect(() => {
  if (!measuring) {
    first = null;
    hover = null;
  }
});

let downAt: { x: number; y: number } | null = null;

const MIN = 0.5;
const MAX = 8;
let viewport: HTMLDivElement;

/** 以视口内一点为中心缩放，保持该点下的图纸位置不动 */
function zoomAt(next: number, cx?: number, cy?: number) {
  const z = Math.min(MAX, Math.max(MIN, next));
  if (z === zoom) return;
  const rect = viewport.getBoundingClientRect();
  const px = cx ?? rect.width / 2;
  const py = cy ?? rect.height / 2;
  const ratio = z / zoom;
  const sx = (viewport.scrollLeft + px) * ratio - px;
  const sy = (viewport.scrollTop + py) * ratio - py;
  zoom = z;
  requestAnimationFrame(() => {
    viewport.scrollLeft = sx;
    viewport.scrollTop = sy;
  });
}

function onWheel(e: WheelEvent) {
  // 触控板双指捏合会带 ctrlKey；鼠标需按住 ⌘ / Ctrl 滚轮
  if (!(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  const rect = viewport.getBoundingClientRect();
  zoomAt(zoom * Math.exp(-e.deltaY * 0.01), e.clientX - rect.left, e.clientY - rect.top);
}

// 拖动平移；两指触摸捏合缩放
const pointers = new Map<number, { x: number; y: number }>();
let pinchStart = 0;
let pinchZoom = 1;
let dragging = $state(false);

function onPointerDown(e: PointerEvent) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  // 按在引出文字上：直接拖它
  if (!measuring && pointers.size === 0) {
    const co = calloutAt(e.clientX, e.clientY);
    if (co) {
      const p = toPaper(e.clientX, e.clientY);
      coDrag = {
        key: co.getAttribute('data-callout') ?? '',
        face: co.getAttribute('data-face') ?? 'top',
        e: { x: Number(co.getAttribute('data-ex')), y: Number(co.getAttribute('data-ey')) },
        p: { x: p.x, y: p.y },
      };
    }
  }
  // 按在选中的尺寸上：拖它，不平移图纸
  if (!measuring && !coDrag && selected && pointers.size === 0) {
    const hit = dimAt(e.clientX, e.clientY);
    if (hit && selEls.includes(hit)) {
      dimDrag = {
        face: hit.getAttribute('data-face') ?? 'top',
        axis: hit.getAttribute('data-axis') ?? 'x',
      };
    }
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  downAt = pointers.size === 1 ? { x: e.clientX, y: e.clientY } : null;
  viewport.setPointerCapture(e.pointerId);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    if (a && b) {
      pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
      pinchZoom = zoom;
    }
  }
  dragging = true;
}

function onPointerMove(e: PointerEvent) {
  if (measuring) hover = nearest(e.clientX, e.clientY);
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const cur = { x: e.clientX, y: e.clientY };
  pointers.set(e.pointerId, cur);
  if (coDrag) {
    if (downAt && Math.hypot(cur.x - downAt.x, cur.y - downAt.y) >= 5) {
      selCallout = coDrag.key;
      selected = null;
      dragCallout(cur.x, cur.y);
    }
    return;
  }
  if (dimDrag) {
    if (downAt && Math.hypot(cur.x - downAt.x, cur.y - downAt.y) >= 5) dragTo(cur.x, cur.y);
    return;
  }
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    if (a && b && pinchStart > 0) {
      const rect = viewport.getBoundingClientRect();
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt(pinchZoom * (d / pinchStart), (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
    }
    return;
  }
  viewport.scrollLeft -= cur.x - prev.x;
  viewport.scrollTop -= cur.y - prev.y;
}

function onPointerUp(e: PointerEvent) {
  // 量尺寸模式下没拖动的单击视为点选
  if (
    measuring &&
    downAt &&
    pointers.size === 1 &&
    Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 5
  ) {
    pick(e.clientX, e.clientY);
  } else if (
    !measuring &&
    downAt &&
    pointers.size === 1 &&
    Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 5
  ) {
    // 点到尺寸就选中（连成一串的整串选中），点到引出文字选中它，点空白处取消
    const co = calloutAt(e.clientX, e.clientY);
    const hit = co ? null : dimAt(e.clientX, e.clientY);
    selCallout = co?.getAttribute('data-callout') ?? null;
    selected = hit
      ? { chain: hit.getAttribute('data-chain'), id: hit.getAttribute('data-dim') ?? '' }
      : null;
  }
  dimDrag = null;
  coDrag = null;
  downAt = null;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinchStart = 0;
  if (pointers.size === 0) dragging = false;
}
</script>

<svelte:window
  onkeydown={(e) => {
    if (measuring && e.key === 'Escape') cancel();
    if (selCallout && e.key === 'Escape') selCallout = null;
    if (!selected) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelected();
    } else if (e.key === 'Escape') selected = null;
  }}
/>

<div class="relative h-full min-h-[60vh] md:min-h-0">
  <div
    bind:this={viewport}
    class="absolute inset-0 touch-none overflow-auto p-3 select-none md:p-6 {measuring
      ? 'cursor-crosshair'
      : dragging
        ? 'cursor-grabbing'
        : 'cursor-grab'}"
    role="img"
    aria-label="图纸预览，⌘/Ctrl + 滚轮或双指缩放，拖动平移"
    onwheel={onWheel}
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={onPointerUp}
    ondblclick={() => zoomAt(1)}
  >
    <div
      bind:this={sheetEl}
      class="sheet relative mx-auto bg-white shadow-md"
      style="width: {zoom * 100}%; max-width: {zoom * 72}rem"
      data-testid="sheet"
    >
      {@html svg}
      {#if measuring}
        <!-- 吸附点提示 -->
        <svg
          class="pointer-events-none absolute inset-0 h-full w-full"
          viewBox="0 0 {paper.width} {paper.height}"
          aria-hidden="true"
        >
          {#each [first, hover] as q, i (i)}
            {#if q}
              {@const color = i === 0 ? '#0284c7' : '#f97316'}
              {#if q.line}
                <line
                  x1={q.line.a.x}
                  y1={q.line.a.y}
                  x2={q.line.b.x}
                  y2={q.line.b.y}
                  stroke={color}
                  stroke-width={0.6 / zoom}
                  stroke-opacity="0.8"
                />
              {:else}
                <circle
                  cx={q.at.x}
                  cy={q.at.y}
                  r={1.2 / zoom}
                  fill="none"
                  stroke={color}
                  stroke-width={0.35 / zoom}
                />
              {/if}
            {/if}
          {/each}
          {#if first && hover}
            <line
              x1={first.at.x}
              y1={first.at.y}
              x2={hover.at.x}
              y2={hover.at.y}
              stroke="#0284c7"
              stroke-width={0.25 / zoom}
              stroke-dasharray="{1 / zoom} {0.6 / zoom}"
            />
          {/if}
        </svg>
      {/if}
    </div>
  </div>
  <div
    class="absolute right-3 bottom-3 left-3 ml-auto flex w-fit flex-wrap items-center justify-end gap-1 rounded-lg [&_button]:whitespace-nowrap border border-stone-200 bg-white/95 p-1 text-sm shadow"
  >
    {#if selCallout && !measuring}
      <span class="px-1 text-xs text-sky-700">按住标注拖动可移位置</span>
      <button
        class="btn px-2 py-0.5"
        onclick={() => {
          if (selCallout) oncallout?.(selCallout, null);
        }}
        title="让这条引出文字回到自动找的位置">复位标注</button
      >
    {/if}
    {#if selected && !measuring}
      <span class="px-1 text-xs text-sky-700"
        >{selIds.length > 1 ? `已选整串 ${selIds.length} 道，` : ''}按住拖动可移位置</span
      >
      {#if selIds.length > 1}
        <button
          class="btn px-2 py-0.5"
          onclick={splitSelected}
          title="把点中的这一道从连续尺寸里拆出来单独一道，其余仍连在一起">拆出这一道</button
        >
      {/if}
      <button
        class="btn px-2 py-0.5"
        onclick={() => onmovedim?.(selIds)}
        title="在板外、贴着对象一侧、另一侧之间切换（会取消拖动的位置）">换位置</button
      >
    {/if}
    {#if selected && !measuring}
      <button
        class="btn px-2 py-0.5 text-red-600"
        onclick={deleteSelected}
        title="删除图上选中的尺寸（Delete 键也可）">删除尺寸</button
      >
    {/if}
    {#if measuring}
      <span class="px-1 text-xs text-sky-700">
        {first
          ? '选下一个点或线，可连续标注（Esc 结束这一串）'
          : '选第一个点或线（Esc 退出）'}
      </span>
    {/if}
    <button
      class="btn px-2 py-0.5 {measuring ? 'border-sky-500 bg-sky-50 text-sky-700' : ''}"
      onclick={() => (measuring = !measuring)}
      aria-pressed={measuring}
      title="在图上选两个点或线添加尺寸：点吸附角点、开口边和孔心，线可选水平或竖直的边">＋尺寸</button
    >
    <button class="btn px-2 py-0.5" onclick={() => zoomAt(zoom / 1.25)} title="缩小">－</button>
    <button
      class="w-14 rounded px-1 py-0.5 tabular-nums hover:bg-stone-100"
      onclick={() => zoomAt(1)}
      title="适应宽度（双击图纸也可）">{Math.round(zoom * 100)}%</button
    >
    <button class="btn px-2 py-0.5" onclick={() => zoomAt(zoom * 1.25)} title="放大">＋</button>
  </div>
</div>

<style>
.sheet :global(.md) {
  cursor: pointer;
}
.sheet :global(.md.sel) {
  cursor: move;
}
.sheet :global(.co) {
  cursor: move;
}
.sheet :global(.co:hover .d),
.sheet :global(.co.sel .d) {
  stroke: #0284c7;
}
.sheet :global(.co:hover text),
.sheet :global(.co.sel text),
.sheet :global(.co:hover .da),
.sheet :global(.co.sel .da) {
  fill: #0284c7;
}
.sheet :global(.md:hover .d),
.sheet :global(.md.sel .d) {
  stroke: #0284c7;
}
.sheet :global(.md:hover .da),
.sheet :global(.md.sel .da),
.sheet :global(.md:hover text),
.sheet :global(.md.sel text) {
  fill: #0284c7;
}
</style>

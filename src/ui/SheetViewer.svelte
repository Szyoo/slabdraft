<script lang="ts">
import type { SnapPoint } from '../sheet';

interface Props {
  svg: string;
  paper: { width: number; height: number };
  snaps: SnapPoint[];
  /** 放大倍数，1 表示图纸宽度适应窗口 */
  zoom?: number;
  /** 量尺寸模式：在图上依次点两个吸附点添加尺寸 */
  measuring?: boolean;
  onmeasure?: (a: SnapPoint, b: SnapPoint) => void;
}
let {
  svg,
  paper,
  snaps,
  zoom = $bindable(1),
  measuring = $bindable(false),
  onmeasure,
}: Props = $props();

let sheetEl: HTMLDivElement;
let hover = $state<SnapPoint | null>(null);
let first = $state<SnapPoint | null>(null);

/** 屏幕坐标 → 图纸坐标（毫米） */
function toPaper(cx: number, cy: number) {
  const r = sheetEl.getBoundingClientRect();
  const s = paper.width / r.width;
  return { x: (cx - r.left) * s, y: (cy - r.top) * s, s };
}

/** 光标附近（屏幕 14px 内）最近的吸附点；已选第一点时只找同一视图的点 */
function nearest(cx: number, cy: number): SnapPoint | null {
  const p = toPaper(cx, cy);
  const lim = 14 * p.s;
  let best: SnapPoint | null = null;
  let bd = lim;
  for (const q of snaps) {
    if (first && q.face !== first.face) continue;
    const d = Math.hypot(q.paper.x - p.x, q.paper.y - p.y);
    if (d < bd) {
      bd = d;
      best = q;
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
  if (q.board.x === first.board.x && q.board.y === first.board.y) return;
  onmeasure?.(first, q);
  first = null;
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
  }
  downAt = null;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinchStart = 0;
  if (pointers.size === 0) dragging = false;
}
</script>

<svelte:window
  onkeydown={(e) => {
    if (measuring && e.key === 'Escape') cancel();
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
              <circle
                cx={q.paper.x}
                cy={q.paper.y}
                r={1.2 / zoom}
                fill="none"
                stroke={i === 0 ? '#0284c7' : '#f97316'}
                stroke-width={0.35 / zoom}
              />
            {/if}
          {/each}
          {#if first && hover}
            <line
              x1={first.paper.x}
              y1={first.paper.y}
              x2={hover.paper.x}
              y2={hover.paper.y}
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
    class="absolute right-3 bottom-3 flex items-center gap-1 rounded-lg border border-stone-200 bg-white/95 p-1 text-sm shadow"
  >
    {#if measuring}
      <span class="px-1 text-xs text-sky-700">
        {first ? '点第二点（Esc 重选）' : '点第一点（Esc 退出）'}
      </span>
    {/if}
    <button
      class="btn px-2 py-0.5 {measuring ? 'border-sky-500 bg-sky-50 text-sky-700' : ''}"
      onclick={() => (measuring = !measuring)}
      aria-pressed={measuring}
      title="在图上点两个点添加尺寸，会吸附到角点、开口边和孔心">＋尺寸</button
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

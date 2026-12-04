<script lang="ts">
interface Props {
  svg: string;
}
let { svg }: Props = $props();

const MIN = 0.5;
const MAX = 8;
/** 1 表示图纸宽度适应窗口 */
let zoom = $state(1);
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
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinchStart = 0;
  if (pointers.size === 0) dragging = false;
}
</script>

<div class="relative h-full min-h-[60vh] md:min-h-0">
  <div
    bind:this={viewport}
    class="absolute inset-0 touch-none overflow-auto p-3 select-none md:p-6 {dragging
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
      class="sheet mx-auto bg-white shadow-md"
      style="width: {zoom * 100}%; max-width: {zoom * 72}rem"
      data-testid="sheet"
    >
      {@html svg}
    </div>
  </div>
  <div
    class="absolute right-3 bottom-3 flex items-center gap-1 rounded-lg border border-stone-200 bg-white/95 p-1 text-sm shadow"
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

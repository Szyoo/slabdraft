<script lang="ts">
interface Props {
  label: string;
  value: number;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
}
let { label, value = $bindable(), unit = 'mm', min, max, step = 1 }: Props = $props();

function clamp(v: number): number {
  if (Number.isNaN(v)) return min ?? 0;
  if (min !== undefined && v < min) return min;
  if (max !== undefined && v > max) return max;
  return v;
}

/** 按 step 取整，并去掉浮点尾数 */
function snap(v: number, s: number): number {
  const r = Math.round(v / s) * s;
  return Number(r.toFixed(6));
}

// 在标签上左右拖动改数值：每像素 1 个 step；按住 Shift ×10，按住 Alt / Option ×0.1
let dragging = $state(false);
let startX = 0;
let startValue = 0;

function onDown(e: PointerEvent) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  dragging = true;
  startX = e.clientX;
  startValue = typeof value === 'number' && !Number.isNaN(value) ? value : (min ?? 0);
}

function onMove(e: PointerEvent) {
  if (!dragging) return;
  const factor = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
  const s = step * factor;
  value = clamp(snap(startValue + (e.clientX - startX) * s, s));
}

function onUp() {
  dragging = false;
}
</script>

<label class="field">
  <!-- 拖动只是快捷方式，键盘可直接在输入框里改 -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <span
    class="field-label w-fit cursor-ew-resize touch-none select-none {dragging
      ? 'text-sky-600'
      : 'hover:text-sky-600'}"
    title="左右拖动调整数值（Shift ×10，Alt ×0.1）"
    onpointerdown={onDown}
    onpointermove={onMove}
    onpointerup={onUp}
    onpointercancel={onUp}
    >{label} <span class="opacity-50" aria-hidden="true">⇔</span></span
  >
  <span class="flex items-center gap-1">
    <input
      type="number"
      class="input w-full"
      bind:value
      {min}
      {max}
      {step}
      onblur={() => {
        value = clamp(typeof value === 'number' ? value : Number.NaN);
      }}
    />
    {#if unit}<span class="w-6 shrink-0 text-xs text-stone-500">{unit}</span>{/if}
  </span>
</label>

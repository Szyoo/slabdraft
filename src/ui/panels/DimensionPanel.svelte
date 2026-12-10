<script lang="ts">
import { formatMm } from '../../dimension';
import type { Board } from '../../model/document';
import type { DimStyle, ManualDimension } from '../../model/types';
import { DIM_WIDTHS } from '../../sheet/svg';
import { buildPlan } from '../../views/plan';
import { manualValue, resolveManual, targetMap } from '../../views/snaps';
import { LINE_COLORS } from '../colors';

let { doc = $bindable(), measuring = $bindable(false) }: { doc: Board; measuring: boolean } =
  $props();

// 与图上一致：可引用自带尺寸和先加尺寸的尺寸界线
const plans = $derived({ top: buildPlan(doc, 'top'), bottom: buildPlan(doc, 'bottom') });
function resolved(md: ManualDimension) {
  const face = md.view === 'bottom' ? 'bottom' : 'top';
  return plans[face].manual[md.id] ?? resolveManual(md, targetMap(doc, face));
}

/** 改尺寸线样式；都回到默认时去掉整项 */
function setStyle(patch: Partial<DimStyle>) {
  const next: DimStyle = { ...doc.dimStyle, ...patch };
  if (!next.line || next.line === 'solid') delete next.line;
  if (!next.color || next.color === '#000000') delete next.color;
  if (!next.width || next.width === 0.18) delete next.width;
  doc.dimStyle = Object.keys(next).length > 0 ? next : undefined;
}

function remove(id: string) {
  doc.dimensions = doc.dimensions.filter((d) => d.id !== id);
}
</script>

<section class="panel">
  <div class="flex items-center justify-between">
    <h2 class="panel-title">自定义尺寸</h2>
    <button
      class="btn text-xs {measuring ? 'border-sky-500 bg-sky-50 text-sky-700' : ''}"
      onclick={() => (measuring = !measuring)}
      aria-pressed={measuring}>{measuring ? '结束添加' : '＋ 在图上添加'}</button
    >
  </div>
  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-600" data-testid="dim-style">
    <span title="所有尺寸线、尺寸界线和引出线统一的样式">尺寸线</span>
    <select
      class="input px-1 py-0.5 text-xs"
      aria-label="尺寸线线型"
      value={doc.dimStyle?.line ?? 'solid'}
      onchange={(e) => setStyle({ line: e.currentTarget.value as DimStyle['line'] })}
    >
      <option value="solid">实线</option>
      <option value="dashed">虚线</option>
      <option value="dotted">点线</option>
    </select>
    <select
      class="input px-1 py-0.5 text-xs"
      aria-label="尺寸线粗细"
      value={doc.dimStyle?.width ?? 0.18}
      onchange={(e) => setStyle({ width: Number(e.currentTarget.value) })}
    >
      {#each DIM_WIDTHS as w (w)}
        <option value={w}>{w} mm{w === 0.18 ? '（默认）' : ''}</option>
      {/each}
    </select>
    <span class="flex items-center gap-1">
      {#each LINE_COLORS as [c, name] (c)}
        <button
          class="h-4 w-4 rounded-full border {(doc.dimStyle?.color ?? '#000000') === c
            ? 'ring-2 ring-sky-500 ring-offset-1'
            : 'border-stone-300'}"
          style="background: {c}"
          title={name}
          aria-label="尺寸线颜色 {name}"
          onclick={() => setStyle({ color: c })}
        ></button>
      {/each}
      <input
        type="color"
        class="h-5 w-7 cursor-pointer rounded border border-stone-300 bg-white p-0"
        aria-label="自定义尺寸线颜色"
        title="自定义颜色"
        value={doc.dimStyle?.color ?? '#000000'}
        oninput={(e) => setStyle({ color: e.currentTarget.value })}
      />
    </span>
  </div>
  {#if (doc.hiddenDims?.length ?? 0) > 0}
    <div class="flex items-center gap-2 text-xs text-stone-500">
      已删除 {doc.hiddenDims?.length} 个自带尺寸
      <button class="btn px-1.5 py-0.5 text-xs" onclick={() => (doc.hiddenDims = [])}>全部恢复</button>
    </div>
  {/if}
  {#if doc.dimensions.length === 0}
    <p class="text-xs text-stone-400">
      在图上依次选点或线添加尺寸，可一直往下选连成连续尺寸（Esc 结束一串）；首尾相接的尺寸自动画在同一道尺寸线上。图上任何尺寸（包括部件自带的）点一下可选中，按 Delete 删除。点吸附角点、开口边和孔心，线可选水平或竖直的边（竖线之间量水平距离）。尺寸跟着所选对象移动。
    </p>
  {:else}
    <ul class="flex flex-col gap-1.5">
      {#each doc.dimensions as md, i (md.id)}
        {@const r = resolved(md)}
        <li class="flex items-center gap-1.5 text-sm" data-testid="manual-dim">
          <span class="w-10 shrink-0 text-xs text-stone-500"
            >{md.view === 'bottom' ? '反面' : '正面'}</span
          >
          <select
            class="input w-16 shrink-0 px-1 py-0.5 text-xs"
            aria-label="尺寸方向"
            value={r.axis}
            disabled={r.axisLocked}
            title={r.axisLocked ? '选了线时方向由线决定' : ''}
            onchange={(e) => {
              doc.dimensions[i] = { ...md, axis: e.currentTarget.value as 'x' | 'y' };
            }}
          >
            <option value="x">水平</option>
            <option value="y">竖直</option>
          </select>
          <select
            class="input w-20 shrink-0 px-1 py-0.5 text-xs"
            aria-label="尺寸位置"
            title="板外：排到桌板外；贴着：画在被量的点旁边"
            value={md.at !== undefined ? 'at' : (md.near ?? 'out')}
            onchange={(e) => {
              const v = e.currentTarget.value;
              doc.dimensions[i] = { ...md, near: v === 'a' || v === 'b' ? v : undefined, at: undefined };
            }}
          >
            {#if md.at !== undefined}<option value="at" disabled>拖动的位置</option>{/if}
            <option value="out">板外</option>
            <option value="a">贴着{r.axis === 'x' ? '上方' : '左侧'}</option>
            <option value="b">贴着{r.axis === 'x' ? '下方' : '右侧'}</option>
          </select>
          <span
            class="w-14 shrink-0 text-right tabular-nums {r.detached ? 'text-amber-600' : ''}"
            title={r.detached ? '引用的对象已删除，尺寸留在原位' : ''}
            data-testid="manual-dim-value">{formatMm(manualValue(r))}</span
          >
          <input
            class="input min-w-0 flex-1 px-1 py-0.5 text-xs"
            placeholder="改写文字"
            aria-label="尺寸文字"
            value={md.text ?? ''}
            oninput={(e) => {
              doc.dimensions[i] = { ...md, text: e.currentTarget.value };
            }}
          />
          <button class="btn px-1.5 py-0.5 text-xs" onclick={() => remove(md.id)} title="删除"
            >✕</button
          >
        </li>
      {/each}
    </ul>
  {/if}
</section>

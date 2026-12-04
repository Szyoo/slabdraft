<script lang="ts">
import { formatMm } from '../../dimension';
import type { Board } from '../../model/document';
import type { ManualDimension } from '../../model/types';
import { manualAxis } from '../../views/plan';

let { doc = $bindable(), measuring = $bindable(false) }: { doc: Board; measuring: boolean } =
  $props();

function value(md: ManualDimension): number {
  return manualAxis(md) === 'x' ? Math.abs(md.to.x - md.from.x) : Math.abs(md.to.y - md.from.y);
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
  {#if doc.dimensions.length === 0}
    <p class="text-xs text-stone-400">
      在图上依次点两个点添加尺寸，会吸附到角点、开口边和孔心；按两点相差较大的方向标水平或竖直尺寸。
    </p>
  {:else}
    <ul class="flex flex-col gap-1.5">
      {#each doc.dimensions as md, i (md.id)}
        <li class="flex items-center gap-1.5 text-sm" data-testid="manual-dim">
          <span class="w-10 shrink-0 text-xs text-stone-500"
            >{md.view === 'bottom' ? '反面' : '正面'}</span
          >
          <select
            class="input w-16 shrink-0 px-1 py-0.5 text-xs"
            aria-label="尺寸方向"
            value={manualAxis(md)}
            onchange={(e) => {
              doc.dimensions[i] = { ...md, axis: e.currentTarget.value as 'x' | 'y' };
            }}
          >
            <option value="x">水平</option>
            <option value="y">竖直</option>
          </select>
          <span class="w-14 shrink-0 text-right tabular-nums">{formatMm(value(md))}</span>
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

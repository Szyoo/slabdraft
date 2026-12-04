<script lang="ts">
import { outlineSize } from '../../geometry/outline';
import type { SlabDocument } from '../../model/document';
import type { Corner, Outline, Side } from '../../model/types';
import Num from '../Num.svelte';
import ProfileEdit from './ProfileEdit.svelte';

let { doc = $bindable() }: { doc: SlabDocument } = $props();

const OUTLINES: Array<[Outline['kind'], string]> = [
  ['rect', '矩形'],
  ['circle', '圆形'],
  ['ellipse', '椭圆'],
  ['stadium', '跑道形'],
];
const CORNER_NAMES = ['左前', '右前', '右后', '左后'];
const SIDES: Array<[Side, string]> = [
  ['front', '前边'],
  ['back', '后边'],
  ['left', '左边'],
  ['right', '右边'],
];

function setOutline(kind: Outline['kind']) {
  if (kind === doc.outline.kind) return;
  const s = outlineSize(doc);
  doc.outline =
    kind === 'circle'
      ? { kind, diameter: Math.min(s.width, s.depth) }
      : { kind, width: s.width, depth: s.depth };
}

function setCorner(i: number, kind: Corner['kind']) {
  const old = doc.corners[i];
  const size = old?.kind === 'radius' ? old.r : old?.kind === 'chamfer' ? old.c : 20;
  const next: Corner =
    kind === 'radius' ? { kind, r: size } : kind === 'chamfer' ? { kind, c: size } : { kind };
  doc.corners[i] = next;
}

function copyCornerToAll() {
  const c = doc.corners[0];
  doc.corners = [{ ...c }, { ...c }, { ...c }, { ...c }];
}

function copyEdgeToAll() {
  const p = doc.edges.front;
  doc.edges = { front: { ...p }, back: { ...p }, left: { ...p }, right: { ...p } };
}
</script>

<section class="panel">
  <h2 class="panel-title">外形</h2>
  <div class="mb-2 grid grid-cols-4 gap-1">
    {#each OUTLINES as [kind, label] (kind)}
      <button
        class="btn px-1 {doc.outline.kind === kind ? 'btn-primary' : ''}"
        onclick={() => setOutline(kind)}>{label}</button
      >
    {/each}
  </div>
  <div class="grid grid-cols-3 gap-2">
    {#if doc.outline.kind === 'circle'}
      <Num label="直径" bind:value={doc.outline.diameter} min={1} />
    {:else}
      <Num label="宽（左右）" bind:value={doc.outline.width} min={1} />
      <Num label="深（前后）" bind:value={doc.outline.depth} min={1} />
    {/if}
    <Num label="板厚" bind:value={doc.thickness} min={1} step={0.5} />
  </div>
</section>

{#if doc.outline.kind === 'rect'}
  <section class="panel">
    <div class="flex items-center justify-between">
      <h2 class="panel-title">角部</h2>
      <button class="btn mb-2 px-2 py-0.5 text-xs" onclick={copyCornerToAll}>左前应用到四角</button>
    </div>
    <div class="grid2">
      {#each doc.corners as corner, i (i)}
        <div class="flex flex-col gap-1 rounded bg-stone-50 p-2">
          <span class="field-label">{CORNER_NAMES[i]}</span>
          <select
            class="input"
            value={corner.kind}
            onchange={(e) => setCorner(i, e.currentTarget.value as Corner['kind'])}
          >
            <option value="square">直角</option>
            <option value="radius">圆角 R</option>
            <option value="chamfer">倒角 C</option>
          </select>
          {#if corner.kind === 'radius'}
            <Num label="R" bind:value={corner.r} min={0} />
          {:else if corner.kind === 'chamfer'}
            <Num label="C" bind:value={corner.c} min={0} />
          {/if}
        </div>
      {/each}
    </div>
  </section>
{/if}

<section class="panel">
  <div class="flex items-center justify-between">
    <h2 class="panel-title">边缘加工</h2>
    {#if doc.outline.kind === 'rect'}
      <button class="btn mb-2 px-2 py-0.5 text-xs" onclick={copyEdgeToAll}>前边应用到四边</button>
    {/if}
  </div>
  {#if doc.outline.kind === 'rect'}
    <div class="grid2">
      {#each SIDES as [side, label] (side)}
        <div class="flex flex-col gap-1 rounded bg-stone-50 p-2">
          <span class="field-label">{label}</span>
          <ProfileEdit bind:profile={doc.edges[side]} />
        </div>
      {/each}
    </div>
  {:else}
    <div class="rounded bg-stone-50 p-2">
      <span class="field-label">周边</span>
      <ProfileEdit bind:profile={doc.edges.front} />
    </div>
  {/if}
</section>

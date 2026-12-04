<script lang="ts">
import {
  createFeature,
  FEATURE_LABEL,
  type Feature,
  type FeatureKind,
  featureCallout,
  newId,
} from '../../features';
import { outlineSize } from '../../geometry/outline';
import type { SlabDocument } from '../../model/document';
import type { Face, Side } from '../../model/types';
import Num from '../Num.svelte';

interface Props {
  doc: SlabDocument;
  selected: string | null;
}
let { doc = $bindable(), selected = $bindable() }: Props = $props();

const KINDS = Object.entries(FEATURE_LABEL) as Array<[FeatureKind, string]>;
const FACES: Array<[Face, string]> = [
  ['through', '贯穿'],
  ['top', '正面'],
  ['bottom', '反面'],
];
const SIDE_LABEL: Record<Side, string> = {
  front: '前边',
  back: '后边',
  left: '左边',
  right: '右边',
};

const index = $derived(doc.features.findIndex((f) => f.id === selected));

function add(kind: FeatureKind) {
  const f = createFeature(kind, outlineSize(doc));
  doc.features.push(f);
  selected = f.id;
}

function remove(i: number) {
  doc.features.splice(i, 1);
  selected = null;
}

function duplicate(i: number) {
  const src = doc.features[i];
  if (!src) return;
  const copy = JSON.parse(JSON.stringify(src)) as Feature;
  copy.id = newId();
  copy.placement.x.offset += 50;
  doc.features.splice(i + 1, 0, copy);
  selected = copy.id;
}

function toggleArray(f: Feature, on: boolean) {
  f.array = on ? { countX: 2, countY: 1, pitchX: 100, pitchY: 100 } : undefined;
}
</script>

<section class="panel">
  <h2 class="panel-title">开槽与开孔</h2>
  <div class="mb-2 flex flex-wrap gap-1">
    {#each KINDS as [kind, label] (kind)}
      <button class="btn px-2 py-0.5 text-xs" onclick={() => add(kind)}>＋{label}</button>
    {/each}
  </div>

  {#if doc.features.length === 0}
    <p class="text-xs text-stone-400">还没有特征，点上面的按钮添加。</p>
  {:else}
    <ul class="mb-2 flex flex-col gap-0.5">
      {#each doc.features as f (f.id)}
        <li>
          <button
            class="w-full rounded px-2 py-1 text-left text-sm {f.id === selected
              ? 'bg-sky-100 text-sky-900'
              : 'hover:bg-stone-100'}"
            onclick={() => (selected = f.id === selected ? null : f.id)}
          >
            <span class="font-medium">{f.label || FEATURE_LABEL[f.kind]}</span>
            <span class="ml-1 text-xs text-stone-500">{featureCallout(f)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if index >= 0 && doc.features[index]}
    {@const f = doc.features[index]}
    <div class="flex flex-col gap-2 rounded border border-sky-200 bg-sky-50/40 p-2">
      <div class="grid2">
        <label class="field">
          <span class="field-label">名称</span>
          <input class="input" bind:value={f.label} placeholder={FEATURE_LABEL[f.kind]} />
        </label>
        <label class="field">
          <span class="field-label">所在面</span>
          <select class="input" bind:value={f.face}>
            {#each FACES as [v, l] (v)}<option value={v}>{l}</option>{/each}
          </select>
        </label>
      </div>
      {#if f.face !== 'through'}
        <Num
          label="深度"
          bind:value={() => f.depth ?? 0, (v) => (f.depth = v)}
          min={0}
          max={doc.thickness}
          step={0.5}
        />
      {/if}

      <span class="field-label mt-1 font-medium text-stone-700">尺寸</span>
      {#if f.kind === 'hole'}
        <Num label="孔径 Ø" bind:value={f.params.diameter} min={0.1} />
        <label class="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!f.params.countersink}
            onchange={(e) =>
              (f.params.countersink = e.currentTarget.checked
                ? { diameter: f.params.diameter * 2, angle: 90, side: 'top' }
                : undefined)}
          />
          沉头
        </label>
        {#if f.params.countersink}
          <div class="grid grid-cols-3 gap-2">
            <Num label="沉头 Ø" bind:value={f.params.countersink.diameter} min={0.1} />
            <Num label="角度" unit="°" bind:value={f.params.countersink.angle} min={1} max={179} />
            <label class="field">
              <span class="field-label">开在</span>
              <select class="input" bind:value={f.params.countersink.side}>
                <option value="top">正面</option>
                <option value="bottom">反面</option>
              </select>
            </label>
          </div>
        {/if}
      {:else if f.kind === 'slot' || f.kind === 'channel'}
        <div class="grid2">
          <Num label="长" bind:value={f.params.length} min={0.1} />
          <Num label="宽" bind:value={f.params.width} min={0.1} />
        </div>
      {:else if f.kind === 'rectCut'}
        <div class="grid grid-cols-3 gap-2">
          <Num label="宽" bind:value={f.params.width} min={0.1} />
          <Num label="高" bind:value={f.params.height} min={0.1} />
          <Num label="圆角 R" bind:value={f.params.cornerRadius} min={0} />
        </div>
      {:else if f.kind === 'notch'}
        <label class="field">
          <span class="field-label">所在边</span>
          <select class="input" bind:value={f.params.side}>
            {#each Object.entries(SIDE_LABEL) as [v, l] (v)}<option value={v}>{l}</option>{/each}
          </select>
        </label>
        <div class="grid grid-cols-3 gap-2">
          <Num label="沿边宽" bind:value={f.params.width} min={0.1} />
          <Num label="切入深" bind:value={f.params.depth} min={0.1} />
          <Num label="内角 R" bind:value={f.params.cornerRadius} min={0} />
        </div>
      {/if}

      <span class="field-label mt-1 font-medium text-stone-700">定位（到中心）</span>
      {#if f.kind !== 'notch' || f.params.side === 'front' || f.params.side === 'back'}
        <div class="grid2">
          <label class="field">
            <span class="field-label">横向基准</span>
            <select class="input" bind:value={f.placement.x.from}>
              <option value="left">距左边</option>
              <option value="right">距右边</option>
              <option value="center">距中线</option>
            </select>
          </label>
          <Num label="距离" bind:value={f.placement.x.offset} />
        </div>
      {/if}
      {#if f.kind !== 'notch' || f.params.side === 'left' || f.params.side === 'right'}
        <div class="grid2">
          <label class="field">
            <span class="field-label">纵向基准</span>
            <select class="input" bind:value={f.placement.y.from}>
              <option value="front">距前边</option>
              <option value="back">距后边</option>
              <option value="center">距中线</option>
            </select>
          </label>
          <Num label="距离" bind:value={f.placement.y.offset} />
        </div>
      {/if}
      {#if f.kind !== 'notch' && f.kind !== 'hole'}
        <Num label="旋转" unit="°" bind:value={f.placement.rotation} step={15} />
      {/if}

      <label class="mt-1 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={!!f.array}
          onchange={(e) => toggleArray(f, e.currentTarget.checked)}
        />
        阵列
      </label>
      {#if f.array}
        <div class="grid2">
          <Num label="横向个数" unit="个" bind:value={f.array.countX} min={1} />
          <Num label="横向间距" bind:value={f.array.pitchX} />
          <Num label="纵向个数" unit="个" bind:value={f.array.countY} min={1} />
          <Num label="纵向间距" bind:value={f.array.pitchY} />
        </div>
        <p class="text-xs text-stone-400">间距为正时向右 / 向后排列，为负时反向。</p>
      {/if}

      <div class="mt-1 flex gap-2">
        <button class="btn" onclick={() => duplicate(index)}>复制</button>
        <button class="btn text-red-600" onclick={() => remove(index)}>删除</button>
      </div>
    </div>
  {/if}
</section>

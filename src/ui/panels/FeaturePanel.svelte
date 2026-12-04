<script lang="ts">
import {
  createFeature,
  EDGE_CAPABLE,
  edgeOf,
  FEATURE_LABEL,
  type Feature,
  type FeatureKind,
  featureCallout,
  liftFrameIssues,
  newId,
  placementAxes,
} from '../../features';
import { outlineSize } from '../../geometry/outline';
import type { Board } from '../../model/document';
import type { Face, Side } from '../../model/types';
import Num from '../Num.svelte';

interface Props {
  doc: Board;
  selected: string | null;
}
let { doc = $bindable(), selected = $bindable() }: Props = $props();

/** 按用途分组的新增按钮 */
const GROUPS: Array<{ title: string; kinds: FeatureKind[] }> = [
  { title: '开孔开槽', kinds: ['hole', 'slot', 'rectCut', 'trapezoid', 'channel'] },
  { title: '底面结构', kinds: ['dovetail', 'liftFrame'] },
];
const FACES: Array<[Face, string]> = [
  ['through', '贯穿'],
  ['top', '正面'],
  ['bottom', '反面'],
];
const SIDE_LABEL: Record<Side, string> = {
  front: '前沿',
  back: '后沿',
  left: '左沿',
  right: '右沿',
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

function setEdge(f: Feature, v: string) {
  f.edge = v === 'inside' ? undefined : (v as Side);
}
</script>

<section class="panel">
  <h2 class="panel-title">开槽、开孔与底面结构</h2>
  {#each GROUPS as g (g.title)}
    <div class="mb-1.5 flex flex-wrap items-center gap-1">
      <span class="w-14 shrink-0 text-xs text-stone-500">{g.title}</span>
      {#each g.kinds as kind (kind)}
        <button class="btn px-2 py-0.5 text-xs" onclick={() => add(kind)}
          >＋{FEATURE_LABEL[kind]}</button
        >
      {/each}
    </div>
  {/each}

  {#if doc.features.length === 0}
    <p class="text-xs text-stone-400">还没有特征，点上面的按钮添加。</p>
  {:else}
    <ul class="my-2 flex flex-col gap-0.5">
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
    {@const edge = edgeOf(f)}
    {@const axes = placementAxes(f)}
    <div class="flex flex-col gap-2 rounded border border-sky-200 bg-sky-50/40 p-2">
      <div class="grid2">
        <label class="field">
          <span class="field-label">名称</span>
          <input class="input" bind:value={f.label} placeholder={FEATURE_LABEL[f.kind]} />
        </label>
        {#if f.kind !== 'liftFrame' && f.kind !== 'dovetail'}
          <label class="field">
            <span class="field-label">所在面</span>
            <select class="input" bind:value={f.face}>
              {#each FACES as [v, l] (v)}<option value={v}>{l}</option>{/each}
            </select>
          </label>
        {/if}
      </div>

      {#if EDGE_CAPABLE.has(f.kind)}
        <label class="field">
          <span class="field-label">位置</span>
          <select
            class="input"
            value={f.edge ?? 'inside'}
            onchange={(e) => setEdge(f, e.currentTarget.value)}
          >
            <option value="inside">板内（封闭槽）</option>
            {#each Object.entries(SIDE_LABEL) as [v, l] (v)}
              <option value={v}>开在{l}（半开口）</option>
            {/each}
          </select>
        </label>
      {/if}

      {#if f.face !== 'through'}
        <Num
          label={f.kind === 'dovetail' ? '槽深' : f.kind === 'liftFrame' ? '螺丝孔深' : '深度'}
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
      {:else if f.kind === 'slot'}
        <div class="grid2">
          {#if edge}
            <Num label="开口宽（沿边）" bind:value={f.params.width} min={0.1} />
            <Num label="切入深" bind:value={f.params.length} min={0.1} />
          {:else}
            <Num label="长" bind:value={f.params.length} min={0.1} />
            <Num label="宽" bind:value={f.params.width} min={0.1} />
          {/if}
        </div>
        <p class="text-xs text-stone-400">
          {edge ? '内端为半圆，即半个腰型槽开在桌沿。' : '两端半圆的胶囊形。'}
        </p>
      {:else if f.kind === 'channel'}
        <div class="grid2">
          <Num label="长" bind:value={f.params.length} min={0.1} />
          <Num label="宽" bind:value={f.params.width} min={0.1} />
        </div>
      {:else if f.kind === 'rectCut'}
        <div class="grid grid-cols-3 gap-2">
          <Num label={edge ? '开口宽' : '宽'} bind:value={f.params.width} min={0.1} />
          <Num label={edge ? '切入深' : '高'} bind:value={f.params.height} min={0.1} />
          <Num label="圆角 R" bind:value={f.params.cornerRadius} min={0} />
        </div>
      {:else if f.kind === 'trapezoid'}
        <div class="grid grid-cols-3 gap-2">
          <Num label={edge ? '桌沿口宽' : '前底宽'} bind:value={f.params.width1} min={0} />
          <Num label={edge ? '内侧宽' : '后底宽'} bind:value={f.params.width2} min={0} />
          <Num label={edge ? '切入深' : '高'} bind:value={f.params.height} min={0.1} />
        </div>
      {:else if f.kind === 'dovetail'}
        <label class="field">
          <span class="field-label">走向</span>
          <select class="input" bind:value={f.params.direction}>
            <option value="y">前后走向（横跨板深）</option>
            <option value="x">左右走向（横跨板宽）</option>
          </select>
        </label>
        <div class="grid2">
          <Num label="槽口宽（窄）" bind:value={f.params.openWidth} min={0.1} />
          <Num label="槽底宽（宽）" bind:value={f.params.baseWidth} min={0.1} />
          <Num
            label={f.params.direction === 'y' ? '距前边止' : '距左边止'}
            bind:value={f.params.stopStart}
            min={0}
          />
          <Num
            label={f.params.direction === 'y' ? '距后边止' : '距右边止'}
            bind:value={f.params.stopEnd}
            min={0}
          />
          <Num label="加强筋露出高" bind:value={f.params.battenHeight} min={0} />
        </div>
        <p class="text-xs text-stone-400">止位填 0 表示槽通到板边，加强筋从这一端推入。</p>
      {:else if f.kind === 'liftFrame'}
        {@const issues = liftFrameIssues(f.params, outlineSize(doc), doc.thickness, f.depth ?? 0)}
        <span class="field-label">上支架（左右两侧对称）</span>
        <div class="grid2">
          <Num label="支架长（前后）" bind:value={f.params.bracketLength} min={1} />
          <Num label="支架宽" bind:value={f.params.bracketWidth} min={1} />
          <Num label="支架中心距左右边" bind:value={f.params.sideInset} min={0} />
          <Num label="支架前端距前边" bind:value={f.params.frontGap} min={0} />
        </div>
        <span class="field-label">立柱</span>
        <div class="grid2">
          <label class="field">
            <span class="field-label">截面</span>
            <select class="input" bind:value={f.params.columnShape}>
              <option value="rect">方柱</option>
              <option value="round">圆柱</option>
            </select>
          </label>
          <Num label="立柱中心距支架前端" bind:value={f.params.columnOffset} min={0} />
          {#if f.params.columnShape === 'round'}
            <Num label="直径" bind:value={f.params.columnX} min={1} />
          {:else}
            <Num label="宽（左右）" bind:value={f.params.columnX} min={1} />
            <Num label="深（前后）" bind:value={f.params.columnY} min={1} />
          {/if}
        </div>
        <span class="field-label">支架螺丝孔（每侧，沿支架中心线居中）</span>
        <div class="grid grid-cols-3 gap-2">
          <Num label="个数" unit="个" bind:value={f.params.holeCount} min={0} />
          <Num label="孔距" bind:value={f.params.holePitch} min={0} />
          <Num label="孔径 Ø" bind:value={f.params.holeDiameter} min={0.1} step={0.5} />
        </div>
        <label class="flex items-center gap-2 text-sm">
          <input type="checkbox" bind:checked={f.params.beam} />
          画横梁
        </label>
        {#if f.params.beam}
          <span class="field-label">横梁螺丝孔（左右各一组，从该侧支架中心向内量；组内沿前后排在横梁上下）</span>
          <div class="grid2">
            <Num label="横梁宽" bind:value={f.params.beamWidth} min={1} />
            <Num label="距支架中心" bind:value={f.params.beamHoleOffset} min={0} />
            <Num label="每组个数" unit="个" bind:value={f.params.beamHoleCount} min={0} />
            <Num label="组内前后孔距" bind:value={f.params.beamHolePitch} min={0} />
            <Num label="孔径 Ø" bind:value={f.params.beamHoleDiameter} min={0.1} step={0.5} />
          </div>
        {/if}
        <div class="grid2">
          <Num label="可调最小中心距" bind:value={f.params.spanMin} min={0} />
          <Num label="可调最大中心距" bind:value={f.params.spanMax} min={0} />
        </div>
        {#if issues.length > 0}
          <ul class="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
            {#each issues as msg (msg)}<li>⚠ {msg}</li>{/each}
          </ul>
        {/if}
        <p class="text-xs text-stone-400">
          尺寸按所购桌架的安装图填写；图纸只在反面视图标出落位和螺丝孔。
        </p>
      {/if}

      {#if axes.x || axes.y}
        <span class="field-label mt-1 font-medium text-stone-700">定位（到中心）</span>
      {/if}
      {#if axes.x}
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
      {#if axes.y}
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
      {#if !edge && (f.kind === 'slot' || f.kind === 'rectCut' || f.kind === 'trapezoid' || f.kind === 'channel')}
        <Num label="旋转" unit="°" bind:value={f.placement.rotation} step={15} />
      {/if}

      {#if f.kind !== 'liftFrame'}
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
      {/if}

      <div class="mt-1 flex gap-2">
        <button class="btn" onclick={() => duplicate(index)}>复制</button>
        <button class="btn text-red-600" onclick={() => remove(index)}>删除</button>
      </div>
    </div>
  {/if}
</section>

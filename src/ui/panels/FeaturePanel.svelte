<script lang="ts">
import {
  createFeature,
  defaultSpan,
  EDGE_CAPABLE,
  edgeOf,
  FEATURE_LABEL,
  type Feature,
  type FeatureKind,
  featureCallout,
  LIFT_FRAME_PRESETS,
  liftFrameIssues,
  newId,
  placementAxes,
  referenceBox,
  resolvePlacement,
} from '../../features';
import { outlineSize } from '../../geometry/outline';
import type { Board } from '../../model/document';
import type { Face, Side } from '../../model/types';
import { referenceIssues } from '../../views/interference';
import Num from '../Num.svelte';

interface Props {
  doc: Board;
  selected: string | null;
}
let { doc = $bindable(), selected = $bindable() }: Props = $props();

/** 横向、纵向定位的选项 */
const AXES = [
  {
    key: 'x',
    name: '横向',
    options: [
      ['left', '距左边'],
      ['right', '距右边'],
      ['center', '距中线'],
    ],
  },
  {
    key: 'y',
    name: '纵向',
    options: [
      ['front', '距前边'],
      ['back', '距后边'],
      ['center', '距中线'],
    ],
  },
] as const;

/** 开启居中：对齐板的中线，板尺寸变化后仍居中；关闭时从左 / 前边量，保持当前位置不跳 */
function setCentered(f: Feature, key: 'x' | 'y', on: boolean) {
  const pos = Math.round(resolvePlacement(f.placement, outlineSize(doc))[key] * 10) / 10;
  if (key === 'x')
    f.placement.x = on ? { from: 'center', offset: 0 } : { from: 'left', offset: pos };
  else f.placement.y = on ? { from: 'center', offset: 0 } : { from: 'front', offset: pos };
}

/** 按型号填入桌架参数，外沿距按板宽重新选一个可调范围内的值 */
function applyPreset(f: Feature, name: string) {
  const p = LIFT_FRAME_PRESETS[name];
  if (f.kind !== 'liftFrame' || !p) return;
  f.params = {
    ...p,
    holeSpacings: [...p.holeSpacings],
    span: defaultSpan(outlineSize(doc).width, p.spanMin, p.spanMax),
  };
}

/** 按用途分组的新增按钮 */
const GROUPS: Array<{ title: string; kinds: FeatureKind[] }> = [
  { title: '开孔开槽', kinds: ['hole', 'slot', 'rectCut', 'trapezoid', 'channel'] },
  { title: '底面结构', kinds: ['batten', 'liftFrame'] },
  { title: '参考', kinds: ['reference'] },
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

/** 换成自定义形状时，用当前形状的外框作为起始顶点 */
function setRefShape(f: Feature, shape: 'rect' | 'circle' | 'polygon') {
  if (f.kind !== 'reference') return;
  if (shape === 'polygon' && f.params.shape !== 'polygon') {
    const b = referenceBox(f.params);
    f.params.points = [
      { x: b.x0, y: b.y0 },
      { x: b.x1, y: b.y0 },
      { x: b.x1, y: b.y1 },
      { x: b.x0, y: b.y1 },
    ];
  }
  f.params.shape = shape;
}

/** 在第 i 个顶点后面插一个点（取它和下一个顶点的中点） */
function insertPoint(f: Feature, i: number) {
  if (f.kind !== 'reference') return;
  const ps = f.params.points;
  const a = ps[i];
  const b = ps[(i + 1) % ps.length];
  if (!a || !b) return;
  ps.splice(i + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
}

function toggleArray(f: Feature, on: boolean) {
  f.array = on ? { countX: 2, countY: 1, pitchX: 100, pitchY: 100 } : undefined;
}

function setEdge(f: Feature, v: string) {
  f.edge = v === 'inside' ? undefined : (v as Side);
}

/** 线条颜色常用色，黑色即默认 */
const LINE_COLORS: Array<[string, string]> = [
  ['#000000', '黑（默认）'],
  ['#dc2626', '红'],
  ['#2563eb', '蓝'],
  ['#16a34a', '绿'],
  ['#ea580c', '橙'],
  ['#9333ea', '紫'],
];

/** 恢复部件的自带尺寸，连同图上单独删掉的 */
function showDims(f: Feature) {
  f.hideDims = undefined;
  if (doc.hiddenDims?.length) {
    doc.hiddenDims = doc.hiddenDims.filter((k) => !k.includes(`/${f.id}:`));
  }
}

/** 部件尺寸整体贴着画或排到板外，清掉单道的设置 */
function setNear(f: Feature, on: boolean) {
  f.dimNear = on || undefined;
  const mine = ([k]: [string, unknown]) => !k.includes(`/${f.id}:`);
  if (doc.dimNear) doc.dimNear = Object.fromEntries(Object.entries(doc.dimNear).filter(mine));
  if (doc.dimAt) doc.dimAt = Object.fromEntries(Object.entries(doc.dimAt).filter(mine));
}
</script>

<section class="panel">
  <h2 class="panel-title">开槽、开孔、底面结构与参考物</h2>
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
        <li class="flex items-center gap-0.5">
          <button
            class="min-w-0 flex-1 rounded px-2 py-1 text-left text-sm {f.id === selected
              ? 'bg-sky-100 text-sky-900'
              : 'hover:bg-stone-100'} {f.hidden ? 'opacity-50' : ''}"
            onclick={() => (selected = f.id === selected ? null : f.id)}
          >
            {#if f.color}<span
                class="mr-1 inline-block h-2.5 w-2.5 rounded-full align-middle"
                style="background: {f.color}"
              ></span>{/if}<span class="font-medium {f.hidden ? 'line-through' : ''}"
              >{f.label || FEATURE_LABEL[f.kind]}</span
            >
            <span class="ml-1 text-xs text-stone-500">{featureCallout(f)}</span>
          </button>
          <button
            class="shrink-0 rounded px-1.5 py-1 text-xs {f.hidden
              ? 'text-stone-400 hover:bg-stone-100'
              : 'text-stone-600 hover:bg-stone-100'}"
            aria-pressed={!!f.hidden}
            aria-label="{f.hidden ? '显示' : '隐藏'}「{f.label || FEATURE_LABEL[f.kind]}」"
            title={f.hidden
              ? '在图上显示'
              : '图上不画这个部件，连同它的尺寸、引出文字和量到它的自定义尺寸'}
            onclick={() => {
              f.hidden = !f.hidden || undefined;
            }}>{f.hidden ? '显示' : '隐藏'}</button
          >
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
        {#if f.kind === 'reference'}
          <label class="field">
            <span class="field-label">放在</span>
            <select class="input" bind:value={f.face}>
              <option value="top">正面（桌面上）</option>
              <option value="bottom">反面（桌板下）</option>
            </select>
          </label>
        {:else if f.kind !== 'liftFrame' && f.kind !== 'batten'}
          <label class="field">
            <span class="field-label">所在面</span>
            <select class="input" bind:value={f.face}>
              {#each FACES as [v, l] (v)}<option value={v}>{l}</option>{/each}
            </select>
          </label>
        {/if}
      </div>

      <div class="flex items-center gap-2 text-sm">
        {#if f.hideDims}
          <span class="text-xs text-stone-500">图上已清空这个部件的尺寸</span>
          <button class="btn px-2 py-0.5 text-xs" onclick={() => showDims(f)}>恢复尺寸</button>
        {:else}
          <button class="btn px-2 py-0.5 text-xs" onclick={() => (f.hideDims = true)}
            >清空这个部件的尺寸</button
          >
        {/if}
      </div>

      {#if !f.hideDims}
        <label class="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!f.dimNear}
            onchange={(e) => setNear(f, e.currentTarget.checked)}
          />
          尺寸贴着部件画（不排到板外）
        </label>
      {/if}

      {#if !edge && !f.hideDims}
        <label class="field">
          <span class="field-label">图上尺寸标在</span>
          <select
            class="input"
            aria-label="图上尺寸标在"
            value={f.dimSide ?? 'auto'}
            onchange={(e) => {
              const v = e.currentTarget.value;
              f.dimSide = v === 'left' || v === 'right' ? v : undefined;
            }}
          >
            <option value="auto">自动（按定位参考边）</option>
            <option value="left">图上左侧</option>
            <option value="right">图上右侧</option>
          </select>
        </label>
      {/if}

      <div class="field">
        <span class="field-label">线条颜色</span>
        <div class="flex items-center gap-1.5">
          {#each LINE_COLORS as [c, name] (c)}
            <button
              class="h-5 w-5 rounded-full border {(f.color ?? '#000000') === c
                ? 'ring-2 ring-sky-500 ring-offset-1'
                : 'border-stone-300'}"
              style="background: {c}"
              title={name}
              aria-label="线条颜色 {name}"
              onclick={() => (f.color = c === '#000000' ? undefined : c)}
            ></button>
          {/each}
          <input
            type="color"
            class="h-6 w-8 cursor-pointer rounded border border-stone-300 bg-white p-0"
            aria-label="自定义线条颜色"
            title="自定义颜色"
            value={f.color ?? '#000000'}
            oninput={(e) => {
              const c = e.currentTarget.value;
              f.color = c === '#000000' ? undefined : c;
            }}
          />
        </div>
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

      {#if f.face !== 'through' && f.kind !== 'batten' && f.kind !== 'liftFrame' && f.kind !== 'reference'}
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
      {:else if f.kind === 'batten'}
        <label class="field">
          <span class="field-label">方向</span>
          <select class="input" bind:value={f.params.direction}>
            <option value="y">前后方向</option>
            <option value="x">左右方向</option>
          </select>
        </label>
        <div class="grid2">
          <Num label="长" bind:value={f.params.length} min={1} />
          <Num label="宽" bind:value={f.params.width} min={1} />
        </div>
        <label class="flex items-center gap-2 text-sm">
          <input type="checkbox" bind:checked={f.params.symmetric} />
          左右对称各一条（改一条两条同步）
        </label>
      {:else if f.kind === 'reference'}
        {@const issues = referenceIssues(doc, f)}
        <label class="field">
          <span class="field-label">形状</span>
          <select
            class="input"
            aria-label="参考物形状"
            value={f.params.shape}
            onchange={(e) => setRefShape(f, e.currentTarget.value as 'rect' | 'circle' | 'polygon')}
          >
            <option value="rect">矩形</option>
            <option value="circle">圆形</option>
            <option value="polygon">自定义形状（按顶点）</option>
          </select>
        </label>
        {#if f.params.shape === 'rect'}
          <div class="grid grid-cols-3 gap-2">
            <Num label="宽（左右）" bind:value={f.params.width} min={1} />
            <Num label="深（前后）" bind:value={f.params.height} min={1} />
            <Num label="圆角 R" bind:value={f.params.cornerRadius} min={0} />
          </div>
        {:else if f.params.shape === 'circle'}
          <Num label="直径 Ø" bind:value={f.params.diameter} min={1} />
        {:else}
          <span class="field-label"
            >顶点（相对定位点：x 向右为正，y 向后为正；按顺序连成一圈）</span
          >
          <div class="flex flex-col gap-1">
            {#each f.params.points as _, j (j)}
              <div class="grid grid-cols-[1.5rem_1fr_1fr_auto] items-end gap-1">
                <span class="mb-1.5 text-xs text-stone-500">{j + 1}</span>
                <Num
                  label="x"
                  bind:value={
                    () => f.params.points[j]?.x ?? 0,
                    (v) => {
                      const q = f.params.points[j];
                      if (q) q.x = v;
                    }
                  }
                />
                <Num
                  label="y"
                  bind:value={
                    () => f.params.points[j]?.y ?? 0,
                    (v) => {
                      const q = f.params.points[j];
                      if (q) q.y = v;
                    }
                  }
                />
                <div class="mb-0.5 flex gap-0.5">
                  <button
                    class="btn px-1 py-0.5 text-xs"
                    title="在这个点后面加一个点"
                    aria-label="在第 {j + 1} 个点后加点"
                    onclick={() => insertPoint(f, j)}>＋</button
                  >
                  <button
                    class="btn px-1 py-0.5 text-xs"
                    title="删除这个点"
                    aria-label="删除第 {j + 1} 个点"
                    disabled={f.params.points.length <= 3}
                    onclick={() => f.params.points.splice(j, 1)}>✕</button
                  >
                </div>
              </div>
            {/each}
          </div>
        {/if}
        {#if issues.length > 0}
          <ul class="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800" data-testid="ref-issues">
            {#each issues as msg (msg)}<li>⚠ {msg}</li>{/each}
          </ul>
        {:else}
          <p class="text-xs text-emerald-700" data-testid="ref-issues">✓ 没有和同一面的部件重叠</p>
        {/if}
        <p class="text-xs text-stone-400">
          参考物不加工，只用双点划线画出占地范围，伸出板边也照画。定位是形状的中心（自定义形状是顶点的原点）。
        </p>
      {:else if f.kind === 'liftFrame'}
        {@const issues = liftFrameIssues(f.params, outlineSize(doc))}
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="field-label">按型号填入</span>
          {#each Object.keys(LIFT_FRAME_PRESETS) as name (name)}
            <button class="btn px-2 py-0.5 text-xs" onclick={() => applyPreset(f, name)}
              >{name}</button
            >
          {/each}
        </div>
        <p class="text-xs text-stone-400">整个桌架在板上居中，前后左右对称。</p>
        <span class="field-label">两侧支架</span>
        <div class="grid grid-cols-3 gap-2">
          <Num
            label="外沿距（选定）"
            bind:value={f.params.span}
            min={f.params.spanMin}
            max={f.params.spanMax}
            step={5}
          />
          <Num label="可调最小" bind:value={f.params.spanMin} min={0} />
          <Num label="可调最大" bind:value={f.params.spanMax} min={0} />
        </div>
        <div class="grid2">
          <Num label="侧支架总长" bind:value={f.params.bracketLength} min={1} />
          <Num label="侧支架宽" bind:value={f.params.bracketWidth} min={1} />
          <Num label="孔线距外沿" bind:value={f.params.holeLineInset} min={0} step={0.5} />
        </div>
        <span class="field-label">支架螺丝孔（以支架中点对称，每项为一对孔的间距；0 为中点单孔）</span>
        <div class="grid grid-cols-3 gap-2">
          {#each f.params.holeSpacings as _, j (j)}
            <div class="flex items-end gap-0.5">
              <Num
                label="第 {j + 1} 对间距"
                bind:value={
                  () => f.params.holeSpacings[j] ?? 0, (v) => (f.params.holeSpacings[j] = v)
                }
                min={0}
                step={0.5}
              />
              <button
                class="btn mb-0.5 px-1 py-0.5 text-xs"
                title="删除这对孔"
                onclick={() => f.params.holeSpacings.splice(j, 1)}>✕</button
              >
            </div>
          {/each}
          <button
            class="btn self-end text-xs"
            onclick={() =>
              f.params.holeSpacings.push(
                Math.min(f.params.bracketLength - 20, Math.max(0, ...f.params.holeSpacings) + 100),
              )}>＋ 一对孔</button
          >
        </div>
        <span class="field-label">立柱（在支架中点）</span>
        <div class="grid grid-cols-3 gap-2">
          <label class="field">
            <span class="field-label">截面</span>
            <select class="input" bind:value={f.params.columnShape}>
              <option value="rect">方柱</option>
              <option value="round">圆柱</option>
            </select>
          </label>
          {#if f.params.columnShape === 'round'}
            <Num label="直径" bind:value={f.params.columnX} min={1} />
          {:else}
            <Num label="宽（左右）" bind:value={f.params.columnX} min={1} />
            <Num label="深（前后）" bind:value={f.params.columnY} min={1} />
          {/if}
        </div>
        <label class="flex items-center gap-2 text-sm">
          <input type="checkbox" bind:checked={f.params.beam} />
          画横梁
        </label>
        {#if f.params.beam}
          <span class="field-label">横梁螺丝孔（左右各一组，从该侧支架孔线向内量；组内沿前后排在横梁上下）</span>
          <div class="grid2">
            <Num label="距支架孔线" bind:value={f.params.beamHoleOffset} min={0} step={0.5} />
            <Num label="每组个数" unit="个" bind:value={f.params.beamHoleCount} min={0} />
            <Num label="组内前后孔距" bind:value={f.params.beamHolePitch} min={0} step={0.5} />
            <Num label="横梁宽" bind:value={f.params.beamWidth} min={1} />
          </div>
        {/if}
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
      {#each AXES as ax (ax.key)}
        {#if axes[ax.key]}
          {@const pl = f.placement[ax.key]}
          {@const centered = pl.from === 'center' && pl.offset === 0}
          <div class="grid grid-cols-[auto_1fr_1fr] items-end gap-2">
            <label class="mb-1.5 flex items-center gap-1 text-sm whitespace-nowrap">
              <input
                type="checkbox"
                checked={centered}
                aria-label="{ax.name}居中"
                onchange={(e) => setCentered(f, ax.key, e.currentTarget.checked)}
              />
              {ax.name}居中
            </label>
            {#if !centered}
              <label class="field">
                <span class="field-label">{ax.name}基准</span>
                <select class="input" bind:value={f.placement[ax.key].from}>
                  {#each ax.options as [v, l] (v)}<option value={v}>{l}</option>{/each}
                </select>
              </label>
              <Num label="距离" bind:value={f.placement[ax.key].offset} />
            {/if}
          </div>
        {/if}
      {/each}
      {#if !edge && (f.kind === 'slot' || f.kind === 'rectCut' || f.kind === 'trapezoid' || f.kind === 'channel' || (f.kind === 'reference' && f.params.shape !== 'circle'))}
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

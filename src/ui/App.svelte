<script lang="ts">
import { onMount } from 'svelte';
import { Editor } from '../editor/store.svelte';
import {
  baseName,
  exportJson,
  exportPdf,
  exportPng,
  exportSvg,
  parseProject,
  rasterDpi,
} from '../export';
import { newId } from '../features';
import { paperToBoard, renderSheet } from '../sheet';
import { SyncStore } from '../sync/store.svelte';
import BoardTabs from './BoardTabs.svelte';
import DimensionPanel from './panels/DimensionPanel.svelte';
import FeaturePanel from './panels/FeaturePanel.svelte';
import ShapePanel from './panels/ShapePanel.svelte';
import TitlePanel from './panels/TitlePanel.svelte';
import SheetViewer from './SheetViewer.svelte';
import SyncControl from './SyncControl.svelte';

const editor = new Editor();
const sync = new SyncStore(editor);
onMount(() => void sync.init());
// 屏幕放大查看时标注按 1/放大倍数 重新生成，使文字、箭头在屏幕上保持原大小；
// 缩放停下后再重新生成，避免捏合过程中频繁重排
let zoom = $state(1);
let measuring = $state(false);
let settledZoom = $state(1);
$effect(() => {
  const z = zoom;
  const t = setTimeout(() => {
    settledZoom = z;
  }, 150);
  return () => clearTimeout(t);
});
const sheet = $derived(renderSheet(editor.board, 1 / Math.max(1, settledZoom)));
/** 导出时的标注倍率：0 跟随当前查看倍率，否则为百分比；标注按此倍率缩小，与在该倍率下看到的一致 */
const EXPORT_ZOOMS = [100, 150, 200, 300, 400, 500, 600, 700, 800];
let exportPct = $state(Number(localStorage.getItem('slabdraft.exportZoom') ?? 100) || 0);
$effect(() => {
  localStorage.setItem('slabdraft.exportZoom', String(exportPct));
});
const exportZoom = $derived(Math.max(1, exportPct === 0 ? settledZoom : exportPct / 100));
const exportSheet = (b = editor.board) => renderSheet(b, 1 / exportZoom);
let message = $state<{ kind: 'error' | 'info'; text: string } | null>(null);
let busy = $state(false);
let fileInput: HTMLInputElement;

// 项目变化后防抖记入历史并自动保存
$effect(() => {
  JSON.stringify(editor.project);
  editor.active;
  const timer = setTimeout(() => editor.record(), 400);
  return () => clearTimeout(timer);
});

function flash(kind: 'error' | 'info', text: string) {
  message = { kind, text };
  setTimeout(() => {
    if (message?.text === text) message = null;
  }, 4000);
}

async function run(task: () => Promise<void> | void) {
  busy = true;
  try {
    await task();
  } catch (e) {
    flash('error', e instanceof Error ? e.message : String(e));
  } finally {
    busy = false;
  }
}

async function openFile(e: Event) {
  const input = e.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  await run(async () => {
    editor.replace(parseProject(await file.text()));
    flash('info', `已打开 ${file.name}`);
  });
}

function newDoc() {
  if (confirm('新建会清空当前项目的所有桌板（可撤销），继续吗？')) editor.reset();
}

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
  e.preventDefault();
  if (e.shiftKey) editor.redo();
  else editor.undo();
}

const name = $derived(baseName(editor.board));
const projectName = $derived(baseName(editor.project.boards[0] ?? editor.board));

/** 导出全部桌板为多页 PDF */
async function pdfAll() {
  const sheets = editor.project.boards.map((b) => exportSheet(b));
  await exportPdf(sheets, editor.project.boards.length > 1 ? projectName : name, exportZoom);
}

/** 选在尺寸界线上时，端点就是那道尺寸量到的点 */
const extRef = (key: string) => key.startsWith('ad:') || key.startsWith('md:');

// 图上选中的尺寸：auto: 开头为部件自带（按标识），其余为自定义尺寸 id；连成一串的整串传入
const autoKeys = (ids: string[]) => ids.filter((x) => x.startsWith('auto:')).map((x) => x.slice(5));
const manualIds = (ids: string[]) => new Set(ids.filter((x) => !x.startsWith('auto:')));

function withoutKeys<T>(rec: Record<string, T> | undefined, keys: string[]) {
  if (!rec) return rec;
  return Object.fromEntries(Object.entries(rec).filter(([k]) => !keys.includes(k)));
}

/** 换位置：板外 → 贴着一侧 → 另一侧 → 板外，按第一道的当前状态整串一起换，并取消拖动的位置 */
function moveDims(ids: string[]) {
  const b = editor.board;
  const first = ids[0];
  if (!first) return;
  const keys = autoKeys(ids);
  const mids = manualIds(ids);
  if (keys.length > 0) {
    const key = keys[0] as string;
    const cur = b.dimNear?.[key];
    const f = b.features.find((x) => key.includes(`/${x.id}:`));
    const next =
      cur === 'a' ? 'b' : cur === 'b' ? 'out' : cur === 'out' ? 'a' : f?.dimNear ? 'out' : 'a';
    b.dimNear = { ...b.dimNear, ...Object.fromEntries(keys.map((k) => [k, next])) };
    b.dimAt = withoutKeys(b.dimAt, keys);
  }
  if (mids.size > 0) {
    const order = [undefined, 'a', 'b'] as const;
    const cur = b.dimensions.find((d) => mids.has(d.id))?.near;
    const near = order[(order.indexOf(cur) + 1) % 3];
    b.dimensions = b.dimensions.map((d) => (mids.has(d.id) ? { ...d, near, at: undefined } : d));
  }
}

function deleteDims(ids: string[]) {
  const b = editor.board;
  const keys = autoKeys(ids);
  const mids = manualIds(ids);
  if (keys.length > 0) b.hiddenDims = [...(b.hiddenDims ?? []), ...keys];
  if (mids.size > 0) b.dimensions = b.dimensions.filter((d) => !mids.has(d.id));
}

/** 从连续尺寸里拆出点中的一道，其余仍画成一串 */
function splitDim(id: string, chainIds: string[]) {
  const b = editor.board;
  if (id.startsWith('auto:')) {
    b.dimSolo = [...new Set([...(b.dimSolo ?? []), id.slice(5)])];
    return;
  }
  const rest = new Set(chainIds.filter((x) => x !== id && !x.startsWith('auto:')));
  // 剩下的编成一组：拆走中间一段后两边不再首尾相接，也还是一串
  const group = b.dimensions.find((d) => rest.has(d.id) && d.group)?.group ?? [...rest][0];
  b.dimensions = b.dimensions.map((d) =>
    d.id === id ? { ...d, solo: true, group: undefined } : rest.has(d.id) ? { ...d, group } : d,
  );
}

/** 拖动引出文字；at 为 null 时回到自动位置 */
function moveCallout(key: string, at: { x: number; y: number } | null) {
  const b = editor.board;
  if (at) b.calloutAt = { ...b.calloutAt, [key]: at };
  else b.calloutAt = withoutKeys(b.calloutAt, [key]);
}

/** 拖动：尺寸线放到 at（视图坐标） */
function dragDims(ids: string[], at: number) {
  const b = editor.board;
  const keys = autoKeys(ids);
  const mids = manualIds(ids);
  if (keys.length > 0) b.dimAt = { ...b.dimAt, ...Object.fromEntries(keys.map((k) => [k, at])) };
  if (mids.size > 0) b.dimensions = b.dimensions.map((d) => (mids.has(d.id) ? { ...d, at } : d));
}
</script>

<svelte:window onkeydown={onKey} />

<div class="flex min-h-screen flex-col bg-stone-100 text-stone-900 md:h-screen">
  <header class="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white px-4 py-2">
    <h1 class="mr-2 text-base font-bold tracking-tight">SlabDraft</h1>
    <button class="btn" onclick={newDoc}>新建</button>
    <button class="btn" onclick={() => fileInput.click()}>打开</button>
    <button class="btn" onclick={() => exportJson(editor.project, projectName)}>保存</button>
    <input
      bind:this={fileInput}
      type="file"
      accept=".json,application/json"
      class="hidden"
      onchange={openFile}
    />
    <span class="mx-1 h-5 w-px bg-stone-200"></span>
    <button class="btn" disabled={!editor.canUndo} onclick={() => editor.undo()} title="撤销 ⌘Z"
      >撤销</button
    >
    <button class="btn" disabled={!editor.canRedo} onclick={() => editor.redo()} title="重做 ⇧⌘Z"
      >重做</button
    >
    <span class="flex-1"></span>
    <SyncControl {sync} />
    <span class="text-xs text-stone-500">比例 1:{sheet.scale} · {editor.board.title.paper}</span>
    <label class="flex items-center gap-1 text-xs text-stone-500" title="导出时箭头、文字等标注的大小，与在该显示倍率下看到的一致">
      导出标注
      <select class="input px-1 py-0.5 text-xs" bind:value={exportPct} aria-label="导出标注倍率">
        <option value={0}>跟随当前（{Math.round(Math.max(1, settledZoom) * 100)}%）</option>
        {#each EXPORT_ZOOMS as z (z)}
          <option value={z}>{z === 100 ? '100%（标准）' : `${z}%`}</option>
        {/each}
      </select>
    </label>
    <button
      class="btn btn-primary"
      disabled={busy}
      title={editor.project.boards.length > 1 ? '全部桌板，每块一页' : ''}
      onclick={() => run(pdfAll)}
      >导出 PDF{editor.project.boards.length > 1 ? `（${editor.project.boards.length} 页）` : ''}</button
    >
    <button
      class="btn"
      disabled={busy}
      onclick={() =>
        run(() => {
          const s = exportSheet();
          return exportPng(s.svg, s.paper, name, rasterDpi(s.paper, exportZoom));
        })}>PNG</button
    >
    <button class="btn" onclick={() => exportSvg(exportSheet().svg, name)}>SVG</button>
  </header>

  {#if message}
    <div
      class="px-4 py-1.5 text-sm {message.kind === 'error'
        ? 'bg-red-50 text-red-700'
        : 'bg-sky-50 text-sky-800'}"
      role="status"
    >
      {message.text}
    </div>
  {/if}

  <div class="flex min-h-0 flex-1 flex-col md:flex-row">
    <aside
      class="w-full shrink-0 border-stone-200 bg-white md:w-96 md:overflow-y-auto md:border-r"
      aria-label="参数"
    >
      <BoardTabs {editor} />
      <ShapePanel bind:doc={editor.board} />
      <FeaturePanel bind:doc={editor.board} bind:selected={editor.selectedFeature} />
      <DimensionPanel bind:doc={editor.board} bind:measuring />
      <TitlePanel bind:doc={editor.board} />
    </aside>
    <main class="order-first min-h-0 flex-1 md:order-none">
      <SheetViewer
        svg={sheet.svg}
        paper={sheet.paper}
        snaps={sheet.snaps}
        bind:zoom
        bind:measuring
        views={sheet.views}
        onmovedim={moveDims}
        ondeletedim={deleteDims}
        ondragdim={dragDims}
        onsplitdim={splitDim}
        oncallout={moveCallout}
        onmeasure={(a, b) => {
          const v = sheet.views.find((x) => x.face === a.face);
          if (!v) return;
          editor.board.dimensions = [
            ...editor.board.dimensions,
            {
              id: newId(),
              view: a.face,
              a: { key: a.key, t: extRef(a.key) ? 0 : a.t },
              b: { key: b.key, t: extRef(b.key) ? 0 : b.t },
              from: paperToBoard(v, a.at),
              to: paperToBoard(v, b.at),
              offset: 0,
            },
          ];
        }}
      />
    </main>
  </div>
</div>

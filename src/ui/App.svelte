<script lang="ts">
import { Editor } from '../editor/store.svelte';
import { baseName, exportJson, exportPdf, exportPng, exportSvg, parseProject } from '../export';
import { newId } from '../features';
import { paperToBoard, renderSheet } from '../sheet';
import BoardTabs from './BoardTabs.svelte';
import DimensionPanel from './panels/DimensionPanel.svelte';
import FeaturePanel from './panels/FeaturePanel.svelte';
import ShapePanel from './panels/ShapePanel.svelte';
import TitlePanel from './panels/TitlePanel.svelte';
import SheetViewer from './SheetViewer.svelte';

const editor = new Editor();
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
/** 导出用标准大小的标注 */
const exportSheet = () => renderSheet(editor.board);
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
  const sheets = editor.project.boards.map((b) => renderSheet(b));
  await exportPdf(sheets, editor.project.boards.length > 1 ? projectName : name);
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
    <span class="text-xs text-stone-500">比例 1:{sheet.scale} · {editor.board.title.paper}</span>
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
          return exportPng(s.svg, s.paper, name);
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
        ondeletedim={(id) => {
          editor.board.dimensions = editor.board.dimensions.filter((d) => d.id !== id);
        }}
        onmeasure={(a, b) => {
          const v = sheet.views.find((x) => x.face === a.face);
          if (!v) return;
          editor.board.dimensions = [
            ...editor.board.dimensions,
            {
              id: newId(),
              view: a.face,
              a: { key: a.key, t: a.t },
              b: { key: b.key, t: b.t },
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

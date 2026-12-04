<script lang="ts">
import { Editor } from '../editor/store.svelte';
import { baseName, exportJson, exportPdf, exportPng, exportSvg, parseDocument } from '../export';
import { renderSheet } from '../sheet';
import FeaturePanel from './panels/FeaturePanel.svelte';
import ShapePanel from './panels/ShapePanel.svelte';
import TitlePanel from './panels/TitlePanel.svelte';

const editor = new Editor();
const sheet = $derived(renderSheet(editor.doc));
let message = $state<{ kind: 'error' | 'info'; text: string } | null>(null);
let busy = $state(false);
let fileInput: HTMLInputElement;

// 文档变化后防抖记入历史并自动保存
$effect(() => {
  JSON.stringify(editor.doc);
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
    editor.replace(parseDocument(await file.text()));
    flash('info', `已打开 ${file.name}`);
  });
}

function newDoc() {
  if (confirm('新建会清空当前图纸（可撤销），继续吗？')) editor.reset();
}

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
  e.preventDefault();
  if (e.shiftKey) editor.redo();
  else editor.undo();
}

const name = $derived(baseName(editor.doc));
</script>

<svelte:window onkeydown={onKey} />

<div class="flex min-h-screen flex-col bg-stone-100 text-stone-900 md:h-screen">
  <header class="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white px-4 py-2">
    <h1 class="mr-2 text-base font-bold tracking-tight">SlabDraft</h1>
    <button class="btn" onclick={newDoc}>新建</button>
    <button class="btn" onclick={() => fileInput.click()}>打开</button>
    <button class="btn" onclick={() => exportJson(editor.doc, name)}>保存</button>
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
    <span class="text-xs text-stone-500">比例 1:{sheet.scale} · {editor.doc.title.paper}</span>
    <button
      class="btn btn-primary"
      disabled={busy}
      onclick={() => run(() => exportPdf(sheet.svg, sheet.paper, name))}>导出 PDF</button
    >
    <button
      class="btn"
      disabled={busy}
      onclick={() => run(() => exportPng(sheet.svg, sheet.paper, name))}>PNG</button
    >
    <button class="btn" onclick={() => exportSvg(sheet.svg, name)}>SVG</button>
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
      <ShapePanel bind:doc={editor.doc} />
      <FeaturePanel bind:doc={editor.doc} bind:selected={editor.selectedFeature} />
      <TitlePanel bind:doc={editor.doc} />
    </aside>
    <main class="order-first min-h-0 flex-1 overflow-auto p-3 md:order-none md:p-6">
      <div class="sheet mx-auto max-w-6xl bg-white shadow-md" data-testid="sheet">
        {@html sheet.svg}
      </div>
    </main>
  </div>
</div>

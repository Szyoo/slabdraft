<script lang="ts">
import type { Editor } from '../editor/store.svelte';
import { boardName } from '../model/document';

let { editor }: { editor: Editor } = $props();

function remove(i: number) {
  const b = editor.project.boards[i];
  if (!b) return;
  if (confirm(`删除「${boardName(b, i)}」？（可撤销）`)) editor.removeBoard(i);
}
</script>

<div class="flex items-center gap-1 overflow-x-auto border-b border-stone-200 bg-stone-50 px-2 py-1.5">
  {#each editor.project.boards as b, i (b.id)}
    <div
      class="flex shrink-0 items-center rounded {i === editor.active
        ? 'bg-white shadow-sm ring-1 ring-stone-300'
        : 'hover:bg-stone-200/60'}"
    >
      <button class="px-2.5 py-1 text-sm" onclick={() => editor.select(i)}>{boardName(b, i)}</button>
      {#if i === editor.active}
        <button
          class="px-1 text-xs text-stone-500 hover:text-stone-900"
          title="复制这块桌板"
          onclick={() => editor.duplicateBoard(i)}>⧉</button
        >
        {#if editor.project.boards.length > 1}
          <button
            class="pr-2 pl-1 text-xs text-stone-500 hover:text-red-600"
            title="删除这块桌板"
            onclick={() => remove(i)}>✕</button
          >
        {/if}
      {/if}
    </div>
  {/each}
  <button class="btn shrink-0 px-2 py-0.5 text-xs" onclick={() => editor.addBoard()}>＋ 桌板</button>
</div>

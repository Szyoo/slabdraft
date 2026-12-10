<script lang="ts">
import type { SyncStore } from '../sync/store.svelte';

let { sync }: { sync: SyncStore } = $props();
let open = $state(false);
let url = $state('');
let token = $state('');
let error = $state('');
let busy = $state(false);

async function connect() {
  busy = true;
  error = (await sync.connect(url, token)) ?? '';
  busy = false;
  if (!error) {
    token = '';
    open = false;
  }
}

const label = $derived(
  sync.status === 'saving'
    ? '同步中…'
    : sync.status === 'ready'
      ? `已同步 · ${sync.name}`
      : sync.status === 'error'
        ? '同步出错'
        : '同步',
);
</script>

<div class="relative">
  <button
    class="btn {sync.status === 'ready' || sync.status === 'saving'
      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
      : sync.status === 'error'
        ? 'border-red-300 bg-red-50 text-red-700'
        : ''}"
    aria-expanded={open}
    title={sync.status === 'error' ? sync.message : '让多台设备编辑同一份图纸'}
    onclick={() => (open = !open)}>{label}</button
  >
  {#if open}
    <div
      class="absolute right-0 z-30 mt-1 flex w-72 flex-col gap-2 rounded-lg border border-stone-200 bg-white p-3 text-sm shadow-lg"
    >
      {#if sync.status === 'off'}
        <p class="text-xs text-stone-500">
          填写同步服务器的地址和令牌，每台设备连同一个服务器，就编辑同一份图纸。
        </p>
        <label class="field">
          <span class="field-label">服务器地址</span>
          <input class="input" placeholder="https://example.com/slabdraft" bind:value={url} />
        </label>
        <label class="field">
          <span class="field-label">令牌</span>
          <input class="input" type="password" autocomplete="off" bind:value={token} />
        </label>
        {#if error}<p class="text-xs text-red-600">{error}</p>{/if}
        <button class="btn" disabled={busy} onclick={() => void connect()}>连接</button>
      {:else}
        <p class="text-xs text-stone-500">
          已连接 {sync.name}。本机改动自动上传，别的设备的改动会自动读进来。
        </p>
        {#if sync.status === 'error'}<p class="text-xs text-red-600">{sync.message}</p>{/if}
        <button class="btn" onclick={() => void sync.syncNow()}>立即同步</button>
        <button class="btn text-red-600" onclick={() => void sync.disconnect()}
          >断开（服务器上的图纸保留）</button
        >
      {/if}
    </div>
  {/if}
</div>

<script lang="ts">
import type { Board } from '../../model/document';
import Num from '../Num.svelte';

let { doc = $bindable() }: { doc: Board } = $props();
</script>

<section class="panel">
  <h2 class="panel-title">图纸与标题栏</h2>
  <div class="grid2">
    <label class="field col-span-2">
      <span class="field-label">名称</span>
      <input class="input" bind:value={doc.title.name} placeholder="桌板" />
    </label>
    <label class="field">
      <span class="field-label">材料</span>
      <input class="input" bind:value={doc.title.material} placeholder="如 白橡木实木" />
    </label>
    <Num label="数量" unit="件" bind:value={doc.title.quantity} min={1} />
    <label class="field">
      <span class="field-label">日期</span>
      <input class="input" type="date" bind:value={doc.title.date} />
    </label>
    <label class="field">
      <span class="field-label">图幅</span>
      <select class="input" bind:value={doc.title.paper}>
        <option value="A4">A4 横向</option>
        <option value="A3">A3 横向</option>
      </select>
    </label>
    <label class="col-span-2 flex items-center gap-2 text-sm">
      <input type="checkbox" bind:checked={doc.showBottom} />
      图纸上画反面视图
    </label>
    <label class="field col-span-2">
      <span class="field-label">备注</span>
      <input class="input" bind:value={doc.title.note} />
    </label>
  </div>
</section>

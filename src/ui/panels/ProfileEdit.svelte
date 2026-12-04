<script lang="ts">
import { PROFILE_LABEL } from '../../geometry/profile';
import type { EdgeProfile } from '../../model/types';
import Num from '../Num.svelte';

let { profile = $bindable() }: { profile: EdgeProfile } = $props();

const DEFAULTS: Record<EdgeProfile['kind'], EdgeProfile> = {
  straight: { kind: 'straight' },
  roundTop: { kind: 'roundTop', r: 5 },
  roundBoth: { kind: 'roundBoth', r: 3 },
  bevel: { kind: 'bevel', angle: 45, depth: 5 },
  knife: { kind: 'knife', angle: 30, edge: 8 },
  banding: { kind: 'banding', thickness: 1 },
};

function setKind(kind: EdgeProfile['kind']) {
  if (kind !== profile.kind) profile = { ...DEFAULTS[kind] };
}
</script>

<div class="flex flex-col gap-1.5">
  <select
    class="input"
    value={profile.kind}
    onchange={(e) => setKind(e.currentTarget.value as EdgeProfile['kind'])}
  >
    {#each Object.entries(PROFILE_LABEL) as [k, label] (k)}
      <option value={k}>{label}</option>
    {/each}
  </select>
  {#if profile.kind === 'roundTop' || profile.kind === 'roundBoth'}
    <Num label="圆角 R" bind:value={profile.r} min={0} step={0.5} />
  {:else if profile.kind === 'bevel'}
    <div class="grid2">
      <Num label="斜面角度" unit="°" bind:value={profile.angle} min={1} max={89} />
      <Num label="切深" bind:value={profile.depth} min={0} step={0.5} />
    </div>
  {:else if profile.kind === 'knife'}
    <div class="grid2">
      <Num label="斜切角度" unit="°" bind:value={profile.angle} min={1} max={89} />
      <Num label="留边厚" bind:value={profile.edge} min={0} step={0.5} />
    </div>
  {:else if profile.kind === 'banding'}
    <Num label="封边厚" bind:value={profile.thickness} min={0} step={0.1} />
  {/if}
</div>

<script lang="ts">
interface Props {
  label: string;
  value: number;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
}
let { label, value = $bindable(), unit = 'mm', min, max, step = 1 }: Props = $props();
</script>

<label class="field">
  <span class="field-label">{label}</span>
  <span class="flex items-center gap-1">
    <input
      type="number"
      class="input w-full"
      bind:value
      {min}
      {max}
      {step}
      onblur={() => {
        if (typeof value !== 'number' || Number.isNaN(value)) value = min ?? 0;
        if (min !== undefined && value < min) value = min;
        if (max !== undefined && value > max) value = max;
      }}
    />
    {#if unit}<span class="w-6 shrink-0 text-xs text-stone-500">{unit}</span>{/if}
  </span>
</label>

<script lang="ts">
	import { cn } from "$lib/utils.js";

	type Item = { label?: string; value: string | number; mono?: boolean; class?: string };
	type Props = { items: Item[]; class?: string };

	let { items, class: className }: Props = $props();
</script>

<div data-slot="kv-inline" class={cn("flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-0.5", className)}>
	{#each items as item, i (i)}
		<span class={cn("whitespace-nowrap", item.class)}>
			{#if item.label}<span class="text-muted-foreground">{item.label}</span>{" "}{/if}<span
				class={cn(item.mono && "font-mono")}>{item.value}</span
			>
		</span>
	{/each}
</div>

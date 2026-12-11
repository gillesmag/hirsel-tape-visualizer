<script lang="ts">
	import { cn } from "$lib/utils.js";
	import type { Snippet } from "svelte";

	type Props = {
		label: string;
		/** Plain value. Use `children` for anything richer. */
		value?: string | number | null;
		mono?: boolean;
		class?: string;
		children?: Snippet;
	};

	let { label, value, mono = false, class: className, children }: Props = $props();
</script>

<dt class="flex min-h-row items-center text-muted-foreground">{label}</dt>
<dd class={cn("flex min-h-row min-w-0 items-center", mono && "font-mono", className)}>
	{#if children}
		{@render children()}
	{:else if value === null || value === undefined || value === ""}
		<span class="text-muted-foreground">—</span>
	{:else}
		<span class="truncate" title={String(value)}>{value}</span>
	{/if}
</dd>

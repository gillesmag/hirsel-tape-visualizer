<script lang="ts">
	import { cn } from "#lib/utils.js";
	import type { Snippet } from "svelte";

	type Props = { title: string; description?: string; class?: string; children?: Snippet };
	let { title, description, class: className, children }: Props = $props();
</script>

<div
	data-slot="empty"
	class={cn("flex h-full min-h-24 flex-col items-center justify-center gap-1 p-4 text-center", className)}
>
	<p class="text-foreground">{title}</p>
	{#if description}<p class="max-w-80 text-muted-foreground">{description}</p>{/if}
	{#if children}<div class="mt-2">{@render children()}</div>{/if}
</div>

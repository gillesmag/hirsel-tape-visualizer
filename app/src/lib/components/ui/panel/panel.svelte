<script lang="ts">
	import { cn } from "$lib/utils.js";
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";

	type Props = HTMLAttributes<HTMLElement> & {
		title?: string;
		/** Controls on the right of the header. */
		actions?: Snippet;
		/** Let the header toggle the body. */
		collapsible?: boolean;
		open?: boolean;
		/** Classes for the body. */
		bodyClass?: string;
	};

	let {
		title,
		actions,
		collapsible = false,
		open = $bindable(true),
		class: className,
		bodyClass,
		children,
		...rest
	}: Props = $props();
</script>

<section data-slot="panel" class={cn("flex min-h-0 min-w-0 flex-col", className)} {...rest}>
	{#if title || actions}
		<header class="flex h-row shrink-0 items-center gap-2 border-b border-line px-pad">
			{#if collapsible}
				<button
					type="button"
					class="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium"
					aria-expanded={open}
					onclick={() => (open = !open)}
				>
					<span class={cn("text-[0.7em] text-muted-foreground transition-transform", open && "rotate-90")}>▶</span>
					<span class="truncate">{title}</span>
				</button>
			{:else}
				<h3 class="min-w-0 flex-1 truncate font-medium">{title}</h3>
			{/if}
			{@render actions?.()}
		</header>
	{/if}
	{#if open}
		<div class={cn("min-h-0 flex-1 overflow-auto", bodyClass)}>
			{@render children?.()}
		</div>
	{/if}
</section>

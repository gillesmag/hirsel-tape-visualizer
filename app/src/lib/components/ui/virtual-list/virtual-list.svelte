<script lang="ts" generics="T">
	import { cn } from "$lib/utils.js";
	import type { Snippet } from "svelte";

	type Props = {
		items: T[];
		/** Renders one row. It is placed in a box of exactly one row height. */
		row: Snippet<[T, number]>;
		/** Sticky content above the rows, inside the scroll area (a table header). */
		header?: Snippet;
		/** Row height in px. Defaults to the density row height (`--density-row`). */
		rowHeight?: number;
		/** Rows rendered beyond each edge of the viewport. */
		overscan?: number;
		key?: (item: T, index: number) => unknown;
		class?: string;
		/** Width of the inner content, for horizontal scrolling (`max-content`, `960px`). */
		contentWidth?: string;
		onscroll?: (scrollTop: number) => void;
		/** Called with the first and last row index in view (no overscan) whenever it changes. */
		onrange?: (first: number, last: number) => void;
		ref?: HTMLDivElement | null;
	};

	let {
		items,
		row,
		header,
		rowHeight,
		overscan = 8,
		key = (_item: T, i: number) => i,
		class: className,
		contentWidth = "100%",
		onscroll,
		onrange,
		ref = $bindable(null),
	}: Props = $props();

	let probe = $state<HTMLDivElement | null>(null);
	let measured = $state(24);
	let headerHeight = $state(0);
	let scrollTop = $state(0);
	let viewport = $state(0);

	const rh = $derived(rowHeight ?? measured);
	const start = $derived(Math.max(0, Math.floor((scrollTop - headerHeight) / rh) - overscan));
	const end = $derived(
		Math.min(items.length, Math.ceil((scrollTop - headerHeight + viewport) / rh) + overscan)
	);
	const visible = $derived(items.slice(start, end));
	const first = $derived(Math.max(0, Math.floor(scrollTop / rh)));
	const last = $derived(Math.max(first, Math.min(items.length - 1, Math.floor((scrollTop + viewport - headerHeight) / rh) - 1)));

	$effect(() => {
		onrange?.(first, last);
	});

	$effect(() => {
		if (!probe) return;
		const ro = new ResizeObserver(() => (measured = probe!.offsetHeight || 24));
		ro.observe(probe);
		return () => ro.disconnect();
	});

	$effect(() => {
		if (!ref) return;
		const el = ref;
		const ro = new ResizeObserver(() => (viewport = el.clientHeight));
		ro.observe(el);
		return () => ro.disconnect();
	});

	/** Scroll so that row `index` is visible; `align: "center"` centres it. */
	export function scrollToIndex(index: number, align: "nearest" | "center" | "start" = "nearest") {
		if (!ref) return;
		const top = headerHeight + index * rh;
		const view = ref.clientHeight - headerHeight;
		if (align === "start") ref.scrollTop = top - headerHeight;
		else if (align === "center") ref.scrollTop = top - headerHeight - view / 2 + rh / 2;
		else if (top < ref.scrollTop + headerHeight) ref.scrollTop = top - headerHeight;
		else if (top + rh > ref.scrollTop + ref.clientHeight) ref.scrollTop = top + rh - ref.clientHeight;
	}
</script>

<div
	bind:this={ref}
	data-slot="virtual-list"
	class={cn("relative min-h-0 overflow-auto", className)}
	onscroll={(e) => {
		scrollTop = e.currentTarget.scrollTop;
		onscroll?.(scrollTop);
	}}
>
	<div bind:this={probe} aria-hidden="true" class="pointer-events-none invisible absolute h-row w-px"></div>
	<div style:width={contentWidth} style:min-width="100%">
		{#if header}
			<div class="sticky top-0 z-10" bind:offsetHeight={headerHeight}>{@render header()}</div>
		{/if}
		<div style:height="{items.length * rh}px" class="relative">
			<div style:transform="translateY({start * rh}px)">
				{#each visible as item, i (key(item, start + i))}
					<div style:height="{rh}px">{@render row(item, start + i)}</div>
				{/each}
			</div>
		</div>
	</div>
</div>

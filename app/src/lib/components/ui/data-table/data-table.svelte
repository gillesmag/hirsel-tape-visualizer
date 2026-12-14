<script lang="ts" generics="T">
	import { cn } from "#lib/utils.js";
	import { VirtualList } from "#lib/components/ui/virtual-list/index.js";
	import type { Column, Sort } from "./types.js";

	type Key = string | number;
	type Props = {
		rows: T[];
		columns: Column<T>[];
		key: (row: T) => Key;
		/** Key of the selected row. */
		selected?: Key | null;
		onselect?: (row: T) => void;
		/** Open a row: a click, or Enter on the selected row. Arrow keys only select. */
		onactivate?: (row: T) => void;
		sort?: Sort;
		/** Extra classes for a row, e.g. to dim or flag it. */
		rowClass?: (row: T) => string | undefined;
		/** Show vertical lines between columns. */
		lines?: boolean;
		class?: string;
		empty?: string;
	};

	let {
		rows,
		columns,
		key,
		selected = $bindable(null),
		onselect,
		onactivate,
		sort = $bindable(null),
		rowClass,
		lines = false,
		class: className,
		empty = "No rows",
	}: Props = $props();

	let widths = $state<Record<string, number>>({});
	let list = $state<ReturnType<typeof VirtualList> | null>(null);

	const width = (c: Column<T>) => widths[c.id] ?? c.width ?? 120;
	const template = $derived(
		columns.map((c) => (c.grow ? `minmax(${width(c)}px, 1fr)` : `${width(c)}px`)).join(" ")
	);
	const total = $derived(columns.reduce((s, c) => s + width(c), 0));

	const sorted = $derived.by(() => {
		if (!sort) return rows;
		const col = columns.find((c) => c.id === sort!.id);
		if (!col?.value) return rows;
		const get = col.value;
		const dir = sort.dir === "asc" ? 1 : -1;
		return [...rows].sort((a, b) => {
			const x = get(a);
			const y = get(b);
			if (x == null) return 1;
			if (y == null) return -1;
			return (x < y ? -1 : x > y ? 1 : 0) * dir;
		});
	});

	const selectedIndex = $derived(selected === null ? -1 : sorted.findIndex((r) => key(r) === selected));

	function toggleSort(c: Column<T>) {
		if (!(c.sortable ?? !!c.value)) return;
		if (sort?.id !== c.id) sort = { id: c.id, dir: "asc" };
		else if (sort.dir === "asc") sort = { id: c.id, dir: "desc" };
		else sort = null;
	}

	function choose(i: number) {
		const r = sorted[i];
		if (!r) return;
		selected = key(r);
		onselect?.(r);
		list?.scrollToIndex(i);
	}

	function onkeydown(e: KeyboardEvent) {
		const last = sorted.length - 1;
		const at = selectedIndex;
		const page = 20;
		const moves: Record<string, number> = {
			ArrowDown: Math.min(last, at + 1),
			j: Math.min(last, at + 1),
			ArrowUp: Math.max(0, at - 1),
			k: Math.max(0, at - 1),
			PageDown: Math.min(last, at + page),
			PageUp: Math.max(0, at - page),
			Home: 0,
			End: last,
		};
		if (e.key === "Enter" && onactivate && sorted[at]) {
			e.preventDefault();
			onactivate(sorted[at]);
			return;
		}
		if (e.key in moves && sorted.length) {
			e.preventDefault();
			choose(moves[e.key]);
		}
	}

	function startResize(e: PointerEvent, c: Column<T>) {
		e.preventDefault();
		e.stopPropagation();
		const x0 = e.clientX;
		const w0 = width(c);
		const move = (m: PointerEvent) => (widths[c.id] = Math.max(32, w0 + m.clientX - x0));
		const up = () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
			stopResize = null;
		};
		stopResize?.();
		stopResize = up;
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
	}

	let stopResize: (() => void) | null = null;
	$effect(() => () => stopResize?.());

	/** Scroll the row with this key into view without selecting it. */
	export function reveal(k: unknown, align: "nearest" | "center" = "center") {
		const i = sorted.findIndex((r) => key(r) === k);
		if (i >= 0) list?.scrollToIndex(i, align);
	}

	function display(c: Column<T>, r: T): string {
		const v = c.value?.(r);
		return v === null || v === undefined ? "" : String(v);
	}
</script>

<div
	data-slot="data-table"
	role="grid"
	tabindex="0"
	aria-rowcount={sorted.length}
	class={cn("flex min-h-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-ring/50", className)}
	{onkeydown}
>
	{#if sorted.length === 0}
		<div class="grid border-b border-line bg-background" style:grid-template-columns={template}>
			{#each columns as c (c.id)}
				<div class="caption flex h-row items-center px-pad">{c.header}</div>
			{/each}
		</div>
		<div class="p-pad text-muted-foreground">{empty}</div>
	{:else}
		<VirtualList
			bind:this={list}
			items={sorted}
			key={(r) => key(r)}
			class="flex-1"
			contentWidth="max({total}px, 100%)"
		>
			{#snippet header()}
				<div class="grid border-b border-line bg-background" style:grid-template-columns={template} role="row">
					{#each columns as c (c.id)}
						{@const sortable = c.sortable ?? !!c.value}
						<div
							role="columnheader"
							tabindex={sortable ? 0 : -1}
							aria-sort={sort?.id === c.id ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
							class={cn(
								"caption group relative flex h-row min-w-0 items-center px-pad select-none",
								c.align === "right" && "justify-end",
								lines && "border-r border-line last:border-r-0",
								sortable && "cursor-pointer hover:text-foreground"
							)}
							onclick={() => toggleSort(c)}
							onkeydown={(e) => e.key === "Enter" && toggleSort(c)}
						>
							<span class="truncate">{c.header}</span>
							{#if sort?.id === c.id}<span class="ml-1 text-foreground">{sort.dir === "asc" ? "↑" : "↓"}</span>{/if}
							<span
								role="separator"
								aria-orientation="vertical"
								class="absolute top-0 right-0 h-full w-1.5 cursor-col-resize opacity-0 group-hover:bg-line-strong group-hover:opacity-100"
								onpointerdown={(e) => startResize(e, c)}
							></span>
						</div>
					{/each}
				</div>
			{/snippet}
			{#snippet row(r, i)}
				<div
					role="row"
					tabindex="-1"
					aria-selected={i === selectedIndex}
					class={cn(
						"grid h-full border-b border-line/60",
						onactivate ? "cursor-pointer" : "cursor-default",
						i === selectedIndex ? "selected" : "hover:bg-muted/50",
						rowClass?.(r)
					)}
					style:grid-template-columns={template}
					onclick={() => {
						choose(i);
						if (sorted[i]) onactivate?.(sorted[i]);
					}}
					onkeydown={() => {}}
				>
					{#each columns as c (c.id)}
						<div
							role="gridcell"
							class={cn(
								"flex min-w-0 items-center px-pad",
								c.align === "right" && "justify-end text-right",
								c.mono && "font-mono",
								c.muted && "text-muted-foreground",
								lines && "border-r border-line/60 last:border-r-0"
							)}
						>
							{#if c.cell}{@render c.cell(r)}{:else}<span class="truncate">{display(c, r)}</span>{/if}
						</div>
					{/each}
				</div>
			{/snippet}
		</VirtualList>
	{/if}
</div>

<script lang="ts">
	import { cn } from "$lib/utils.js";
	import { VirtualList } from "$lib/components/ui/virtual-list/index.js";
	import type { SequenceLane, SequenceRow, SequenceTone } from "./types.js";

	type Props = {
		lanes: SequenceLane[];
		rows: SequenceRow[];
		/** Index of the selected row. */
		selected?: number | null;
		onselect?: (row: SequenceRow, index: number, event?: MouseEvent) => void;
		/** Called when a lane header is clicked, e.g. to fold or unfold a group. */
		onlane?: (lane: SequenceLane, event: MouseEvent) => void;
		/** The row index after which a hidden cursor sits: drawn as a line under that row. */
		cursorAfter?: number | null;
		/** Called with the first and last row in view. */
		onrange?: (first: number, last: number) => void;
		/** Rows after this index are dimmed: they have not happened yet. */
		cursor?: number | null;
		/** Header of the gutter column. */
		gutterLabel?: string;
		/** Minimum width of one lane in px; narrower containers scroll. Defaults by lane count. */
		laneWidth?: number;
		class?: string;
	};

	let {
		lanes,
		rows,
		selected = $bindable(null),
		onselect,
		cursor = null,
		gutterLabel = "",
		laneWidth,
		onlane,
		cursorAfter = null,
		onrange,
		class: className,
	}: Props = $props();

	let list = $state<ReturnType<typeof VirtualList> | null>(null);
	const gutter = 56;
	const index = $derived(new Map(lanes.map((l, i) => [l.id, i])));
	const minWidth = $derived(gutter + lanes.length * (laneWidth ?? (lanes.length > 10 ? 76 : 112)));
	/** Lanes the selected row touches; their headers and lines stand out. */
	const active = $derived.by(() => {
		const r = selected === null ? undefined : rows[selected];
		return r ? new Set([r.from, r.to ?? r.from]) : null;
	});
	const center = (i: number) => `${((i + 0.5) / lanes.length) * 100}%`;

	const text: Record<SequenceTone, string> = {
		neutral: "text-foreground",
		muted: "text-muted-foreground",
		ok: "text-ok",
		warn: "text-warn",
		fail: "text-fail",
		info: "text-info",
	};

	function choose(i: number, event?: MouseEvent) {
		if (i < 0 || i >= rows.length) return;
		selected = i;
		onselect?.(rows[i], i, event);
		list?.scrollToIndex(i);
	}

	/** Scroll a row into view without selecting it. */
	export function reveal(i: number, align: "nearest" | "center" = "nearest") {
		list?.scrollToIndex(i, align);
	}

	function onkeydown(e: KeyboardEvent) {
		const at = selected ?? -1;
		const to: Record<string, number> = {
			ArrowDown: at + 1,
			j: at + 1,
			ArrowUp: at - 1,
			k: at - 1,
			Home: 0,
			End: rows.length - 1,
		};
		if (e.key in to) {
			e.preventDefault();
			choose(Math.max(0, Math.min(rows.length - 1, to[e.key])));
		}
	}
</script>

<div
	data-slot="sequence"
	role="listbox"
	tabindex="0"
	aria-label="Sequence"
	class={cn("flex min-h-0 flex-col outline-none", className)}
	{onkeydown}
>
	<VirtualList bind:this={list} items={rows} key={(r) => r.id} class="flex-1" contentWidth="max({minWidth}px, 100%)" {onrange}>
		{#snippet header()}
			<div class="flex h-row border-b border-line bg-background">
				<div class="caption shrink-0 px-pad text-right leading-(--density-row)" style:width="{gutter}px">
					{gutterLabel}
				</div>
				<div class="relative flex-1">
					{#each lanes as lane, i (lane.id)}
						<svelte:element
							this={onlane ? "button" : "div"}
							type={onlane ? "button" : undefined}
							role={onlane ? undefined : "presentation"}
							class={cn(
								"absolute top-0 h-full -translate-x-1/2 truncate px-1 text-center font-mono text-[0.6875rem] leading-(--density-row)",
								active ? (active.has(lane.id) ? "text-foreground" : "text-muted-foreground") : text[lane.tone ?? "neutral"],
								onlane && "cursor-pointer hover:text-foreground"
							)}
							style:left={center(i)}
							style:max-width="{100 / lanes.length}%"
							title={lane.title ?? lane.label}
							onclick={onlane ? (e: MouseEvent) => onlane(lane, e) : undefined}
						>
							{#if lane.color}<span class="mr-1 inline-block size-1.5 rounded-full align-middle" style:background={lane.color}></span>{/if}{lane.label}{#if lane.suffix}<span class="text-muted-foreground">{lane.suffix}</span>{/if}{#if lane.alert}<span class="ml-1 text-fail">{lane.alert}</span>{/if}
						</svelte:element>
					{/each}
				</div>
			</div>
		{/snippet}
		{#snippet row(r, i)}
			{@const a = index.get(r.from) ?? 0}
			{@const b = r.to === undefined ? a : (index.get(r.to) ?? a)}
			{@const lo = Math.min(a, b)}
			{@const hi = Math.max(a, b)}
			{@const future = cursor !== null && i > cursor}
			<div
				role="option"
				aria-selected={i === selected}
				tabindex="-1"
				class={cn(
					"relative flex h-full cursor-default outline-none",
					i === selected ? "selected" : r.ranged ? "bg-selection/60" : "hover:bg-muted/50",
					(future || r.outside) && "opacity-35"
				)}
				onclick={(e) => choose(i, e)}
				onkeydown={() => {}}
			>
				<div class="relative shrink-0 px-pad text-right font-mono leading-(--density-row) text-muted-foreground" style:width="{gutter}px">
					{#if r.match}<span class="absolute top-1/2 left-1 size-1.5 -translate-y-1/2 rounded-full bg-info" title="match"></span>{/if}
					{r.gutter ?? ""}
				</div>
				{#if cursorAfter === i}<div class="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-brand" title="cursor (hidden by the filter)"></div>{/if}
				<div class="relative flex-1">
					{#each lanes as lane, li (lane.id)}
						<div class={cn("absolute top-0 h-full w-px", active?.has(lane.id) ? "bg-line-strong" : "bg-line")} style:left={center(li)}></div>
					{/each}
					{#if a === b}
						<div
							class={cn("absolute top-0 flex h-full items-center gap-1.5 whitespace-nowrap", text[r.tone ?? "muted"])}
							style:left={center(a)}
						>
							<span class="-ml-[3.5px] size-[7px] rotate-45 bg-current"></span>
							<span>{r.label}</span>
							{#if r.note}<span class="text-muted-foreground">{r.note}</span>{/if}
						</div>
					{:else}
						<div
							class={cn("absolute top-0 flex h-full items-center", text[r.tone ?? "neutral"], b < a && "flex-row-reverse")}
							style:left={center(lo)}
							style:width="calc({center(hi)} - {center(lo)})"
						>
							<!-- A long arrow keeps its label near the sender, where the eye starts. -->
							<span
								class={cn(
									"h-px min-w-2",
									hi - lo > 2 ? "w-4 flex-none" : "flex-1",
									r.crossed ? "border-t border-dashed border-current" : "bg-current opacity-60"
								)}
							></span>
							<span class={cn("shrink truncate px-1", r.crossed && "line-through")}>{r.label}</span>
							<span class={cn("h-px min-w-2 flex-1", r.crossed ? "border-t border-dashed border-current" : "bg-current opacity-60")}></span>
							{#if r.crossed}
								<span class="w-2 text-center leading-none">×</span>
							{:else}
								<span
									class={cn(
										"size-0 border-y-[3.5px] border-y-transparent",
										b > a ? "border-l-[6px] border-l-current" : "border-r-[6px] border-r-current"
									)}
								></span>
							{/if}
						</div>
						{#if r.note}
							<div
								class="absolute top-0 flex h-full items-center pl-2 whitespace-nowrap text-muted-foreground"
								style:left={center(hi)}
							>
								{r.note}
							</div>
						{/if}
					{/if}
				</div>
			</div>
		{/snippet}
	</VirtualList>
</div>

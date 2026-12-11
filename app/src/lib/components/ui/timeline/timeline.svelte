<script lang="ts">
	import { cn } from "$lib/utils.js";
	import { scaleLinear } from "d3-scale";
	import type { TimelineItem, TimelineLane, TimelineTone } from "./types.js";

	type Props = {
		lanes: TimelineLane[];
		items: TimelineItem[];
		/** Time range shown. Defaults to the extent of the items. */
		domain?: [number, number];
		/** A vertical marker, e.g. the current step. */
		cursor?: number | null;
		selected?: TimelineItem["id"] | null;
		onselect?: (item: TimelineItem) => void;
		/** Formats axis ticks and tooltips. */
		format?: (t: number) => string;
		/** Width of the lane label column in px. */
		labelWidth?: number;
		class?: string;
	};

	let {
		lanes,
		items,
		domain,
		cursor = null,
		selected = $bindable(null),
		onselect,
		format = (t) => String(t),
		labelWidth = 96,
		class: className,
	}: Props = $props();

	let width = $state(400);
	let hover = $state<{ item: TimelineItem } | null>(null);

	const plotWidth = $derived(Math.max(40, width - labelWidth - 8));
	const extent = $derived.by((): [number, number] => {
		if (domain) return domain;
		let lo = Infinity;
		let hi = -Infinity;
		for (const it of items) {
			lo = Math.min(lo, it.start);
			hi = Math.max(hi, it.end ?? it.start);
		}
		return lo === Infinity ? [0, 1] : [lo, hi === lo ? lo + 1 : hi];
	});
	const x = $derived(scaleLinear().domain(extent).range([4, plotWidth - 4]));
	const ticks = $derived(x.ticks(Math.max(2, Math.floor(plotWidth / 90))));
	const laneIndex = $derived(new Map(lanes.map((l, i) => [l.id, i])));

	const toneFill: Record<TimelineTone, string> = {
		neutral: "fill-foreground/70",
		muted: "fill-muted-foreground/50",
		ok: "fill-ok",
		warn: "fill-warn",
		fail: "fill-fail",
		info: "fill-info",
	};

	function pick(it: TimelineItem) {
		selected = it.id;
		onselect?.(it);
	}
</script>

<div data-slot="timeline" class={cn("relative w-full select-none", className)} bind:clientWidth={width}>
	<div class="flex h-row items-end border-b border-line" style:padding-left="{labelWidth}px">
		<svg width={plotWidth} height="16" class="block overflow-visible">
			{#each ticks as t (t)}
				<text x={x(t)} y="11" text-anchor="middle" class="fill-muted-foreground text-[10px]">{format(t)}</text>
			{/each}
		</svg>
	</div>
	{#each lanes as lane (lane.id)}
		<div class="flex h-row items-center border-b border-line/60">
			<div class="truncate px-pad text-muted-foreground" style:width="{labelWidth}px" title={lane.label}>
				{lane.label}
			</div>
			<svg width={plotWidth} height="100%" class="block h-full overflow-visible">
				{#each ticks as t (t)}
					<line x1={x(t)} x2={x(t)} y1="0" y2="100%" class="stroke-line/70" />
				{/each}
				{#each items as it (it.id)}
					{#if (laneIndex.get(it.lane) ?? -1) === laneIndex.get(lane.id)}
						{@const sel = selected === it.id}
						{#if it.end !== undefined && it.end > it.start}
							<rect
								x={x(it.start) + 1}
								y="25%"
								width={Math.max(2, x(it.end) - x(it.start) - 2)}
								height="50%"
								rx="2"
								class={cn(toneFill[it.tone ?? "neutral"], sel && "stroke-foreground", "cursor-pointer")}
								stroke-width={sel ? 1.5 : 0}
								role="button"
								tabindex="-1"
								aria-label={it.label ?? `${format(it.start)}–${format(it.end)}`}
								onclick={() => pick(it)}
								onkeydown={() => {}}
								onpointerenter={() => (hover = { item: it })}
								onpointerleave={() => (hover = null)}
							/>
						{:else}
							<g
								transform="translate({x(it.start)}, 12)"
								class="cursor-pointer"
								role="button"
								tabindex="-1"
								aria-label={it.label ?? format(it.start)}
								onclick={() => pick(it)}
								onkeydown={() => {}}
								onpointerenter={() => (hover = { item: it })}
								onpointerleave={() => (hover = null)}
							>
								<rect x="-8" y="-10" width="16" height="20" fill="transparent" />
								<rect
									x="-3.5"
									y="-3.5"
									width="7"
									height="7"
									transform="rotate(45)"
									class={cn(toneFill[it.tone ?? "neutral"], sel && "stroke-foreground")}
									stroke-width={sel ? 1.5 : 0}
								/>
							</g>
						{/if}
					{/if}
				{/each}
			</svg>
		</div>
	{/each}
	{#if cursor !== null}
		<div
			class="pointer-events-none absolute top-0 bottom-0 w-px bg-brand"
			style:left="{labelWidth + x(cursor)}px"
		></div>
	{/if}
	{#if hover}
		{@const it = hover.item}
		<div
			class="pointer-events-none absolute z-10 rounded-sm border border-line bg-popover px-1.5 py-0.5 whitespace-nowrap shadow-xs"
			style:left="{labelWidth + x(it.start)}px"
			style:top="calc(var(--density-row) * {(laneIndex.get(it.lane) ?? 0) + 1} + 4px)"
			style:transform="translate(-50%, -100%)"
		>
			{#if it.label}<div>{it.label}</div>{/if}
			<div class="text-muted-foreground">
				{format(it.start)}{#if it.end !== undefined && it.end !== it.start}–{format(it.end)}{/if}
			</div>
		</div>
	{/if}
</div>

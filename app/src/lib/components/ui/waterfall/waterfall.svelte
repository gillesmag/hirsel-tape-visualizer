<script lang="ts">
	// A waterfall of nested spans: one row per span, indented by depth, with its bar on the
	// run's time axis. Ctrl/cmd + wheel (or a pinch) over the timeline scales it around the
	// pointer, scrolling sideways or dragging pans it, double-clicking a span fits it.
	import { VirtualList } from "#lib/components/ui/virtual-list/index.js";
	import { TimeWindow, formatDuration, formatTick, type TimeUnit } from "#lib/components/ui/time-window/index.js";
	import { cn } from "#lib/utils.js";
	import { flatten } from "./flatten.js";
	import type { WaterfallSpan } from "./types.js";

	type Props = {
		roots: WaterfallSpan[];
		/** The run's range; defaults to the spans'. */
		start?: number;
		end?: number;
		unit?: TimeUnit;
		/** Suffix for `count` times, e.g. `fr`. */
		countLabel?: string;
		/** Names what is shown: a new value shows the whole run again; new data for the same identity keeps the window. */
		identity?: unknown;
		/** A vertical marker in the accent. */
		cursor?: number | null;
		selected?: string | null;
		onselect?: (span: WaterfallSpan) => void;
		/** Rows to tint, e.g. the spans that hold the current step. */
		highlight?: (span: WaterfallSpan) => boolean;
		/** Header of the name column. */
		label?: string;
		class?: string;
	};
	let {
		roots,
		start: startProp,
		end: endProp,
		unit = "ns",
		countLabel = "",
		identity = null,
		cursor = null,
		selected = null,
		onselect,
		highlight,
		label = "span",
		class: className,
	}: Props = $props();

	let collapsed = $state(new Set<string>());
	const rows = $derived(flatten(roots, collapsed));

	const bounds = $derived.by(() => {
		let lo = Infinity,
			hi = -Infinity;
		if (startProp === undefined || endProp === undefined) {
			const walk = (s: WaterfallSpan) => {
				lo = Math.min(lo, s.t0);
				hi = Math.max(hi, s.t1);
				s.children.forEach(walk);
			};
			roots.forEach(walk);
		}
		const start = startProp ?? (Number.isFinite(lo) ? lo : 0);
		const end = Math.max(endProp ?? (Number.isFinite(hi) ? hi : 1), start + 1e-9);
		return { start, end, unit };
	});
	const tw = new TimeWindow(() => bounds, () => identity);
	const pct = (t: number) => ((t - tw.from) / tw.span) * 100;
	const fmtDur = (d: number) => formatDuration(d, unit, countLabel);

	let root = $state<HTMLDivElement | null>(null);
	let track = $state<HTMLDivElement | null>(null);

	const overTrack = (x: number) => {
		const r = track?.getBoundingClientRect();
		return r && x >= r.left && x <= r.right ? r : null;
	};

	// Wheel: ctrl/cmd scales, sideways pans, upright still moves through the rows.
	$effect(() => {
		const el = root;
		if (!el) return;
		const onwheel = (e: WheelEvent) => {
			const r = overTrack(e.clientX);
			if (!r) return;
			const lines = (d: number) => (e.deltaMode === 1 ? d * 16 : d);
			if (e.ctrlKey || e.metaKey) {
				if (!e.deltaY) return;
				e.preventDefault();
				tw.zoomAt((e.clientX - r.left) / r.width, Math.exp(lines(e.deltaY) * 0.004));
				return;
			}
			const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY || e.deltaX : 0;
			if (!sideways || !tw.zoomed) return;
			e.preventDefault();
			tw.pan((lines(sideways) / r.width) * tw.span);
		};
		el.addEventListener("wheel", onwheel, { passive: false });
		return () => el.removeEventListener("wheel", onwheel);
	});

	// Drag on the timeline pans; a drag does not also select the row it started on.
	let drag: { x: number; from: number; moved: boolean; width: number } | null = null;
	function onpointerdown(e: PointerEvent) {
		const r = e.button === 0 ? overTrack(e.clientX) : null;
		if (!r || !tw.zoomed) return;
		drag = { x: e.clientX, from: tw.from, moved: false, width: r.width };
	}
	function onpointermove(e: PointerEvent) {
		if (!drag) return;
		const dx = e.clientX - drag.x;
		if (!drag.moved && Math.abs(dx) < 4) return;
		if (!drag.moved) {
			drag.moved = true;
			try {
				root?.setPointerCapture(e.pointerId);
			} catch {
				// A pointer the browser no longer tracks: pan without capture.
			}
		}
		tw.set(drag.from - (dx / drag.width) * tw.span, tw.span);
	}
	function onpointerup(e: PointerEvent) {
		if (drag?.moved) {
			if (root?.hasPointerCapture(e.pointerId)) root.releasePointerCapture(e.pointerId);
			const stop = (c: MouseEvent) => (c.stopPropagation(), c.preventDefault());
			root?.addEventListener("click", stop, { capture: true, once: true });
			setTimeout(() => root?.removeEventListener("click", stop, { capture: true }), 0);
		}
		drag = null;
	}

	function toggle(id: string) {
		const next = new Set(collapsed);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		collapsed = next;
	}

	/** Fold every span that matches and has children, or open them all again if they already are. */
	export function collapseWhere(match: (span: WaterfallSpan) => boolean) {
		const ids = rows.filter((r) => match(r.span) && r.span.children.length).map((r) => r.span.id);
		const all = ids.every((id) => collapsed.has(id));
		const next = new Set(collapsed);
		for (const id of ids) {
			if (all) next.delete(id);
			else next.add(id);
		}
		collapsed = next;
	}

	const text: Record<string, string> = { fail: "text-fail", warn: "text-warn", ok: "text-ok", info: "text-info", muted: "text-muted-foreground" };
	const ticks = $derived(Array.from({ length: 5 }, (_, i) => tw.from + (tw.span * i) / 4));
	const step = $derived(tw.span / 4);
</script>

<div
	bind:this={root}
	class={cn("flex min-h-0 flex-col text-xs", tw.zoomed && "[&_[data-track]]:cursor-grab", className)}
	role="presentation"
	{onpointerdown}
	{onpointermove}
	{onpointerup}
	onpointercancel={() => (drag = null)}
>
	<VirtualList items={rows} key={(r) => r.span.id} class="min-h-0 flex-1" overscan={20}>
		{#snippet header()}
			<div class="flex h-row items-center border-b border-line bg-background text-muted-foreground">
				<div class="flex w-[42%] shrink-0 items-center gap-2 px-2">
					{label}
					{#if tw.zoomed}
						<button type="button" class="truncate rounded-sm border border-line px-1 font-mono text-foreground" title="Show the whole run again" onclick={() => tw.reset()}>
							{tw.factor.toFixed(tw.factor < 10 ? 1 : 0)}× ✕
						</button>
						<span class="truncate text-[11px]">drag or scroll sideways to pan</span>
					{:else}
						<span class="truncate text-[11px]" title="Ctrl/⌘ + wheel or pinch over the timeline scales it; drag or scroll sideways to pan; double-click a span to fit it">ctrl/⌘ + wheel to zoom</span>
					{/if}
				</div>
				<div class="w-20 shrink-0 pr-2 text-right">duration</div>
				<div bind:this={track} data-track class="relative h-full flex-1 overflow-hidden">
					{#each ticks as t, i (i)}
						<span class="absolute top-1/2 -translate-y-1/2 font-mono text-[10px] whitespace-nowrap" style:left="calc({pct(t)}% + 2px)" class:hidden={i === 4}>
							{formatTick(t - bounds.start, step, unit, countLabel, 1)}
						</span>
					{/each}
				</div>
			</div>
		{/snippet}
		{#snippet row(r)}
			{@const s = r.span}
			<div
				role="button"
				tabindex="-1"
				class={cn("group flex h-full w-full cursor-default items-center text-left", selected === s.id ? "selected" : highlight?.(s) ? "bg-muted/60" : "hover:bg-muted/50")}
				onclick={() => onselect?.(s)}
				ondblclick={() => tw.fit(s.t0, s.t1)}
				onkeydown={() => {}}
				title={[`${s.name}  ${fmtDur(s.t1 - s.t0)}`, ...(s.detail ?? [])].join("\n")}
			>
				<div class="flex w-[42%] min-w-0 shrink-0 items-center gap-1 px-2" style:padding-left="{8 + r.depth * 14}px">
					{#if s.children.length}
						<button
							type="button"
							class="w-3 shrink-0 text-muted-foreground hover:text-foreground"
							aria-label={collapsed.has(s.id) ? "Expand" : "Collapse"}
							onclick={(e) => {
								e.stopPropagation();
								toggle(s.id);
							}}>{collapsed.has(s.id) ? "▸" : "▾"}</button
						>
					{:else}
						<span class="w-3 shrink-0"></span>
					{/if}
					{#if s.kind}<span class="shrink-0 font-mono text-[10px] text-muted-foreground uppercase">{s.kind}</span>{/if}
					<span class={cn("truncate font-mono", s.tone && text[s.tone])}>{s.name}</span>
					{#if s.children.length && collapsed.has(s.id)}<span class="shrink-0 text-muted-foreground">{s.children.length}</span>{/if}
				</div>
				<div class="w-20 shrink-0 pr-2 text-right font-mono whitespace-nowrap text-muted-foreground">
					{s.t1 > s.t0 ? fmtDur(s.t1 - s.t0) : "·"}
				</div>
				<div data-track class="relative h-full flex-1 overflow-hidden">
					{#each ticks as t, i (i)}
						<span class="absolute inset-y-0 w-px bg-line" style:left="{pct(t)}%"></span>
					{/each}
					{#if cursor !== null}
						<span class="absolute inset-y-0 w-px bg-brand" style:left="{pct(cursor)}%"></span>
					{/if}
					<span
						class={cn("absolute top-1/2 h-2.5 -translate-y-1/2 rounded-[2px]", s.style === "wait" && "border border-dashed border-line-strong")}
						style:background={s.style === "wait" ? "transparent" : s.tone === "fail" ? "var(--fail)" : (s.color ?? "var(--chart-1)")}
						style:left="{Math.max(-1, pct(s.t0))}%"
						style:width="max(3px, {Math.min(pct(s.t1), 101) - Math.max(-1, pct(s.t0))}%)"
						class:hidden={pct(s.t1) < -1 || pct(s.t0) > 101}
					></span>
				</div>
			</div>
		{/snippet}
	</VirtualList>
</div>

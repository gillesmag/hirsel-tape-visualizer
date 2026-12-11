<script lang="ts">
	// A waterfall of the spans read off the tape: one row per span, indented by depth, with
	// its bar on the run's time axis (the monotonic clock, or frame positions without one).
	import { VirtualList } from "$lib/components/ui/virtual-list/index.js";
	import { cn } from "$lib/utils.js";
	import { flatten, formatDuration, type Span, type Trace } from "$lib/trace.js";

	type Props = {
		trace: Trace;
		/** The selected frame, as stream and position. */
		stream: number;
		at: number | null;
		selected: string | null;
		onselect: (span: Span) => void;
		class?: string;
	};
	let { trace, stream, at, selected, onselect, class: className }: Props = $props();

	let collapsed = $state(new Set<string>());
	const rows = $derived(flatten(trace.roots, collapsed));
	/**
	 * The time window on screen; null shows the whole run. Ctrl/cmd + wheel (or a pinch)
	 * over the timeline scales it around the pointer; scrolling sideways or dragging pans it;
	 * double-clicking a span fits it.
	 */
	let win = $state<{ from: number; to: number } | null>(null);
	const full = $derived(Math.max(trace.end - trace.start, 1));
	const from = $derived(win ? win.from : trace.start);
	const span = $derived(win ? win.to - win.from : full);
	const pct = (t: number) => ((t - from) / span) * 100;
	const zoomed = $derived(win !== null && span < full * 0.999);
	$effect(() => {
		void trace;
		win = null;
	});

	let root = $state<HTMLDivElement | null>(null);
	let track = $state<HTMLDivElement | null>(null);

	/** Clamp a window to the run, keeping its width where it can. */
	function setWindow(a: number, width: number) {
		const min = Math.max(full * 1e-7, trace.clocked ? 10 : 0.5);
		const w = Math.min(full, Math.max(min, width));
		const lo = Math.min(Math.max(a, trace.start), trace.end - w);
		win = w >= full ? null : { from: lo, to: lo + w };
	}

	/** Scale the window by factor, keeping the time under frac (0..1 across the track) in place. */
	function zoomAt(frac: number, factor: number) {
		const t = from + frac * span;
		const w = span * factor;
		setWindow(t - frac * w, w);
	}

	function fit(s: Span) {
		if (s.t1 <= s.t0) return;
		const pad = (s.t1 - s.t0) * 0.04;
		setWindow(s.t0 - pad, s.t1 - s.t0 + 2 * pad);
	}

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
				// Ctrl/cmd + wheel (and a trackpad pinch) scales around the pointer: up zooms in.
				if (!e.deltaY) return;
				e.preventDefault();
				zoomAt((e.clientX - r.left) / r.width, Math.exp(lines(e.deltaY) * 0.004));
				return;
			}
			// Sideways scrolling (a trackpad swipe or shift+wheel) pans a zoomed window.
			const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY || e.deltaX : 0;
			if (!sideways || !zoomed) return;
			e.preventDefault();
			setWindow(from + (lines(sideways) / r.width) * span, span);
		};
		el.addEventListener("wheel", onwheel, { passive: false });
		return () => el.removeEventListener("wheel", onwheel);
	});

	// Drag on the timeline pans; a drag does not also select the row it started on.
	let drag: { x: number; from: number; moved: boolean; width: number } | null = null;
	function onpointerdown(e: PointerEvent) {
		const r = e.button === 0 ? overTrack(e.clientX) : null;
		if (!r || !zoomed) return;
		drag = { x: e.clientX, from, moved: false, width: r.width };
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
		setWindow(drag.from - (dx / drag.width) * span, span);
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

	/** Tick labels with as many decimals as the spacing between ticks needs. */
	function tickLabel(t: number, step: number): string {
		if (!trace.clocked) return `${Math.round(t)} fr`;
		const [div, unit] = step >= 1e8 ? [1e9, "s"] : step >= 1e5 ? [1e6, "ms"] : step >= 1e2 ? [1e3, "µs"] : [1, "ns"];
		const decimals = Math.min(6, Math.max(0, Math.ceil(-Math.log10(step / div)) + 1));
		return `${(t / div).toFixed(decimals)} ${unit}`;
	}

	function toggle(id: string) {
		const next = new Set(collapsed);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		collapsed = next;
	}

	/** Collapse every span of this kind, or open them all again. */
	export function collapseKind(kind: Span["kind"]) {
		const ids = rows.filter((r) => r.span.kind === kind && r.span.children.length).map((r) => r.span.id);
		const all = ids.every((id) => collapsed.has(id));
		const next = new Set(collapsed);
		for (const id of ids) {
			if (all) next.delete(id);
			else next.add(id);
		}
		collapsed = next;
	}

	const bar: Record<Span["kind"], string> = {
		unit: "bg-[var(--chart-1)]",
		task: "bg-[var(--chart-2)]",
		call: "bg-[var(--chart-3)]",
		host: "bg-[var(--chart-4)]",
		wait: "bg-transparent border border-dashed border-line-strong",
	};
	const text: Record<string, string> = {
		fail: "text-fail",
		warn: "text-warn",
		muted: "text-muted-foreground",
	};
	const ticks = $derived(Array.from({ length: 5 }, (_, i) => from + (span * i) / 4));
	const step = $derived(span / 4);
	// Units and tasks cover every frame in their range; smaller spans list theirs.
	const holds = (s: Span) =>
		at !== null && s.stream === stream && (s.kind === "unit" || s.kind === "task" ? at >= s.first && at <= s.last && s.frames.includes(at) : s.frames.includes(at));
	const cursor = $derived.by(() => {
		if (at === null) return null;
		// The deepest row holding the frame dates it most closely.
		let best: { span: Span; depth: number } | null = null;
		for (const r of rows) if (holds(r.span) && (!best || r.depth > best.depth)) best = r;
		if (!best) return null;
		return best.span.first === at ? best.span.t0 : best.span.t1;
	});
</script>

<div
	bind:this={root}
	class={cn("flex min-h-0 flex-col", zoomed && "[&_[data-track]]:cursor-grab", className)}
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
					span
					{#if zoomed}
						<button type="button" class="truncate rounded-sm border border-line px-1 font-mono text-foreground" title="Show the whole run again" onclick={() => (win = null)}>
							{(full / span).toFixed(full / span < 10 ? 1 : 0)}× ✕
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
							{tickLabel(t - trace.start, step)}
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
				class={cn(
					"group flex h-full w-full cursor-default items-center text-left",
					selected === s.id ? "selected" : holds(s) ? "bg-muted/60" : "hover:bg-muted/50",
				)}
				onclick={() => onselect(s)}
				ondblclick={() => fit(s)}
				onkeydown={() => {}}
				title={[`${s.name}  ${formatDuration(s.t1 - s.t0, trace.clocked)}`, `frames @${s.first}..@${s.last}`, ...s.attrs.map(([k, v]) => `${k}: ${v}`)].join("\n")}
			>
				<div class="flex w-[42%] min-w-0 shrink-0 items-center gap-1 px-2" style:padding-left="{8 + r.depth * 14}px">
					{#if s.children.length}
						<button
							type="button"
							class="w-3 shrink-0 text-muted-foreground hover:text-foreground"
							onclick={(e) => {
								e.stopPropagation();
								toggle(s.id);
							}}>{collapsed.has(s.id) ? "▸" : "▾"}</button
						>
					{:else}
						<span class="w-3 shrink-0"></span>
					{/if}
					<span class="shrink-0 font-mono text-[10px] text-muted-foreground uppercase">{s.kind}</span>
					<span class={cn("truncate font-mono", text[s.tone])}>{s.name}</span>
					{#if s.children.length && collapsed.has(s.id)}<span class="shrink-0 text-muted-foreground">{s.children.length}</span>{/if}
				</div>
				<div class="w-20 shrink-0 pr-2 text-right font-mono whitespace-nowrap text-muted-foreground">
					{s.t1 > s.t0 ? formatDuration(s.t1 - s.t0, trace.clocked) : "·"}
				</div>
				<div data-track class="relative h-full flex-1 overflow-hidden">
					{#each ticks as t, i (i)}
						<span class="absolute inset-y-0 w-px bg-line" style:left="{pct(t)}%"></span>
					{/each}
					{#if cursor !== null}
						<span class="absolute inset-y-0 w-px bg-[var(--warn)]" style:left="{pct(cursor)}%"></span>
					{/if}
					<span
						class={cn("absolute top-1/2 h-2.5 -translate-y-1/2 rounded-[2px]", bar[s.kind], s.tone === "fail" && "bg-[var(--fail)]")}
						style:left="{Math.max(-1, pct(s.t0))}%"
						style:width="max(3px, {Math.min(pct(s.t1), 101) - Math.max(-1, pct(s.t0))}%)"
						class:hidden={pct(s.t1) < -1 || pct(s.t0) > 101}
					></span>
				</div>
			</div>
		{/snippet}
	</VirtualList>
</div>

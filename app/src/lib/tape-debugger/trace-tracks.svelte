<script lang="ts">
	// Perfetto-style tracks for a trace: an overview of the whole run with a brush for the
	// window on screen, a time ruler, and one track per task with its spans stacked by depth
	// on a canvas. Ctrl/cmd + wheel or W/S zoom, sideways scroll, drag or A/D pan, a click
	// selects a slice and a double-click fits it.
	import { untrack } from "svelte";
	import { cn } from "#lib/utils.js";
	import { formatDuration, frameTime, type Group, type Slice, type Span, type Trace, type Track } from "#lib/trace.js";

	type Props = {
		trace: Trace;
		groups: Group[];
		stream: number;
		at: number | null;
		selected: string | null;
		onselect: (span: Span) => void;
		class?: string;
	};
	let { trace, groups, stream, at, selected, onselect, class: className }: Props = $props();

	const LABEL = 200;
	const OVERVIEW = 52;
	const RULER = 22;
	const GROUP_H = 24;
	const STATE_H = 6;
	const ROW_H = 18;
	const PAD = 4;

	let collapsed = $state(new Set<number>());

	// ---- the window on screen -------------------------------------------------------
	const full = $derived(Math.max(trace.end - trace.start, 1));
	let win = $state<{ from: number; to: number } | null>(null);
	const from = $derived(win ? win.from : trace.start);
	const span = $derived(win ? win.to - win.from : full);
	$effect(() => {
		void trace;
		win = null;
	});

	function setWindow(a: number, width: number) {
		const min = Math.max(full * 1e-7, trace.clocked ? 10 : 0.5);
		const w = Math.min(full, Math.max(min, width));
		const lo = Math.min(Math.max(a, trace.start), trace.end - w);
		win = w >= full ? null : { from: lo, to: lo + w };
	}
	function zoomAt(frac: number, factor: number) {
		const t = from + frac * span;
		const w = span * factor;
		setWindow(t - frac * w, w);
	}
	function fit(s: Span) {
		const d = Math.max(s.t1 - s.t0, trace.clocked ? 1000 : 4);
		setWindow(s.t0 - d * 0.1, d * 1.2);
	}

	// ---- layout: rows of the track area -----------------------------------------------
	type Row =
		| { kind: "group"; y: number; h: number; group: Group }
		| { kind: "track"; y: number; h: number; track: Track; group: Group };
	const layout = $derived.by(() => {
		const rows: Row[] = [];
		let y = 0;
		for (const g of groups) {
			rows.push({ kind: "group", y, h: GROUP_H, group: g });
			y += GROUP_H;
			if (collapsed.has(g.stream)) continue;
			for (const t of g.tracks) {
				const h = PAD + STATE_H + 2 + Math.max(1, t.rows.length) * ROW_H + PAD;
				rows.push({ kind: "track", y, h, track: t, group: g });
				y += h;
			}
		}
		return { rows, height: y };
	});

	// ---- elements and size ----------------------------------------------------------
	let scroller = $state<HTMLDivElement | null>(null);
	let canvas = $state<HTMLCanvasElement | null>(null);
	let overview = $state<HTMLCanvasElement | null>(null);
	let ruler = $state<HTMLCanvasElement | null>(null);
	let width = $state(800);
	let viewH = $state(400);
	let scrollTop = $state(0);
	const trackW = $derived(Math.max(50, width - LABEL));
	const x = (t: number) => ((t - from) / span) * trackW;
	const tAt = (px: number) => from + (px / trackW) * span;

	$effect(() => {
		const el = scroller;
		if (!el) return;
		const ro = new ResizeObserver(() => {
			width = el.clientWidth;
			viewH = el.clientHeight;
		});
		ro.observe(el);
		return () => ro.disconnect();
	});

	// ---- colours ------------------------------------------------------------------------
	let css = $state({ fg: "#ddd", muted: "#888", line: "#333", bg: "#111", warn: "#e5a50a", fail: "#e5484d", sel: "#fff" });
	$effect(() => {
		if (!scroller) return;
		const s = getComputedStyle(scroller);
		const v = (n: string, d: string) => s.getPropertyValue(n).trim() || d;
		css = { fg: v("--foreground", "#ddd"), muted: v("--muted-foreground", "#888"), line: v("--line", v("--border", "#333")), bg: v("--background", "#111"), warn: v("--warn", "#e5a50a"), fail: v("--fail", "#e5484d"), sel: v("--foreground", "#fff") };
	});
	const hueCache = new Map<string, number>();
	function hue(name: string): number {
		let h = hueCache.get(name);
		if (h === undefined) {
			let x = 2166136261;
			for (let i = 0; i < name.length; i++) x = Math.imul(x ^ name.charCodeAt(i), 16777619);
			h = (x >>> 0) % 360;
			hueCache.set(name, h);
		}
		return h;
	}
	const sliceFill = (s: Span) => (s.tone === "fail" ? css.fail : s.kind === "host" ? `hsl(${hue(s.name)} 55% 52%)` : `hsl(${hue(s.name)} 42% 38%)`);

	// ---- ticks ----------------------------------------------------------------------------
	function niceStep(range: number, px: number): number {
		const target = (range / px) * 110;
		const p = Math.pow(10, Math.floor(Math.log10(target)));
		for (const m of [1, 2, 5, 10]) if (m * p >= target) return m * p;
		return 10 * p;
	}
	function tickLabel(t: number, step: number): string {
		if (!trace.clocked) return `${Math.round(t)}`;
		const [div, unit] = step >= 1e8 ? [1e9, "s"] : step >= 1e5 ? [1e6, "ms"] : step >= 1e2 ? [1e3, "µs"] : [1, "ns"];
		const decimals = Math.min(6, Math.max(0, Math.ceil(-Math.log10(step / div))));
		return `${(t / div).toFixed(decimals)} ${unit}`;
	}

	function prep(c: HTMLCanvasElement, w: number, h: number) {
		const dpr = window.devicePixelRatio || 1;
		if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
			c.width = Math.round(w * dpr);
			c.height = Math.round(h * dpr);
			c.style.width = `${w}px`;
			c.style.height = `${h}px`;
		}
		const g = c.getContext("2d")!;
		g.setTransform(dpr, 0, 0, dpr, 0, 0);
		g.clearRect(0, 0, w, h);
		return g;
	}

	const cursorT = $derived(frameTime(trace, stream, at));
	const allTracks = $derived(groups.flatMap((g) => g.tracks));

	// Bring the selected frame on screen when the selection moves (stepping with j/k). Only
	// a new selection does this: panning or zooming away from it must not pull the view back.
	/** Set when the selection came from a click in the tracks: it is already on screen. */
	let pickedHere = false;
	function pickSlice(s: Span) {
		pickedHere = true;
		onselect(s);
		// A click on the frame already selected moves nothing; do not swallow the next step.
		setTimeout(() => (pickedHere = false), 0);
	}
	$effect(() => {
		const t = cursorT;
		untrack(() => {
			if (pickedHere) {
				pickedHere = false;
				return;
			}
			if (t === null || !win) return;
			if (t < win.from || t > win.to) setWindow(t - (win.to - win.from) / 2, win.to - win.from);
		});
	});

	// ---- overview: each track's running time over the whole run, and the brush --------
	const BUCKETS = 400;
	const density = $derived.by(() =>
		allTracks.map((t) => {
			const b = new Float32Array(BUCKETS);
			const w = full / BUCKETS;
			for (const [a, z] of t.running) {
				let i = Math.max(0, Math.floor((a - trace.start) / w));
				const last = Math.min(BUCKETS - 1, Math.floor((z - trace.start) / w));
				for (; i <= last; i++) {
					const lo = trace.start + i * w;
					b[i] += (Math.min(z, lo + w) - Math.max(a, lo)) / w;
				}
			}
			return b;
		}),
	);
	$effect(() => {
		if (!overview) return;
		const g = prep(overview, width, OVERVIEW);
		const w = trackW;
		g.fillStyle = css.bg;
		g.fillRect(0, 0, width, OVERVIEW);
		g.save();
		g.translate(LABEL, 0);
		const n = Math.max(1, density.length);
		const bandH = (OVERVIEW - 16) / n;
		density.forEach((b, k) => {
			for (let i = 0; i < BUCKETS; i++) {
				const v = Math.min(1, b[i]);
				if (v <= 0.001) continue;
				g.fillStyle = `hsl(${hue(allTracks[k].name + allTracks[k].task)} 50% ${22 + 38 * v}%)`;
				g.fillRect((i / BUCKETS) * w, 14 + k * bandH, w / BUCKETS + 0.5, Math.max(1, bandH - 1));
			}
		});
		// Whole-run ticks.
		const step = niceStep(full, w);
		g.fillStyle = css.muted;
		g.font = "10px ui-monospace, monospace";
		for (let t = 0; t <= full; t += step) {
			const px = (t / full) * w;
			g.fillRect(px, 0, 1, 4);
			g.fillText(tickLabel(t, step), px + 3, 10);
		}
		// The brush.
		const bx = ((from - trace.start) / full) * w;
		const bw = Math.max(2, (span / full) * w);
		g.fillStyle = "rgba(0,0,0,0.45)";
		g.fillRect(0, 12, bx, OVERVIEW - 12);
		g.fillRect(bx + bw, 12, w - bx - bw, OVERVIEW - 12);
		g.strokeStyle = css.fg;
		g.lineWidth = 1;
		g.strokeRect(bx + 0.5, 12.5, bw - 1, OVERVIEW - 13);
		if (cursorT !== null) {
			g.fillStyle = css.warn;
			g.fillRect(((cursorT - trace.start) / full) * w, 12, 1, OVERVIEW - 12);
		}
		g.restore();
		g.fillStyle = css.muted;
		g.font = "11px system-ui, sans-serif";
		g.fillText("whole run", 8, 30);
	});

	// ---- ruler ----------------------------------------------------------------------------
	$effect(() => {
		if (!ruler) return;
		const g = prep(ruler, width, RULER);
		const step = niceStep(span, trackW);
		g.fillStyle = css.muted;
		g.font = "10px ui-monospace, monospace";
		g.fillText(`${formatDuration(span, trace.clocked)} on screen`, 8, 14);
		g.save();
		g.translate(LABEL, 0);
		const first = Math.ceil((from - trace.start) / step) * step;
		for (let t = first; t <= from - trace.start + span; t += step) {
			const px = x(t + trace.start);
			g.fillRect(px, RULER - 6, 1, 6);
			g.fillText(tickLabel(t, step), px + 3, 12);
		}
		g.restore();
		g.fillStyle = css.line;
		g.fillRect(0, RULER - 1, width, 1);
	});

	// ---- tracks ---------------------------------------------------------------------------
	/** The first index in a time-sorted row whose slice ends at or after t. */
	function firstEnding(row: Slice[], t: number): number {
		let lo = 0,
			hi = row.length;
		while (lo < hi) {
			const m = (lo + hi) >> 1;
			if (row[m].span.t1 < t) lo = m + 1;
			else hi = m;
		}
		return lo;
	}

	$effect(() => {
		if (!canvas) return;
		const h = viewH - OVERVIEW - RULER;
		const g = prep(canvas, trackW, Math.max(1, h));
		const top = scrollTop;
		const to = from + span;
		const ticks = niceStep(span, trackW);
		g.fillStyle = css.line;
		for (let t = Math.ceil((from - trace.start) / ticks) * ticks; t <= to - trace.start; t += ticks) g.fillRect(x(t + trace.start), 0, 1, h);
		g.font = "11px ui-monospace, monospace";
		g.textBaseline = "middle";
		const charW = g.measureText("m").width || 6.6;
		for (const r of layout.rows) {
			const y0 = r.y - top;
			if (y0 > h || y0 + r.h < 0) continue;
			if (r.kind === "group") {
				g.fillStyle = css.line;
				g.fillRect(0, y0 + r.h - 1, trackW, 1);
				continue;
			}
			const t = r.track;
			// Running state.
			g.fillStyle = "hsl(140 45% 42%)";
			const sy = y0 + PAD;
			let lastPx = -1;
			for (const [a, z] of t.running) {
				if (z < from || a > to) continue;
				const px0 = Math.max(0, x(a));
				const px1 = Math.min(trackW, x(z));
				if (px1 - px0 < 1 && Math.floor(px0) === lastPx) continue;
				g.fillRect(px0, sy, Math.max(1, px1 - px0), STATE_H);
				lastPx = Math.floor(px0);
			}
			// Spans by depth.
			t.rows.forEach((row, depth) => {
				const ry = sy + STATE_H + 2 + depth * ROW_H;
				if (ry > h || ry + ROW_H < 0) return;
				let last = -1;
				for (let i = firstEnding(row, from); i < row.length; i++) {
					const s = row[i].span;
					if (s.t0 > to) break;
					const px0 = x(s.t0);
					const px1 = x(s.t1);
					const w = px1 - px0;
					if (w < 1 && Math.floor(px0) === last) continue;
					last = Math.floor(px0);
					const bx = Math.max(-1, px0);
					const bw = Math.max(1.5, Math.min(trackW + 1, px1) - bx);
					if (s.kind === "wait") {
						g.strokeStyle = css.muted;
						g.setLineDash([3, 2]);
						g.strokeRect(bx + 0.5, ry + 2.5, Math.max(1, bw - 1), ROW_H - 5);
						g.setLineDash([]);
					} else {
						g.fillStyle = sliceFill(s);
						g.fillRect(bx, ry + 1, bw, ROW_H - 2);
					}
					if (s.id === selected) {
						g.strokeStyle = css.sel;
						g.lineWidth = 2;
						g.strokeRect(bx, ry + 1, Math.max(bw, 3), ROW_H - 2);
						g.lineWidth = 1;
					}
					if (bw > 24) {
						const label = s.kind === "wait" ? s.name : `${s.name}${bw > 140 && s.t1 > s.t0 ? ` ${formatDuration(s.t1 - s.t0, trace.clocked)}` : ""}`;
						const fit = Math.floor((bw - 6) / charW);
						if (fit >= 2) {
							g.fillStyle = s.kind === "wait" ? css.muted : "#fff";
							g.fillText(label.length > fit ? label.slice(0, fit - 1) + "…" : label, bx + 3, ry + ROW_H / 2);
						}
					}
				}
			});
			g.fillStyle = css.line;
			g.fillRect(0, y0 + r.h - 1, trackW, 1);
		}
		if (cursorT !== null && cursorT >= from && cursorT <= to) {
			g.fillStyle = css.warn;
			g.fillRect(x(cursorT), 0, 1, h);
		}
	});

	// ---- hit testing and interaction --------------------------------------------------------
	function hit(px: number, py: number): Span | null {
		const y = py + scrollTop;
		const r = layout.rows.find((r) => y >= r.y && y < r.y + r.h);
		if (!r || r.kind !== "track") return null;
		const depth = Math.floor((y - r.y - PAD - STATE_H - 2) / ROW_H);
		const row = r.track.rows[depth];
		if (!row || depth < 0) return null;
		const slop = (3 / trackW) * span;
		const t = tAt(px);
		let best: Span | null = null;
		for (let i = firstEnding(row, t - slop); i < row.length; i++) {
			const s = row[i].span;
			if (s.t0 > t + slop) break;
			if (!best || Math.abs((s.t0 + s.t1) / 2 - t) < Math.abs((best.t0 + best.t1) / 2 - t)) best = s;
		}
		return best;
	}

	let hover = $state<{ span: Span; x: number; y: number } | null>(null);
	let drag: { x: number; from: number; moved: boolean } | null = null;
	let brushDrag: { mode: "move" | "pick"; x0: number; from0: number } | null = null;
	let pick = $state<{ a: number; b: number } | null>(null);

	function localX(e: MouseEvent, el: HTMLElement) {
		return e.clientX - el.getBoundingClientRect().left;
	}

	$effect(() => {
		const el = scroller;
		if (!el) return;
		const onwheel = (e: WheelEvent) => {
			const r = el.getBoundingClientRect();
			const px = e.clientX - r.left - LABEL;
			if (px < 0 || e.clientY < r.top + OVERVIEW) return;
			const lines = (d: number) => (e.deltaMode === 1 ? d * 16 : d);
			if (e.ctrlKey || e.metaKey) {
				if (!e.deltaY) return;
				e.preventDefault();
				zoomAt(px / trackW, Math.exp(lines(e.deltaY) * 0.004));
				return;
			}
			const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY || e.deltaX : 0;
			if (!sideways) return;
			e.preventDefault();
			if (win) setWindow(from + (lines(sideways) / trackW) * span, span);
		};
		el.addEventListener("wheel", onwheel, { passive: false });
		return () => el.removeEventListener("wheel", onwheel);
	});

	function canvasDown(e: PointerEvent) {
		if (e.button !== 0) return;
		drag = { x: e.clientX, from, moved: false };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}
	function canvasMove(e: PointerEvent) {
		const el = e.currentTarget as HTMLElement;
		if (drag) {
			const dx = e.clientX - drag.x;
			if (!drag.moved && Math.abs(dx) < 4) return;
			drag.moved = true;
			hover = null;
			setWindow(drag.from - (dx / trackW) * span, span);
			return;
		}
		const r = el.getBoundingClientRect();
		const s = hit(e.clientX - r.left, e.clientY - r.top);
		hover = s ? { span: s, x: e.clientX - r.left, y: e.clientY - r.top } : null;
	}
	function canvasUp(e: PointerEvent) {
		const el = e.currentTarget as HTMLElement;
		if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
		if (drag && !drag.moved) {
			const r = el.getBoundingClientRect();
			const s = hit(e.clientX - r.left, e.clientY - r.top);
			if (s) pickSlice(s);
		}
		drag = null;
	}
	function canvasDbl(e: MouseEvent) {
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const s = hit(e.clientX - r.left, e.clientY - r.top);
		if (s) fit(s);
	}

	// Overview: drag inside the brush moves it; drag elsewhere picks a new window; a click centres.
	function ovDown(e: PointerEvent) {
		const px = localX(e, e.currentTarget as HTMLElement) - LABEL;
		if (px < 0 || e.button !== 0) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		const bx = ((from - trace.start) / full) * trackW;
		const bw = (span / full) * trackW;
		brushDrag = win && px >= bx && px <= bx + bw ? { mode: "move", x0: px, from0: from } : { mode: "pick", x0: px, from0: from };
		if (brushDrag.mode === "pick") pick = { a: px, b: px };
	}
	function ovMove(e: PointerEvent) {
		if (!brushDrag) return;
		const px = Math.max(0, Math.min(trackW, localX(e, e.currentTarget as HTMLElement) - LABEL));
		if (brushDrag.mode === "move") setWindow(brushDrag.from0 + ((px - brushDrag.x0) / trackW) * full, span);
		else pick = { a: brushDrag.x0, b: px };
	}
	function ovUp(e: PointerEvent) {
		const el = e.currentTarget as HTMLElement;
		if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
		if (brushDrag?.mode === "pick" && pick) {
			const [a, b] = [Math.min(pick.a, pick.b), Math.max(pick.a, pick.b)];
			const ta = trace.start + (a / trackW) * full;
			if (b - a > 3) setWindow(ta, ((b - a) / trackW) * full);
			else setWindow(ta - span / 2, span);
		}
		brushDrag = null;
		pick = null;
	}

	// WASD, as in Perfetto, while the pointer is over the tracks.
	let inside = false;
	function onkey(e: KeyboardEvent) {
		if (!inside || e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
		const k = e.key.toLowerCase();
		const frac = hover ? hover.x / trackW : 0.5;
		if (k === "w") zoomAt(frac, 0.7);
		else if (k === "s") zoomAt(frac, 1 / 0.7);
		else if (k === "a") setWindow(from - span * 0.15, span);
		else if (k === "d") setWindow(from + span * 0.15, span);
		else if (k === "0") win = null;
		else return;
		e.preventDefault();
	}

	function toggle(id: number) {
		const next = new Set(collapsed);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		collapsed = next;
	}
	const turns = (t: Track) => t.running.length;
</script>

<svelte:window onkeydown={onkey} />

<div
	bind:this={scroller}
	class={cn("relative min-h-0 overflow-y-auto overflow-x-hidden", className)}
	role="presentation"
	data-window="{from},{from + span}"
	onscroll={(e) => (scrollTop = (e.currentTarget as HTMLElement).scrollTop)}
	onpointerenter={() => (inside = true)}
	onpointerleave={() => ((inside = false), (hover = null))}
>
	<div class="sticky top-0 z-20 bg-background">
		<canvas
			bind:this={overview}
			class="block cursor-crosshair"
			onpointerdown={ovDown}
			onpointermove={ovMove}
			onpointerup={ovUp}
		></canvas>
		{#if pick}
			<div class="pointer-events-none absolute top-3 bottom-0 border-x border-foreground bg-foreground/10" style:left="{LABEL + Math.min(pick.a, pick.b)}px" style:width="{Math.abs(pick.b - pick.a)}px"></div>
		{/if}
		<div class="relative">
			<canvas bind:this={ruler} class="block"></canvas>
			{#if win}
				<button
					type="button"
					class="absolute top-0.5 flex h-[18px] items-center rounded-sm border border-line bg-background px-1 text-[11px] text-foreground"
					style:left="{LABEL - 64}px"
					onclick={() => (win = null)}
					title="Show the whole run (0)">{(full / span).toFixed(full / span < 10 ? 1 : 0)}× ✕</button
				>
			{/if}
		</div>
	</div>

	<div class="relative" style:height="{layout.height}px">
		<!-- The canvas stays in view while the labels scroll with the content. -->
		<canvas
			bind:this={canvas}
			class="sticky z-10 block cursor-default"
			style:top="{OVERVIEW + RULER}px"
			style:margin-left="{LABEL}px"
			style:margin-bottom="-{Math.max(1, viewH - OVERVIEW - RULER)}px"
			onpointerdown={canvasDown}
			onpointermove={canvasMove}
			onpointerup={canvasUp}
			ondblclick={canvasDbl}
		></canvas>
		{#each layout.rows as r (r.kind === "group" ? `g${r.group.stream}` : r.track.id)}
			{#if r.kind === "group"}
				<button
					type="button"
					class="absolute left-0 flex items-center gap-1 border-b border-line bg-muted/40 px-2 text-left font-medium"
					style:top="{r.y}px"
					style:height="{r.h}px"
					style:width="100%"
					onclick={() => toggle(r.group.stream)}
				>
					<span class="w-3 text-muted-foreground">{collapsed.has(r.group.stream) ? "▸" : "▾"}</span>
					<span class="truncate font-mono">{r.group.name}</span>
					<span class="ml-2 shrink-0 text-muted-foreground">{r.group.tracks.length} tasks · {formatDuration(r.group.span.t1 - r.group.span.t0, trace.clocked)}</span>
				</button>
			{:else}
				<div
					class={cn("absolute left-0 flex flex-col justify-start border-r border-b border-line px-2 pt-1 pl-6", r.track.span.id === selected && "selected")}
					style:top="{r.y}px"
					style:height="{r.h}px"
					style:width="{LABEL}px"
				>
					<button type="button" class="truncate text-left font-mono hover:underline" onclick={() => pickSlice(r.track.span)} title="Select the task's span">{r.track.name}</button>
					<span class="text-[11px] text-muted-foreground">task {r.track.task} · {turns(r.track)} turns</span>
				</div>
			{/if}
		{/each}
	</div>

	{#if hover}
		{@const s = hover.span}
		<div
			class="pointer-events-none fixed z-30 max-w-[360px] rounded-sm border border-line bg-popover px-2 py-1 text-popover-foreground shadow-md"
			style:left="{(scroller?.getBoundingClientRect().left ?? 0) + LABEL + hover.x + 14}px"
			style:top="{(scroller?.getBoundingClientRect().top ?? 0) + OVERVIEW + RULER + hover.y + 14}px"
		>
			<div class="font-mono">{s.name}</div>
			<div class="text-muted-foreground">
				{s.kind} · {s.t1 > s.t0 ? formatDuration(s.t1 - s.t0, trace.clocked) : "instant"} · @{s.first}{s.last !== s.first ? `..@${s.last}` : ""}
			</div>
			{#each s.attrs.slice(0, 4) as [k, v] (k)}<div class="truncate font-mono text-[11px] text-muted-foreground">{k}: {v}</div>{/each}
		</div>
	{/if}
</div>

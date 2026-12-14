<script lang="ts">
	// Perfetto-style tracks: an overview of the whole run with a brush for the window on
	// screen, a time ruler, and collapsible groups of tracks with their slices stacked by
	// depth on a canvas, so tens of thousands of spans stay smooth. Ctrl/cmd + wheel or W/S
	// zoom, sideways scroll, drag or A/D pan, a click selects a slice, a double-click fits it.
	import { untrack } from "svelte";
	import { cn } from "#lib/utils.js";
	import { TimeWindow, formatDuration, formatTick, minWidth, niceStep, type TimeUnit } from "#lib/components/ui/time-window/index.js";
	import type { TraceGroup, TraceSlice, TraceTrack } from "./types.js";

	type Props = {
		groups: TraceGroup[];
		/** The run's range; defaults to the slices'. */
		start?: number;
		end?: number;
		unit?: TimeUnit;
		/** Suffix for `count` times, e.g. `fr`. */
		countLabel?: string;
		/** Names what is shown: a new value shows the whole run again; new data for the same identity keeps the window. */
		identity?: unknown;
		/** A vertical marker in the accent. When it moves off screen the window follows it. */
		cursor?: number | null;
		selected?: string | null;
		onselect?: (slice: TraceSlice) => void;
		/** Px for the name column. */
		labelWidth?: number;
		class?: string;
	};
	let {
		groups,
		start: startProp,
		end: endProp,
		unit = "ns",
		countLabel = "",
		identity = null,
		cursor = null,
		selected = null,
		onselect,
		labelWidth = 200,
		class: className,
	}: Props = $props();

	const LABEL = $derived(labelWidth);
	const OVERVIEW = 52;
	const RULER = 22;
	const GROUP_H = 24;
	const STATE_H = 6;
	const ROW_H = 18;
	const PAD = 4;

	let collapsed = $state(new Set<string>());
	const allTracks = $derived(groups.flatMap((g) => g.tracks));

	// ---- the run and the window on screen ----------------------------------------------
	const bounds = $derived.by(() => {
		let lo = Infinity,
			hi = -Infinity;
		if (startProp === undefined || endProp === undefined)
			for (const t of allTracks) {
				for (const row of t.rows) for (const s of row) (lo = Math.min(lo, s.t0)), (hi = Math.max(hi, s.t1));
				for (const [a, z] of t.running ?? []) (lo = Math.min(lo, a)), (hi = Math.max(hi, z));
			}
		const start = startProp ?? (Number.isFinite(lo) ? lo : 0);
		const end = Math.max(endProp ?? (Number.isFinite(hi) ? hi : 1), start + 1e-9);
		return { start, end, unit };
	});
	const tw = new TimeWindow(() => bounds, () => identity);
	const fmtDur = (d: number) => formatDuration(d, unit, countLabel);
	// A slice too short to see gets a window of at least 1 µs (or 4 positions).
	const fitSlice = (s: TraceSlice) => tw.fit(s.t0, s.t1, 0.1, minWidth(unit) * (unit === "count" ? 8 : 100));

	// ---- layout: rows of the track area -----------------------------------------------
	type Row = { kind: "group"; y: number; h: number; group: TraceGroup } | { kind: "track"; y: number; h: number; track: TraceTrack; group: TraceGroup };
	const layout = $derived.by(() => {
		const rows: Row[] = [];
		let y = 0;
		for (const g of groups) {
			rows.push({ kind: "group", y, h: GROUP_H, group: g });
			y += GROUP_H;
			if (collapsed.has(g.id)) continue;
			for (const t of g.tracks) {
				const h = PAD + (t.running ? STATE_H + 2 : 0) + Math.max(1, t.rows.length) * ROW_H + PAD;
				rows.push({ kind: "track", y, h, track: t, group: g });
				y += h;
			}
		}
		return { rows, height: y };
	});
	const rowsTop = (t: TraceTrack) => PAD + (t.running ? STATE_H + 2 : 0);

	// ---- elements and size ----------------------------------------------------------
	let scroller = $state<HTMLDivElement | null>(null);
	let canvas = $state<HTMLCanvasElement | null>(null);
	let overview = $state<HTMLCanvasElement | null>(null);
	let ruler = $state<HTMLCanvasElement | null>(null);
	let width = $state(800);
	let viewH = $state(400);
	let scrollTop = $state(0);
	const trackW = $derived(Math.max(50, width - LABEL));
	const x = (t: number) => ((t - tw.from) / tw.span) * trackW;
	const tAt = (px: number) => tw.from + (px / trackW) * tw.span;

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

	// ---- colours: read from the theme, again when it changes ---------------------------
	let css = $state({ fg: "#ddd", muted: "#888", line: "#333", bg: "#111", accent: "#e5a50a", ok: "#3a3", warn: "#e5a50a", fail: "#e5484d", info: "#38f" });
	$effect(() => {
		const el = scroller;
		if (!el) return;
		const read = () => {
			const s = getComputedStyle(el);
			const v = (n: string, d: string) => s.getPropertyValue(n).trim() || d;
			css = {
				fg: v("--foreground", "#ddd"),
				muted: v("--muted-foreground", "#888"),
				line: v("--line", v("--border", "#333")),
				bg: v("--background", "#111"),
				accent: v("--brand", "#e5a50a"),
				ok: v("--ok", "#3a3"),
				warn: v("--warn", "#e5a50a"),
				fail: v("--fail", "#e5484d"),
				info: v("--info", "#38f"),
			};
		};
		read();
		const mo = new MutationObserver(read);
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
		return () => mo.disconnect();
	});
	const hueCache = new Map<string, number>();
	function hue(name: string): number {
		let h = hueCache.get(name);
		if (h === undefined) {
			let v = 2166136261;
			for (let i = 0; i < name.length; i++) v = Math.imul(v ^ name.charCodeAt(i), 16777619);
			h = (v >>> 0) % 360;
			hueCache.set(name, h);
		}
		return h;
	}
	function sliceFill(s: TraceSlice): string {
		switch (s.tone) {
			case "fail":
				return css.fail;
			case "warn":
				return css.warn;
			case "ok":
				return css.ok;
			case "info":
				return css.info;
			case "muted":
				return css.muted;
		}
		return s.style === "strong" ? `hsl(${hue(s.name)} 55% 52%)` : `hsl(${hue(s.name)} 42% 38%)`;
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

	// Bring the cursor on screen when it moves (stepping through a run). Only a new cursor
	// does this: panning or zooming away from it must not pull the view back.
	/** Set when the selection came from a click in the tracks: it is already on screen. */
	let pickedHere = false;
	function pickSlice(s: TraceSlice) {
		pickedHere = true;
		onselect?.(s);
		// A click on the slice already selected moves nothing; do not swallow the next step.
		setTimeout(() => (pickedHere = false), 0);
	}
	$effect(() => {
		const t = cursor;
		untrack(() => {
			if (pickedHere) {
				pickedHere = false;
				return;
			}
			if (t !== null) tw.reveal(t);
		});
	});

	// ---- overview: each track's busy time over the whole run, and the brush --------
	const BUCKETS = 400;
	const density = $derived.by(() => {
		const { start } = bounds;
		const full = tw.full;
		return allTracks.map((t) => {
			const b = new Float32Array(BUCKETS);
			const w = full / BUCKETS;
			const intervals: [number, number][] = t.running ?? (t.rows[0] ?? []).map((s) => [s.t0, s.t1] as [number, number]);
			for (const [a, z] of intervals) {
				let i = Math.max(0, Math.floor((a - start) / w));
				const last = Math.min(BUCKETS - 1, Math.floor((z - start) / w));
				for (; i <= last; i++) {
					const lo = start + i * w;
					b[i] += Math.max(0, Math.min(z, lo + w) - Math.max(a, lo)) / w;
				}
			}
			return b;
		});
	});
	$effect(() => {
		if (!overview) return;
		const g = prep(overview, width, OVERVIEW);
		const w = trackW;
		const full = tw.full;
		const { start } = bounds;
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
				g.fillStyle = `hsl(${hue(allTracks[k].name + allTracks[k].id)} 50% ${22 + 38 * v}%)`;
				g.fillRect((i / BUCKETS) * w, 14 + k * bandH, w / BUCKETS + 0.5, Math.max(1, bandH - 1));
			}
		});
		const step = niceStep(full, w);
		g.fillStyle = css.muted;
		g.font = "10px ui-monospace, monospace";
		for (let t = 0; t <= full; t += step) {
			const px = (t / full) * w;
			g.fillRect(px, 0, 1, 4);
			g.fillText(formatTick(t, step, unit, countLabel), px + 3, 10);
		}
		const bx = ((tw.from - start) / full) * w;
		const bw = Math.max(2, (tw.span / full) * w);
		g.fillStyle = "rgba(0,0,0,0.45)";
		g.fillRect(0, 12, bx, OVERVIEW - 12);
		g.fillRect(bx + bw, 12, w - bx - bw, OVERVIEW - 12);
		g.strokeStyle = css.fg;
		g.lineWidth = 1;
		g.strokeRect(bx + 0.5, 12.5, bw - 1, OVERVIEW - 13);
		if (cursor !== null) {
			g.fillStyle = css.accent;
			g.fillRect(((cursor - start) / full) * w, 12, 1, OVERVIEW - 12);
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
		const { start } = bounds;
		const step = niceStep(tw.span, trackW);
		g.fillStyle = css.muted;
		g.font = "10px ui-monospace, monospace";
		g.fillText(`${fmtDur(tw.span)} on screen`, 8, 14);
		g.save();
		g.translate(LABEL, 0);
		const first = Math.ceil((tw.from - start) / step) * step;
		for (let t = first; t <= tw.from - start + tw.span; t += step) {
			const px = x(t + start);
			g.fillRect(px, RULER - 6, 1, 6);
			g.fillText(formatTick(t, step, unit, countLabel), px + 3, 12);
		}
		g.restore();
		g.fillStyle = css.line;
		g.fillRect(0, RULER - 1, width, 1);
	});

	// ---- tracks ---------------------------------------------------------------------------
	/** The first index in a start-sorted row whose slice ends at or after t. */
	function firstEnding(row: TraceSlice[], t: number): number {
		let lo = 0,
			hi = row.length;
		while (lo < hi) {
			const m = (lo + hi) >> 1;
			if (row[m].t1 < t) lo = m + 1;
			else hi = m;
		}
		return lo;
	}

	$effect(() => {
		if (!canvas) return;
		const h = viewH - OVERVIEW - RULER;
		const g = prep(canvas, trackW, Math.max(1, h));
		const { start } = bounds;
		const top = scrollTop;
		const from = tw.from;
		const to = tw.to;
		const ticks = niceStep(tw.span, trackW);
		g.fillStyle = css.line;
		for (let t = Math.ceil((from - start) / ticks) * ticks; t <= to - start; t += ticks) g.fillRect(x(t + start), 0, 1, h);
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
			const sy = y0 + PAD;
			if (t.running) {
				g.fillStyle = css.ok;
				let lastPx = -1;
				for (const [a, z] of t.running) {
					if (z < from || a > to) continue;
					const px0 = Math.max(0, x(a));
					const px1 = Math.min(trackW, x(z));
					if (px1 - px0 < 1 && Math.floor(px0) === lastPx) continue;
					g.fillRect(px0, sy, Math.max(1, px1 - px0), STATE_H);
					lastPx = Math.floor(px0);
				}
			}
			const base = y0 + rowsTop(t);
			t.rows.forEach((row, depth) => {
				const ry = base + depth * ROW_H;
				if (ry > h || ry + ROW_H < 0) return;
				let last = -1;
				for (let i = firstEnding(row, from); i < row.length; i++) {
					const s = row[i];
					if (s.t0 > to) break;
					const px0 = x(s.t0);
					const px1 = x(s.t1);
					if (px1 - px0 < 1 && Math.floor(px0) === last) continue;
					last = Math.floor(px0);
					const bx = Math.max(-1, px0);
					const bw = Math.max(1.5, Math.min(trackW + 1, px1) - bx);
					const wait = s.style === "wait";
					if (wait) {
						g.strokeStyle = s.tone && s.tone !== "neutral" ? sliceFill(s) : css.muted;
						g.setLineDash([3, 2]);
						g.strokeRect(bx + 0.5, ry + 2.5, Math.max(1, bw - 1), ROW_H - 5);
						g.setLineDash([]);
					} else {
						g.fillStyle = sliceFill(s);
						g.fillRect(bx, ry + 1, bw, ROW_H - 2);
					}
					if (s.id === selected) {
						g.strokeStyle = css.fg;
						g.lineWidth = 2;
						g.strokeRect(bx, ry + 1, Math.max(bw, 3), ROW_H - 2);
						g.lineWidth = 1;
					}
					if (bw > 24) {
						const label = wait ? s.name : `${s.name}${bw > 140 && s.t1 > s.t0 ? ` ${fmtDur(s.t1 - s.t0)}` : ""}`;
						const fit = Math.floor((bw - 6) / charW);
						if (fit >= 2) {
							g.fillStyle = wait ? css.muted : "#fff";
							g.fillText(label.length > fit ? label.slice(0, fit - 1) + "…" : label, bx + 3, ry + ROW_H / 2);
						}
					}
				}
			});
			g.fillStyle = css.line;
			g.fillRect(0, y0 + r.h - 1, trackW, 1);
		}
		if (cursor !== null && cursor >= from && cursor <= to) {
			g.fillStyle = css.accent;
			g.fillRect(x(cursor), 0, 1, h);
		}
	});

	// ---- hit testing and interaction --------------------------------------------------------
	function hit(px: number, py: number): TraceSlice | null {
		const y = py + scrollTop;
		const r = layout.rows.find((r) => y >= r.y && y < r.y + r.h);
		if (!r || r.kind !== "track") return null;
		const depth = Math.floor((y - r.y - rowsTop(r.track)) / ROW_H);
		const row = r.track.rows[depth];
		if (!row || depth < 0) return null;
		const slop = (3 / trackW) * tw.span;
		const t = tAt(px);
		let best: TraceSlice | null = null;
		for (let i = firstEnding(row, t - slop); i < row.length; i++) {
			const s = row[i];
			if (s.t0 > t + slop) break;
			if (!best || Math.abs((s.t0 + s.t1) / 2 - t) < Math.abs((best.t0 + best.t1) / 2 - t)) best = s;
		}
		return best;
	}

	let hover = $state<{ slice: TraceSlice; x: number; y: number } | null>(null);
	let drag: { x: number; from: number; moved: boolean } | null = null;
	let brushDrag: { mode: "move" | "pick"; x0: number; from0: number } | null = null;
	let pick = $state<{ a: number; b: number } | null>(null);

	const localX = (e: MouseEvent, el: HTMLElement) => e.clientX - el.getBoundingClientRect().left;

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
				tw.zoomAt(px / trackW, Math.exp(lines(e.deltaY) * 0.004));
				return;
			}
			const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY || e.deltaX : 0;
			if (!sideways) return;
			e.preventDefault();
			tw.pan((lines(sideways) / trackW) * tw.span);
		};
		el.addEventListener("wheel", onwheel, { passive: false });
		return () => el.removeEventListener("wheel", onwheel);
	});

	function canvasDown(e: PointerEvent) {
		if (e.button !== 0) return;
		drag = { x: e.clientX, from: tw.from, moved: false };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}
	function canvasMove(e: PointerEvent) {
		const el = e.currentTarget as HTMLElement;
		if (drag) {
			const dx = e.clientX - drag.x;
			if (!drag.moved && Math.abs(dx) < 4) return;
			drag.moved = true;
			hover = null;
			tw.set(drag.from - (dx / trackW) * tw.span, tw.span);
			return;
		}
		const r = el.getBoundingClientRect();
		const s = hit(e.clientX - r.left, e.clientY - r.top);
		hover = s ? { slice: s, x: e.clientX - r.left, y: e.clientY - r.top } : null;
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
		if (s) fitSlice(s);
	}

	// Overview: drag inside the brush moves it; drag elsewhere picks a new window; a click centres.
	function ovDown(e: PointerEvent) {
		const px = localX(e, e.currentTarget as HTMLElement) - LABEL;
		if (px < 0 || e.button !== 0) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		const bx = ((tw.from - bounds.start) / tw.full) * trackW;
		const bw = (tw.span / tw.full) * trackW;
		brushDrag = tw.win && px >= bx && px <= bx + bw ? { mode: "move", x0: px, from0: tw.from } : { mode: "pick", x0: px, from0: tw.from };
		if (brushDrag.mode === "pick") pick = { a: px, b: px };
	}
	function ovMove(e: PointerEvent) {
		if (!brushDrag) return;
		const px = Math.max(0, Math.min(trackW, localX(e, e.currentTarget as HTMLElement) - LABEL));
		if (brushDrag.mode === "move") tw.set(brushDrag.from0 + ((px - brushDrag.x0) / trackW) * tw.full, tw.span);
		else pick = { a: brushDrag.x0, b: px };
	}
	function ovUp(e: PointerEvent) {
		const el = e.currentTarget as HTMLElement;
		if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
		if (brushDrag?.mode === "pick" && pick) {
			const [a, b] = [Math.min(pick.a, pick.b), Math.max(pick.a, pick.b)];
			const ta = bounds.start + (a / trackW) * tw.full;
			if (b - a > 3) tw.set(ta, ((b - a) / trackW) * tw.full);
			else tw.set(ta - tw.span / 2, tw.span);
		}
		brushDrag = null;
		pick = null;
	}

	// WASD, as in Perfetto, while the pointer is over the tracks.
	let inside = false;
	function onkey(e: KeyboardEvent) {
		const t = e.target as HTMLElement | null;
		if (!inside || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
		if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
		if (e.key === "End") {
			tw.toEnd();
			e.preventDefault();
			return;
		}
		const k = e.key.toLowerCase();
		const frac = hover ? hover.x / trackW : 0.5;
		if (k === "w") tw.zoomAt(frac, 0.7);
		else if (k === "s") tw.zoomAt(frac, 1 / 0.7);
		else if (k === "a") tw.set(tw.from - tw.span * 0.15, tw.span);
		else if (k === "d") tw.set(tw.from + tw.span * 0.15, tw.span);
		else if (k === "0") tw.reset();
		else return;
		e.preventDefault();
	}

	function toggle(id: string) {
		const next = new Set(collapsed);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		collapsed = next;
	}
</script>

<svelte:window onkeydown={onkey} />

<div
	bind:this={scroller}
	class={cn("relative min-h-0 overflow-x-hidden overflow-y-auto text-xs", className)}
	role="presentation"
	data-window="{tw.from},{tw.to}"
	onscroll={(e) => (scrollTop = (e.currentTarget as HTMLElement).scrollTop)}
	onpointerenter={() => (inside = true)}
	onpointerleave={() => ((inside = false), (hover = null))}
>
	<div class="sticky top-0 z-20 bg-background">
		<canvas bind:this={overview} class="block cursor-crosshair" onpointerdown={ovDown} onpointermove={ovMove} onpointerup={ovUp}></canvas>
		{#if pick}
			<div class="pointer-events-none absolute top-3 bottom-0 border-x border-foreground bg-foreground/10" style:left="{LABEL + Math.min(pick.a, pick.b)}px" style:width="{Math.abs(pick.b - pick.a)}px"></div>
		{/if}
		<div class="relative">
			<canvas bind:this={ruler} class="block"></canvas>
			{#if tw.win}
				<button
					type="button"
					class="absolute top-0.5 flex h-[18px] items-center rounded-sm border border-line bg-background px-1 text-[11px] text-foreground"
					style:left="{LABEL - 64}px"
					onclick={() => tw.reset()}
					title="Show the whole run (0)">{tw.factor.toFixed(tw.factor < 10 ? 1 : 0)}× ✕</button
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
		{#each layout.rows as r (r.kind === "group" ? `g:${r.group.id}` : `t:${r.group.id}:${r.track.id}`)}
			{#if r.kind === "group"}
				<button
					type="button"
					class="absolute left-0 flex w-full items-center gap-1 border-b border-line bg-muted/40 px-2 text-left font-medium"
					style:top="{r.y}px"
					style:height="{r.h}px"
					aria-expanded={!collapsed.has(r.group.id)}
					onclick={() => toggle(r.group.id)}
				>
					<span class="w-3 text-muted-foreground">{collapsed.has(r.group.id) ? "▸" : "▾"}</span>
					<span class="truncate font-mono">{r.group.name}</span>
					{#if r.group.caption}<span class="ml-2 shrink-0 text-muted-foreground">{r.group.caption}</span>{/if}
				</button>
			{:else}
				{@const slice = r.track.slice}
				<div
					class={cn("absolute left-0 flex flex-col justify-start border-r border-b border-line px-2 pt-1 pl-6", slice && slice.id === selected && "selected")}
					style:top="{r.y}px"
					style:height="{r.h}px"
					style:width="{LABEL}px"
				>
					{#if slice}
						<button type="button" class="truncate text-left font-mono hover:underline" onclick={() => pickSlice(slice)} title={r.track.name}>{r.track.name}</button>
					{:else}
						<span class="truncate font-mono" title={r.track.name}>{r.track.name}</span>
					{/if}
					{#if r.track.caption}<span class="truncate text-[11px] text-muted-foreground">{r.track.caption}</span>{/if}
				</div>
			{/if}
		{/each}
	</div>

	{#if hover}
		{@const s = hover.slice}
		<div
			class="pointer-events-none fixed z-30 max-w-[360px] rounded-sm border border-line bg-popover px-2 py-1 text-popover-foreground shadow-md"
			style:left="{(scroller?.getBoundingClientRect().left ?? 0) + LABEL + hover.x + 14}px"
			style:top="{(scroller?.getBoundingClientRect().top ?? 0) + OVERVIEW + RULER + hover.y + 14}px"
		>
			<div class="font-mono">{s.name}</div>
			<div class="text-muted-foreground">{[s.kind, s.t1 > s.t0 ? fmtDur(s.t1 - s.t0) : "instant"].filter(Boolean).join(" · ")}</div>
			{#each (s.detail ?? []).slice(0, 4) as line, i (i)}<div class="truncate font-mono text-[11px] text-muted-foreground">{line}</div>{/each}
		</div>
	{/if}
</div>

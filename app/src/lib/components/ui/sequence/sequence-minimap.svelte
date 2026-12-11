<script lang="ts">
	import { cn } from "$lib/utils.js";
	import type { SequenceLane, SequenceRow } from "./types.js";

	type Props = {
		lanes: SequenceLane[];
		rows: SequenceRow[];
		/** Rows in view in the sequence, drawn as a frame. */
		window?: { first: number; last: number } | null;
		/** Rows after this index are dimmed, as in the sequence. */
		cursor?: number | null;
		/** Called with a row index when the map is clicked or dragged. */
		onjump?: (index: number) => void;
		class?: string;
	};

	let { lanes, rows, window = null, cursor = null, onjump, class: className }: Props = $props();

	let box = $state<HTMLDivElement | null>(null);
	let canvas = $state<HTMLCanvasElement | null>(null);
	let width = $state(0);
	let height = $state(0);
	// Bumped when the theme changes, so var() colours are read again.
	let theme = $state(0);

	const index = $derived(new Map(lanes.map((l, i) => [l.id, i])));
	// Px per row: the whole run fits, but a short run is not stretched past 4px a row.
	const pitch = $derived(rows.length ? Math.min(height / rows.length, 4) : 0);

	$effect(() => {
		if (!box) return;
		const ro = new ResizeObserver(([e]) => {
			width = e.contentRect.width;
			height = e.contentRect.height;
		});
		ro.observe(box);
		const mo = new MutationObserver(() => theme++);
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
		return () => {
			ro.disconnect();
			mo.disconnect();
		};
	});

	/** Resolve any CSS colour, including var(), to what canvas accepts. */
	function resolve(colors: (string | undefined)[]): string[] {
		const probe = document.createElement("span");
		box!.appendChild(probe);
		const out = colors.map((c) => {
			probe.style.color = c ?? "var(--muted-foreground)";
			return getComputedStyle(probe).color;
		});
		probe.remove();
		return out;
	}

	$effect(() => {
		void theme;
		if (!canvas || !box || width === 0 || height === 0) return;
		const dpr = devicePixelRatio || 1;
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(height * dpr);
		const g = canvas.getContext("2d");
		if (!g) return;
		g.setTransform(dpr, 0, 0, dpr, 0, 0);
		g.clearRect(0, 0, width, height);
		const n = rows.length;
		if (n === 0) return;
		const colors = resolve(lanes.map((l) => l.color));
		const pad = 4;
		const x = (i: number) => pad + ((i + 0.5) / lanes.length) * (width - 2 * pad);
		const step = pitch;
		// Rows thicker than 3px leave a 1px gap, so neighbours stay apart.
		const h = step >= 3 ? Math.min(step - 1, 3) : Math.max(step, 1);
		for (let i = 0; i < n; i++) {
			const r = rows[i];
			const a = index.get(r.from) ?? 0;
			const b = r.to === undefined ? a : (index.get(r.to) ?? a);
			g.globalAlpha = (cursor !== null && i > cursor) || r.outside ? 0.35 : 1;
			// A row is colored by the lane it lands on: for a delivery, the actor that ran it.
			// A struck-through row never landed, so it takes its sender's colour.
			g.fillStyle = colors[r.crossed ? a : b];
			const y = i * step + (step - h) / 2;
			if (a === b) g.fillRect(x(a) - 1.5, y, 3, h);
			else g.fillRect(Math.min(x(a), x(b)), y, Math.abs(x(b) - x(a)), h);
		}
		g.globalAlpha = 1;
	});

	function jump(e: PointerEvent) {
		if (!box || rows.length === 0) return;
		const r = box.getBoundingClientRect();
		const i = Math.floor((e.clientY - r.top) / (pitch || 1));
		onjump?.(Math.max(0, Math.min(rows.length - 1, i)));
	}

	const frame = $derived(window && rows.length ? { top: window.first * pitch, height: (window.last - window.first + 1) * pitch } : null);
</script>

<!-- A pointer aid only: every jump it offers has a key in the sequence. -->
<div
	bind:this={box}
	data-slot="sequence-minimap"
	aria-hidden="true"
	class={cn("relative cursor-pointer touch-none select-none", className)}
	onpointerdown={(e) => {
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		jump(e);
	}}
	onpointermove={(e) => {
		if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) jump(e);
	}}
>
	<canvas bind:this={canvas} class="absolute inset-0 size-full"></canvas>
	{#if frame}
		<div
			class="pointer-events-none absolute inset-x-0 border-y border-foreground/40 bg-foreground/5"
			style:top="{frame.top}px"
			style:height="{Math.max(frame.height, 4)}px"
		></div>
	{/if}
	{#if cursor !== null && rows.length}
		<!-- Text colour, not the accent: the accent is too close to the second actor colour. -->
		<div class="pointer-events-none absolute inset-x-0 h-px bg-foreground" style:top="{(cursor + 0.5) * pitch}px"></div>
	{/if}
</div>

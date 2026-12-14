// The window of a time axis on screen, shared by the trace views: zoom around a point, pan,
// fit a span, and follow the end of a run that is still growing.
import { untrack } from "svelte";
import { minWidth, type TimeUnit } from "./time.js";

export type TimeBounds = { start: number; end: number; unit: TimeUnit };

export class TimeWindow {
	/** The window, or null for the whole run. */
	win = $state<{ from: number; to: number } | null>(null);
	#bounds: () => TimeBounds;

	/**
	 * Create it while a component initialises. A new `identity` shows the whole run again;
	 * while the bounds grow under the same identity the window stays put, and a window that
	 * reaches the end keeps following it.
	 */
	constructor(bounds: () => TimeBounds, identity: () => unknown = () => null) {
		this.#bounds = bounds;
		$effect(() => {
			void identity();
			untrack(() => (this.win = null));
		});
		let lastEnd = untrack(() => bounds().end);
		$effect(() => {
			const end = bounds().end;
			untrack(() => {
				const w = this.win;
				if (w && w.to >= lastEnd - (w.to - w.from) * 0.001) this.win = { from: end - (w.to - w.from), to: end };
				lastEnd = end;
			});
		});
	}

	get start() {
		return this.#bounds().start;
	}
	get end() {
		return this.#bounds().end;
	}
	get full() {
		const b = this.#bounds();
		return Math.max(b.end - b.start, 1e-9);
	}
	get from() {
		return this.win ? this.win.from : this.start;
	}
	get span() {
		return this.win ? this.win.to - this.win.from : this.full;
	}
	get to() {
		return this.from + this.span;
	}
	get zoomed() {
		return this.win !== null && this.span < this.full * 0.999;
	}
	/** How far in: `full / span`. */
	get factor() {
		return this.full / this.span;
	}

	/** Show [from, from + width), clamped to the run, keeping the width where it can. */
	set(from: number, width: number) {
		const { start, end, unit } = this.#bounds();
		const full = this.full;
		const w = Math.min(full, Math.max(full * 1e-7, minWidth(unit), width));
		const lo = Math.min(Math.max(from, start), end - w);
		this.win = w >= full ? null : { from: lo, to: lo + w };
	}
	/** Scale by factor, keeping the time under frac (0..1 across the axis) in place. */
	zoomAt(frac: number, factor: number) {
		const t = this.from + frac * this.span;
		const w = this.span * factor;
		this.set(t - frac * w, w);
	}
	/** Move by dt, keeping the width. */
	pan(dt: number) {
		if (this.win) this.set(this.from + dt, this.span);
	}
	/** Fit [t0, t1] with a margin of pad × its length on each side. */
	fit(t0: number, t1: number, pad = 0.04, least = 0) {
		const d = Math.max(t1 - t0, least);
		if (d <= 0) return;
		this.set(t0 - d * pad, d * (1 + 2 * pad));
	}
	/** Centre t, keeping the width, if it is off screen. */
	reveal(t: number) {
		if (this.win && (t < this.win.from || t > this.win.to)) this.set(t - this.span / 2, this.span);
	}
	/** To the end of the run; a growing run's window then follows it. */
	toEnd() {
		this.set(this.end - this.span, this.span);
	}
	reset() {
		this.win = null;
	}
}

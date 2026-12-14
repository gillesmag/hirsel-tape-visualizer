// Time axes for traces: the unit a time is in, and labels for durations and ticks.

/** What one unit of time on the axis is. `count` is a plain position, e.g. a step or frame index. */
export type TimeUnit = "ns" | "us" | "ms" | "s" | "count";

const NS: Record<Exclude<TimeUnit, "count">, number> = { ns: 1, us: 1e3, ms: 1e6, s: 1e9 };

/** The narrowest window worth showing, in the unit: 10 ns of clock, or half a position. */
export const minWidth = (unit: TimeUnit) => (unit === "count" ? 0.5 : 10 / NS[unit]);

/** A duration in the unit, in the largest unit that keeps it readable: `1.2 ms`, `38 µs`. */
export function formatDuration(d: number, unit: TimeUnit, countLabel = ""): string {
	if (unit === "count") return `${Math.round(d)}${countLabel ? ` ${countLabel}` : ""}`;
	const ns = d * NS[unit];
	if (ns < 1e3) return `${Math.round(ns)} ns`;
	if (ns < 1e6) return `${(ns / 1e3).toFixed(ns < 1e4 ? 1 : 0)} µs`;
	if (ns < 1e9) return `${(ns / 1e6).toFixed(ns < 1e7 ? 2 : 1)} ms`;
	if (ns < 6e10) return `${(ns / 1e9).toFixed(2)} s`;
	const s = Math.round(ns / 1e9);
	return s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

/** A round tick spacing that puts about `target` px between ticks. */
export function niceStep(range: number, px: number, target = 110): number {
	const want = (range / Math.max(px, 1)) * target;
	const p = Math.pow(10, Math.floor(Math.log10(want)));
	for (const m of [1, 2, 5, 10]) if (m * p >= want * (1 - 1e-9)) return m * p;
	return 10 * p;
}

/** A tick label with as many decimals as the spacing between ticks needs. */
export function formatTick(t: number, step: number, unit: TimeUnit, countLabel = "", extraDecimals = 0): string {
	if (unit === "count") return `${Math.round(t)}${countLabel ? ` ${countLabel}` : ""}`;
	const ns = t * NS[unit];
	const stepNs = step * NS[unit];
	const [div, name] = stepNs >= 1e8 ? [1e9, "s"] : stepNs >= 1e5 ? [1e6, "ms"] : stepNs >= 1e2 ? [1e3, "µs"] : [1, "ns"];
	const decimals = Math.min(6, Math.max(0, Math.ceil(-Math.log10(stepNs / div)) + extraDecimals));
	return `${(ns / div).toFixed(decimals)} ${name}`;
}

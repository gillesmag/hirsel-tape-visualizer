export type TraceTone = "neutral" | "muted" | "info" | "ok" | "warn" | "fail";

/** One span on a track. Times are in the component's `unit`. */
export type TraceSlice = {
	/** Stable across reloads: the selection and the view keep it. */
	id: string;
	name: string;
	t0: number;
	t1: number;
	/** A word for the tooltip, e.g. the span's kind. */
	kind?: string;
	/** `fill` (default), `strong` (a brighter fill, e.g. calls out of the process) or `wait` (dashed outline: parked, not working). */
	style?: "fill" | "strong" | "wait";
	/** A state colour. Without one (or `neutral`) the fill is a hue taken from the name, so equal names match. */
	tone?: TraceTone;
	/** Extra tooltip lines, e.g. `key: value` attributes. The first four are shown. */
	detail?: string[];
};

/** A track: its slices by depth, each row sorted by start and not overlapping. */
export type TraceTrack = {
	id: string;
	name: string;
	/** A second line under the name, e.g. `task 3 · 12 turns`. */
	caption?: string;
	rows: TraceSlice[][];
	/** [start, end) intervals when the track was busy: a thin bar above its rows and the overview's density. */
	running?: [number, number][];
	/** Selected by clicking the track's name, e.g. the span covering the whole track. */
	slice?: TraceSlice;
};

/** A collapsible group of tracks. */
export type TraceGroup = {
	id: string;
	name: string;
	/** Text after the name, e.g. `4 tasks · 196 ms`. */
	caption?: string;
	tracks: TraceTrack[];
};

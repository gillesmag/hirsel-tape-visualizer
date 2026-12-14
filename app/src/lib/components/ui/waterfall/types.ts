export type WaterfallTone = "neutral" | "muted" | "info" | "ok" | "warn" | "fail";

/** A span and the spans inside it. Times are in the component's `unit`. */
export type WaterfallSpan = {
	/** Stable across reloads: the selection and folds keep it. */
	id: string;
	name: string;
	t0: number;
	t1: number;
	/** A short word before the name, e.g. the span's kind. */
	kind?: string;
	/** Bar colour, any CSS colour; defaults to `--chart-1`. A `fail` tone overrides it. */
	color?: string;
	/** `wait` draws a dashed outline: parked, not working. */
	style?: "fill" | "wait";
	/** Colours the name (and the bar, for `fail`). */
	tone?: WaterfallTone;
	/** Extra lines for the hover title, e.g. `key: value` attributes. */
	detail?: string[];
	children: WaterfallSpan[];
};

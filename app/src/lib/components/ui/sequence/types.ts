export type SequenceTone = "neutral" | "muted" | "ok" | "warn" | "fail" | "info";

export type SequenceLane = {
	id: string;
	label: string;
	/** Tone of the header, e.g. an actor's life at the cursor. */
	tone?: SequenceTone;
	/** Hover text for the header. */
	title?: string;
	/** Short text after the label, e.g. `×40` for a folded group. */
	suffix?: string;
	/** A count shown in the fail tone, e.g. refusals inside a folded group. */
	alert?: number;
	/** The lane's identity colour (any CSS colour, e.g. `var(--chart-1)`), shown as a swatch
	 * in the header and used by the minimap. Omit for a neutral lane. */
	color?: string;
};

export type SequenceRow = {
	id: string | number;
	from: string;
	/** Omit, or equal to `from`, for a mark on one lane (an event). */
	to?: string;
	label: string;
	/** Text after the arrow, e.g. a refusal reason. */
	note?: string;
	tone?: SequenceTone;
	/** Draw the arrow struck through: a message that did not arrive. */
	crossed?: boolean;
	/** Text in the left gutter, e.g. virtual time. */
	gutter?: string;
	/** Mark the row as a search match. */
	match?: boolean;
	/** Dim the row: it is outside the range in focus. */
	outside?: boolean;
	/** Tint the row: it is inside a selected range. */
	ranged?: boolean;
};

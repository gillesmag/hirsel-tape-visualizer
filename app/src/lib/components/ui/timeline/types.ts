export type TimelineTone = "neutral" | "muted" | "ok" | "warn" | "fail" | "info";

export type TimelineLane = { id: string; label: string };

export type TimelineItem = {
	id: string | number;
	lane: string;
	start: number;
	/** Omit for a point in time. */
	end?: number;
	label?: string;
	tone?: TimelineTone;
};

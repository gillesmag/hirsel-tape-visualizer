import type { Snippet } from "svelte";

export type Column<T> = {
	id: string;
	header: string;
	/** Value used for sorting and, without `cell`, for display. */
	value?: (row: T) => string | number | null | undefined;
	/** Custom cell content. */
	cell?: Snippet<[T]>;
	/** Initial width in px. */
	width?: number;
	/** Take the remaining width. */
	grow?: boolean;
	align?: "left" | "right";
	mono?: boolean;
	muted?: boolean;
	/** Defaults to true when `value` is given. */
	sortable?: boolean;
};

export type Sort = { id: string; dir: "asc" | "desc" } | null;

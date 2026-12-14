// Field spans of a frame's or a block head's bytes, for the hex view. Field order follows
// the frame decoder in crates/hirsel-tape-format/src/frames.rs; only the fields whose
// layout is fixed by the kind are split out, the rest is one span.
import type { Block, Frame } from "#lib/tape.js";
import type { HexSpan as Span } from "#lib/components/ui/hex-view/index.js";

const C = {
	head: "var(--chart-1)",
	gap: "var(--chart-2)",
	task: "var(--chart-3)",
	op: "var(--chart-4)",
	obj: "var(--chart-5)",
	args: "var(--brand, var(--chart-1))",
	out: "var(--chart-2)",
	rest: "var(--muted-foreground)",
};

function varint(bytes: number[], at: number): number {
	let i = at;
	while (i < bytes.length && bytes[i] & 0x80) i++;
	return Math.min(i + 1, bytes.length);
}

function args(bytes: number[], at: number): number {
	const end = varint(bytes, at);
	const n = bytes.slice(at, end).reduce((v, b, i) => v + (b & 0x7f) * 2 ** (7 * i), 0);
	if (n <= 16) return end + n;
	if (n === 17) return end + 8;
	// Buffered: two spare capacities, then the plain arguments' length and bytes.
	let i = varint(bytes, end);
	i = varint(bytes, i);
	return args(bytes, i);
}

export function frameSpans(f: Frame): Span[] {
	if (!f.bytes || f.head === undefined) return [];
	const bytes = Array.from({ length: f.bytes.length / 2 }, (_, i) => parseInt(f.bytes!.slice(i * 2, i * 2 + 2), 16));
	const spans: Span[] = [];
	let at = 0;
	const push = (to: number, label: string, tone: string) => {
		to = Math.min(to, bytes.length);
		if (to > at) spans.push({ from: at, to, label, tone });
		at = to;
	};
	const hasTask = (f.head & 0x10) !== 0;
	push(1, `head 0x${f.head.toString(16).padStart(2, "0")}`, C.head);
	const gapFirst = ["DONE", "TURN", "WAKE", "WAIT", "CANCEL", "OBSERVE", "RETIRED"].includes(f.kind);
	if (gapFirst) push(varint(bytes, at), `gap ${f.gap}`, C.gap);
	if (hasTask && f.task !== undefined) push(varint(bytes, at), `task ${f.task}`, C.task);
	switch (f.kind) {
		case "ISSUE":
		case "OP":
			push(at + 1, `op ${f.op} ${f.opName}`, C.op);
			push(varint(bytes, at), `object ${f.object}`, C.obj);
			push(args(bytes, at), `args (${f.args?.form})`, C.args);
			if (f.kind === "OP") push(bytes.length, `out ${f.out?.status}`, C.out);
			break;
		case "DONE":
			push(bytes.length, `out ${f.out?.status}`, C.out);
			break;
		case "WAKE":
			push(at + 1, `reason ${f.reason}`, C.op);
			break;
		case "TURN":
		case "WAIT":
		case "CANCEL":
			break;
		default:
			if (!gapFirst && f.gap !== undefined) push(varint(bytes, at), `gap ${f.gap}`, C.gap);
	}
	push(bytes.length, "body", C.rest);
	return spans;
}

export function blockSpans(b: Block): Span[] {
	return [
		{ from: 0, to: 1, label: `flags ${b.flags}`, tone: C.head },
		{ from: 1, to: 4, label: "magic HTB", tone: C.gap },
		{ from: 4, to: 8, label: `stream ${b.stream}`, tone: C.task },
		{ from: 8, to: 16, label: `seq ${b.seq}`, tone: C.op },
		{ from: 16, to: 20, label: `len ${b.len}`, tone: C.obj },
	];
}

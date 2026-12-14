// The JSON `tape-json` prints, and what the debugger derives from it. No UI here.
import type { SequenceLane, SequenceRow, SequenceTone } from "#lib/components/ui/sequence/index.js";
import type { TimelineItem, TimelineLane } from "#lib/components/ui/timeline/index.js";

export type Shown = { len: number; hex: string; cut: boolean; text: string | null };
export type Args =
	| { form: "literal"; bytes: Shown }
	| { form: "digest"; xxh3: string }
	| { form: "buffered"; spare: [number, number]; arguments: Args };
export type Out = { status: string; value: number; written: number | null; payload: Shown };

export type Kind =
	| "ISSUE" | "DONE" | "OP" | "WAKE" | "CANCEL" | "CHOOSE" | "GRANT" | "OBSERVE"
	| "DATA" | "END" | "WAIT" | "REPEAT" | "RETIRED" | "TAKE" | "TURN";

export type Frame = {
	at: number;
	kind: Kind;
	/** File-order index of the block the frame was decoded with. */
	block: number | null;
	/** Set when the frame's head sits in an earlier block than the one that completed it. */
	startBlock?: number | null;
	head?: number;
	/** Byte range in the payload of the block that holds the head. */
	range?: [number, number];
	bytes?: string;
	bytesCut?: boolean;
	dataBefore?: number;
	debug: string;
	task?: number;
	gap?: number;
	op?: number;
	opName?: string;
	object?: number;
	args?: Args;
	out?: Out;
	slice?: boolean;
	reason?: string;
	index?: number;
	count?: number;
	grant?: string;
	point?: string;
	phase?: string;
	observation?: string;
	arrival?: string;
	end?: string;
	outcome?: Args | string;
	charge?: number;
	residual?: number;
	pool?: number;
	/** Source position of the provider call that made the frame (ISSUE, OP; DONE from its ISSUE). */
	site?: Site;
	siteFromIssue?: boolean;
	homeStream?: number;
	intake?: boolean;
};

export type Stream = {
	id: number;
	name: string;
	entry: null | { parent: number; spawn: number; descriptor: string; n: number; bound: number | null; value: string };
	end: string | null;
	error: string | null;
	frames: Frame[];
};

export type Block = {
	index: number;
	offset: number;
	flags: number;
	magicOk: boolean;
	stream: number;
	seq: number;
	len: number;
	check: string;
	checkOk: boolean;
	complete: boolean;
	/** [first, end) indices into the stream's frames decoded with this block. */
	frames: [number, number] | null;
	head: string;
};

export type Header = {
	format: number;
	kind: "Run" | "Call";
	tapeId: string;
	identity: string;
	identityHex: string;
	revision: string;
	chargePolicy: number;
	limit: number;
	bound: number;
	chooser: string;
	arg: Shown;
	grants: string | null;
};

export type Site = { path: string; line: number | null; col: number | null };

export type Tape = {
	file: { name: string | null; size: number };
	/** Source files the frames' sites name, by site path; null when the file was not found. */
	sources?: Record<string, string | null>;
	header: Header | null;
	blocks: Block[];
	streams: Stream[];
	error: string | null;
};

export const BLOCK_HEAD = 20;
export const BLOCK_CHECK = 8;

export const KINDS: Kind[] = [
	"TURN", "ISSUE", "DONE", "OP", "WAKE", "WAIT", "GRANT", "TAKE", "OBSERVE", "CHOOSE", "REPEAT", "CANCEL", "RETIRED", "END",
];

/** What each kind is, for tooltips. From docs/recording.md#unit-stream-format. */
export const KIND_HELP: Record<Kind, string> = {
	ISSUE: "1 · a provider operation issued by a task; checked on replay before any effect",
	DONE: "2 · the delivery for the task's outstanding ISSUE; supplied on replay",
	OP: "3 · an operation that completes at once: issue and outcome together",
	WAKE: "4 · a readiness or deadline admission of a waiting task",
	CANCEL: "5 · an outside cancellation admitted by the scheduler",
	CHOOSE: "6 · a scheduler choice under the commit chooser",
	GRANT: "7 · one of the run's grants, in grant order",
	OBSERVE: "8 · a query answered inside an operation (deadline, reservation, alignment…)",
	DATA: "9 · the next chunk of a carrier",
	END: "10 · how the unit ended: outcome and charge",
	WAIT: "11 · a task parks waiting",
	REPEAT: "12 · a run of periodic CHOOSE frames, expanded on replay",
	RETIRED: "13 · a UDP pool's retirement folded here",
	TAKE: "14 · something arriving from another unit",
	TURN: "15 · the scheduler dispatches a task; the slice bit marks a slice end before it",
};

export function kindTone(kind: Kind): SequenceTone {
	switch (kind) {
		case "ISSUE":
		case "DONE":
		case "OP":
			return "neutral";
		case "TURN":
		case "WAIT":
		case "WAKE":
		case "CHOOSE":
		case "REPEAT":
			return "muted";
		case "GRANT":
		case "TAKE":
		case "OBSERVE":
			return "info";
		case "CANCEL":
		case "RETIRED":
			return "warn";
		case "END":
			return "ok";
		default:
			return "neutral";
	}
}

export function frameTone(f: Frame): SequenceTone {
	if (f.out && f.out.status !== "Ok") return "fail";
	if (f.kind === "END" && f.end && f.end !== "Returned") return "fail";
	return kindTone(f.kind);
}

export function argsText(a: Args | undefined): string {
	if (!a) return "";
	switch (a.form) {
		case "literal":
			return a.bytes.len === 0 ? "∅" : a.bytes.text !== null ? JSON.stringify(a.bytes.text) : `0x${a.bytes.hex}`;
		case "digest":
			return `xxh3 ${a.xxh3}`;
		case "buffered":
			return `spare ${a.spare.join("/")} · ${argsText(a.arguments)}`;
	}
}

function payloadText(p: Shown): string {
	if (p.len === 0) return "";
	if (p.text !== null) return JSON.stringify(p.text.length > 40 ? p.text.slice(0, 40) + "…" : p.text);
	return `${p.len} B`;
}

/** The first word of a Rust Debug value: `Bare(Stdout)` from `Bare(\n  Stdout,\n)`. */
function debugHead(s: string | undefined): string {
	if (!s) return "";
	return s.replace(/\s+/g, " ").replace(/, \)/g, ")").slice(0, 60);
}

export function summary(f: Frame): string {
	switch (f.kind) {
		case "ISSUE":
			return `${f.opName} #${f.object} ${argsText(f.args)}`;
		case "DONE":
			return `${f.out?.status} = ${f.out?.value}${f.out?.payload.len ? " · " + payloadText(f.out.payload) : ""}`;
		case "OP": {
			const out = f.out ? `→ ${f.out.status === "Ok" ? f.out.value : f.out.status}` : "";
			const pay = f.out?.payload.len ? ` · ${payloadText(f.out.payload)}` : "";
			return `${f.opName} #${f.object} ${argsText(f.args)} ${out}${pay}`;
		}
		case "TURN":
			return `task ${f.task}${f.slice ? " · after slice end" : ""}`;
		case "WAKE":
			return `task ${f.task} · ${f.reason}`;
		case "WAIT":
			return `task ${f.task}`;
		case "CANCEL":
			return `task ${f.task}`;
		case "GRANT":
			return debugHead(f.grant);
		case "TAKE":
			return debugHead(f.arrival);
		case "OBSERVE":
			return `${f.phase} · ${debugHead(f.observation)}`;
		case "CHOOSE":
			return `index ${f.index}`;
		case "REPEAT":
			return `× ${f.count}`;
		case "RETIRED":
			return `pool ${f.pool ?? ""}`;
		case "END":
			return `${f.end} · ${typeof f.outcome === "string" ? debugHead(f.outcome) : argsText(f.outcome)}${f.charge !== undefined ? ` · charge ${f.charge}` : ""}`;
		default:
			return "";
	}
}

/** The frame head's fields (docs/recording.md: low nibble kind, 0x10 task, 0x20 slice, 0x40 pump). */
export function headBits(head: number) {
	return {
		kind: head & 0x0f,
		task: (head & 0x10) !== 0,
		slice: (head & 0x20) !== 0,
		pump: (head & 0x40) !== 0,
	};
}

export function blockFlags(flags: number): string {
	if (flags === 0) return "—";
	const out = [];
	if (flags & 2) out.push("END");
	if (flags & 4) out.push("TRUNCATED");
	if (flags & ~6) out.push(`0x${flags.toString(16)}`);
	return out.join(" ");
}

/** The tape's overall state, as replay would first report it. */
export function tapeState(t: Tape): { label: string; tone: "ok" | "warn" | "fail" } {
	if (t.error) return { label: t.error, tone: "fail" };
	const bad = t.streams.find((s) => s.error);
	if (bad) return { label: `${bad.error} in ${bad.name}`, tone: bad.error === "Truncated" ? "warn" : "fail" };
	// Only a live tape has streams with neither an end nor an error: they are still being written.
	const open = t.streams.filter((s) => !s.end).length;
	if (open || !t.streams.length) return { label: `recording · ${open} open stream${open === 1 ? "" : "s"}`, tone: "warn" };
	const ending = t.streams[0]?.end;
	return { label: ending ? `complete · ${ending}` : "complete", tone: ending && ending !== "Returned" ? "warn" : "ok" };
}

export const frameKey = (stream: number, f: Frame) => `${stream}:${f.at}`;

const SCHED = "sched";
const HOST = "host";

export function tasksOf(frames: Frame[]): number[] {
	const set = new Set<number>();
	for (const f of frames) if (f.task !== undefined) set.add(f.task);
	return [...set].sort((a, b) => a - b);
}

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
export const streamColor = (i: number) => COLORS[i % COLORS.length];

export function sequenceLanes(frames: Frame[]): SequenceLane[] {
	return [
		{ id: SCHED, label: "scheduler", title: "the unit's scheduler, grants, takes and the end" },
		...tasksOf(frames).map((t, i) => ({ id: `t${t}`, label: `task ${t}`, color: streamColor(i) })),
		{ id: HOST, label: "host", title: "provider operations: what replay checks and supplies" },
	];
}

export function sequenceRow(f: Frame, match: boolean): SequenceRow {
	const t = f.task !== undefined ? `t${f.task}` : SCHED;
	const base = { id: f.at, gutter: String(f.at), tone: frameTone(f), match };
	switch (f.kind) {
		case "TURN":
			return { ...base, from: SCHED, to: t, label: "TURN", note: f.slice ? "slice end" : undefined };
		case "WAKE":
			return { ...base, from: SCHED, to: t, label: "WAKE", note: f.reason };
		case "CANCEL":
			return { ...base, from: SCHED, to: t, label: "CANCEL" };
		case "WAIT":
			return { ...base, from: t, to: SCHED, label: "WAIT" };
		case "ISSUE":
			return { ...base, from: t, to: HOST, label: f.opName ?? "ISSUE", note: argsText(f.args) };
		case "DONE":
			return { ...base, from: HOST, to: t, label: `DONE ${f.out?.status ?? ""}`, note: f.out?.payload.len ? payloadText(f.out.payload) : String(f.out?.value ?? "") };
		case "OP":
			return {
				...base,
				from: t,
				to: HOST,
				label: f.opName ?? "OP",
				note: f.out ? (f.out.status === "Ok" ? `→ ${f.out.value}` : f.out.status) : undefined,
			};
		case "OBSERVE":
			return { ...base, from: t, label: `OBSERVE ${f.phase ?? ""}` };
		default:
			return { ...base, from: SCHED, label: f.kind, note: summary(f) };
	}
}

/** Each task's turns as spans over frame positions, with operations as points. */
export function schedule(frames: Frame[]): { lanes: TimelineLane[]; items: TimelineItem[] } {
	const tasks = tasksOf(frames);
	const lanes = tasks.map((t) => ({ id: `t${t}`, label: `task ${t}` }));
	const items: TimelineItem[] = [];
	const last = frames.length ? frames[frames.length - 1].at : 0;
	const turns = frames.filter((f) => f.kind === "TURN");
	turns.forEach((f, i) => {
		const end = i + 1 < turns.length ? turns[i + 1].at : last + 1;
		items.push({ id: `turn-${f.at}`, lane: `t${f.task}`, start: f.at, end, label: `turn @${f.at}`, tone: f.slice ? "warn" : "muted" });
	});
	for (const f of frames) {
		if (f.task === undefined || f.kind === "TURN") continue;
		items.push({ id: f.at, lane: `t${f.task}`, start: f.at, label: `${f.kind} ${f.opName ?? ""} @${f.at}`, tone: frameTone(f) === "neutral" ? "info" : frameTone(f) });
	}
	return { lanes, items };
}

export function matches(f: Frame, q: string): boolean {
	if (!q) return false;
	const s = q.toLowerCase();
	return (
		f.kind.toLowerCase().includes(s) ||
		(f.opName ?? "").toLowerCase().includes(s) ||
		summary(f).toLowerCase().includes(s) ||
		String(f.at) === s
	);
}

export async function loadFixture(name: string): Promise<Tape> {
	const r = await fetch(`/fixtures/${name}.json`);
	if (!r.ok) throw new Error(`fixture ${name}: ${r.status}`);
	return r.json();
}

export async function decodeFile(file: File): Promise<Tape> {
	const r = await fetch(`/api/decode?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file, headers: { "content-type": "application/octet-stream" } });
	if (!r.ok) throw new Error(await r.text());
	return r.json();
}

/** A short name for a site path: `main.hirsel` from `local/app@1/main.hirsel`. */
export const fileName = (path: string) => path.split("/").pop() ?? path;
export const pkgName = (path: string) => path.split("/").slice(0, -1).join("/");

/**
 * Each frame's source position. A frame without a site of its own (TURN, WAIT, WAKE…) gets
 * its task's last known position, marked inferred: the task was last seen on that line.
 */
export function sitesOf(frames: Frame[]): Map<number, { site: Site; inferred: boolean }> {
	const out = new Map<number, { site: Site; inferred: boolean }>();
	const last = new Map<number, Site>();
	for (const f of frames) {
		if (f.site) {
			out.set(f.at, { site: f.site, inferred: false });
			if (f.task !== undefined) last.set(f.task, f.site);
		} else if (f.task !== undefined && last.has(f.task)) {
			out.set(f.at, { site: last.get(f.task)!, inferred: true });
		}
	}
	return out;
}

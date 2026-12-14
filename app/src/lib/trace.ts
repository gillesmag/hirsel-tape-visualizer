// A trace read off a tape: spans for units, tasks, library calls, host operations and
// waits, in the shape OpenTelemetry uses. Everything is derived from the frames, their
// sites and the clock readings the tape already holds; nothing here is recorded.
import { argsText, fileName, type Frame, type Site, type Stream, type Tape } from "#lib/tape.js";
import type { TraceGroup, TraceSlice } from "#lib/components/ui/trace-tracks/index.js";
import type { WaterfallSpan } from "#lib/components/ui/waterfall/index.js";
import { formatDuration as formatTime } from "#lib/components/ui/time-window/index.js";

export type SpanKind = "unit" | "task" | "call" | "host" | "wait";
export type Tone = "neutral" | "muted" | "info" | "ok" | "warn" | "fail";

export type Span = {
	/** Stable across loads: stream, kind and the first frame's position. */
	id: string;
	parent: string | null;
	kind: SpanKind;
	name: string;
	stream: number;
	task?: number;
	/** Frame positions: the frame that opens the span and the one that closes it. */
	first: number;
	last: number;
	/** Nanoseconds on the run's monotonic clock (estimated between readings), or positions. */
	t0: number;
	t1: number;
	site?: Site;
	tone: Tone;
	attrs: [string, string][];
	/** Frames this span covers, for the selection highlight. */
	frames: number[];
	children: Span[];
};

export type Trace = {
	roots: Span[];
	/** True when the time axis is the clock; false when it falls back to frame positions. */
	clocked: boolean;
	start: number;
	end: number;
	/** Unix nanoseconds at monotonic zero, from the first wall reading, when there is one. */
	epochNs: number | null;
	spans: number;
	/** Each frame's time, by stream then position. */
	times: Map<number, Map<number, number>>;
};

const zigzag = (v: number) => (v % 2 === 0 ? v / 2 : -(v + 1) / 2);

function u64le(hex: string): number | null {
	if (hex.length !== 16) return null;
	let v = 0;
	for (let i = 7; i >= 0; i--) v = v * 256 + parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	return v;
}

/**
 * Each frame's time on the monotonic clock. MONO_NS outcomes are stored as zig-zag deltas
 * from the previous reading of the same clock; a SLEEP_UNTIL carries its absolute deadline,
 * which also dates the WAKE that admitted it. A frame between known points takes the
 * last one: it happened no earlier.
 */
function clockOf(frames: Frame[]): { at: Map<number, number>; clocked: boolean; wall: { mono: number; ms: number } | null } {
	const known = new Map<number, number>();
	const last = new Map<string, number>();
	const wallLast = new Map<string, number>();
	let wall: { mono: number; ms: number } | null = null;
	let mono = 0;
	const pendingWake = new Map<number, number>();
	for (const f of frames) {
		if (f.kind === "WAKE" && f.reason === "Deadline" && f.task !== undefined) pendingWake.set(f.task, f.at);
		if (f.kind !== "OP" || !f.out || f.out.status !== "Ok") continue;
		const key = `${f.object}`;
		if (f.opName === "MONO_NS") {
			mono = (last.get(key) ?? 0) + zigzag(f.out.value);
			last.set(key, mono);
			known.set(f.at, mono);
		} else if (f.opName === "WALL_MS") {
			const ms = (wallLast.get(key) ?? 0) + zigzag(f.out.value);
			wallLast.set(key, ms);
			if (!wall && known.size) wall = { mono, ms };
		} else if (f.opName === "SLEEP_UNTIL" && f.args?.form === "literal") {
			const deadline = u64le(f.args.bytes.hex);
			if (deadline === null) continue;
			known.set(f.at, Math.max(mono, deadline));
			const w = f.task !== undefined ? pendingWake.get(f.task) : undefined;
			if (w !== undefined) {
				known.set(w, Math.max(known.get(w) ?? 0, deadline));
				pendingWake.delete(f.task!);
			}
		}
	}
	const at = new Map<number, number>();
	if (known.size < 2) {
		for (const f of frames) at.set(f.at, f.at);
		return { at, clocked: false, wall: null };
	}
	const points = [...known.entries()].sort((a, b) => a[0] - b[0]);
	// Keep the axis monotonic: a reading never moves an earlier frame later.
	for (let i = 1; i < points.length; i++) if (points[i][1] < points[i - 1][1]) points[i][1] = points[i - 1][1];
	// A frame between readings happened no earlier than the last one: hold it.
	let j = 0;
	for (const f of frames) {
		while (j + 1 < points.length && points[j + 1][0] <= f.at) j++;
		at.set(f.at, f.at < points[0][0] ? points[0][1] : points[j][1]);
	}
	return { at, clocked: true, wall };
}

const fnCache = new Map<string, Map<number, { name: string; line: number } | null>>();

/** The function enclosing a line, by scanning up for `fn name(`. Cached per text and line. */
function enclosing(text: string | null | undefined, line: number | null): { name: string; line: number } | null {
	if (!text || line === null) return null;
	let byLine = fnCache.get(text);
	if (!byLine) fnCache.set(text, (byLine = new Map()));
	if (byLine.has(line)) return byLine.get(line)!;
	const found = scan(text, line);
	byLine.set(line, found);
	return found;
}

const linesOf = new Map<string, string[]>();
function scan(text: string, line: number): { name: string; line: number } | null {
	let lines = linesOf.get(text);
	if (!lines) {
		lines = text.split("\n");
		linesOf.set(text, lines);
	}
	for (let i = Math.min(line, lines.length) - 1; i >= 0; i--) {
		const m = /^\s*(?:pub\s+)?fn\s+([A-Za-z_]\w*)/.exec(lines[i]);
		if (m) return { name: m[1], line: i + 1 };
	}
	return null;
}

/** `std.clock.sleep_ns` for a toolchain package, `nap` for the program's own main file. */
function qualified(path: string, fn: string): string {
	const stem = fileName(path).replace(/\.hirsel$/, "");
	const tool = /^@toolchain\/([^@/]+)@/.exec(path);
	if (tool) return `${tool[1]}.${stem}.${fn}`;
	return stem === "main" ? fn : `${stem}.${fn}`;
}

const KIND_CODE: Record<SpanKind, number> = { unit: 1, task: 2, call: 3, host: 4, wait: 5 };

/** 16 hex digits: the stream in the top 16 bits, kind and index in the next 8, the position in the low 40. */
function spanId(stream: number, kind: SpanKind, at: number, n = 0): string {
	const hex = (v: number, digits: number) => v.toString(16).padStart(digits, "0");
	return hex(stream, 4) + hex(KIND_CODE[kind] * 16 + n, 2) + hex(at, 10);
}

function make(p: Omit<Span, "id" | "children" | "frames"> & { frames?: number[]; n?: number }): Span {
	const { n, ...rest } = p;
	return { ...rest, id: spanId(p.stream, p.kind, p.first, n), frames: p.frames ?? [p.first], children: [] };
}

function hostSpan(f: Frame, stream: number, time: (at: number) => number, done?: Frame): Span {
	const out = (done ?? f).out;
	const attrs: [string, string][] = [
		["hirsel.op", f.opName ?? String(f.op)],
		["hirsel.object", String(f.object ?? "")],
		["hirsel.args", argsText(f.args)],
	];
	if (out) {
		attrs.push(["hirsel.status", out.status]);
		attrs.push(["hirsel.value", String(out.value)]);
		if (out.payload.len) attrs.push(["hirsel.payload_bytes", String(out.payload.len)]);
	}
	if (done) attrs.push(["hirsel.done_at", String(done.at)]);
	return make({
		parent: null,
		kind: "host",
		name: f.opName ?? `op ${f.op}`,
		stream,
		task: f.task,
		first: f.at,
		last: done?.at ?? f.at,
		t0: time(f.at),
		t1: time(done?.at ?? f.at),
		site: f.site,
		tone: out && out.status !== "Ok" ? "fail" : "info",
		attrs,
		frames: done ? [f.at, done.at] : [f.at],
	});
}

function streamTrace(s: Stream, tape: Tape, time: (at: number) => number, parentUnit: string | null): Span {
	const frames = s.frames;
	const sources = tape.sources ?? {};
	const end = frames.find((f) => f.kind === "END");
	const grants = frames.filter((f) => f.kind === "GRANT").map((f) => (f.grant ?? "").replace(/\s+/g, " "));
	const firstAt = frames[0]?.at ?? 0;
	const lastAt = frames[frames.length - 1]?.at ?? 0;
	const unit = make({
		parent: parentUnit,
		kind: "unit",
		name: tape.header?.identity ? `${s.name} · ${tape.header.identity}` : s.name,
		stream: s.id,
		first: firstAt,
		last: lastAt,
		t0: time(firstAt),
		t1: time(lastAt),
		tone: s.error ? "fail" : s.end && s.end !== "Returned" ? "warn" : "ok",
		attrs: [
			["hirsel.stream", String(s.id)],
			["hirsel.end", s.end ?? s.error ?? "open"],
			...(end?.charge !== undefined ? ([["hirsel.charge", String(end.charge)]] as [string, string][]) : []),
			...grants.map((g, i) => [`hirsel.grant.${i}`, g] as [string, string]),
			...(s.entry ? ([["hirsel.spawned_by", `stream ${s.entry.parent} @${s.entry.spawn}`]] as [string, string][]) : []),
		],
		frames: frames.map((f) => f.at),
	});

	// One span per task; the root task is the unit's entry function.
	const tasks = new Map<number, Frame[]>();
	for (const f of frames) if (f.task !== undefined) (tasks.get(f.task) ?? tasks.set(f.task, []).get(f.task)!).push(f);
	for (const [task, own] of [...tasks.entries()].sort((a, b) => a[0] - b[0])) {
		// The task's function: where its first call in the program's own code sits.
		const home = own.find((f) => f.site && !f.site.path.startsWith("@toolchain/"))?.site;
		const fn = home ? enclosing(sources[home.path], home.line) : null;
		const name = fn && home ? qualified(home.path, fn.name) : task === 0 ? "entry" : `task ${task}`;
		const first = own[0].at;
		const lastOwn = task === 0 && end ? end.at : own[own.length - 1].at;
		const span = make({
			parent: unit.id,
			kind: "task",
			name,
			stream: s.id,
			task,
			first,
			last: lastOwn,
			t0: time(first),
			t1: time(lastOwn),
			site: home && fn ? { path: home.path, line: fn.line, col: 1 } : undefined,
			tone: "neutral",
			attrs: [
				["hirsel.task", String(task)],
				...(task === 0 ? [] : ([["hirsel.parent", "task 0 (inferred: a local spawn is not on the tape)"]] as [string, string][])),
				["hirsel.turns", String(own.filter((f) => f.kind === "TURN").length)],
			],
			frames: own.map((f) => f.at),
		});
		span.children = taskChildren(own, span, s.id, time, sources, fn ? `${home!.path}:${fn.line}` : null);
		unit.children.push(span);
	}
	// Task 0 holds the others: they run inside the entry function's lifetime.
	const root = unit.children.find((c) => c.task === 0);
	if (root) {
		for (const c of unit.children.filter((c) => c !== root)) {
			c.parent = root.id;
			root.children.push(c);
		}
		root.children.sort((a, b) => a.first - b.first);
		unit.children = [root];
	}
	// Frames outside any task (grants, the end) are events on the unit.
	return unit;
}

/**
 * A task's children: library calls (consecutive frames whose innermost site is in another
 * function than the task's own), host operations and waits. A call ends when its function
 * changes or a site it already passed comes round again: the next call of the same function.
 */
function taskChildren(own: Frame[], task: Span, stream: number, time: (at: number) => number, sources: Record<string, string | null>, home: string | null): Span[] {
	const out: Span[] = [];
	let call: Span | null = null;
	let callKey: string | null = null;
	let seen = new Set<string>();
	let lastSite: Site | undefined;
	let issue: Frame | null = null;
	let wait: Frame | null = null;
	/** The wait that ended at the task's previous frame: an OP right after it is what blocked. */
	let justWaited: { span: Span; in: Span[] } | null = null;

	const close = () => {
		const c: Span | null = call;
		if (c) {
			// A wait after the call's last own frame did not happen inside it: hand it to the task.
			const after: Span[] = [];
			while (c.children.length && c.children[c.children.length - 1].kind === "wait" && c.children[c.children.length - 1].first > c.last) after.unshift(c.children.pop()!);
			out.push(c);
			for (const w of after) {
				w.parent = task.id;
				out.push(w);
				if (justWaited?.span === w) justWaited = { span: w, in: out };
			}
		}
		call = null;
		callKey = null;
		seen = new Set();
	};
	const push = (sp: Span) => {
		const into: Span | null = call;
		if (into) {
			sp.parent = into.id;
			into.children.push(sp);
		} else {
			sp.parent = task.id;
			out.push(sp);
		}
	};
	const extend = (at: number) => {
		const c: Span | null = call;
		if (!c) return;
		c.last = at;
		c.t1 = time(at);
		c.frames.push(at);
	};

	for (const f of own) {
		const blocked = justWaited;
		if (f.kind !== "TURN") justWaited = null;
		const site = f.site ?? lastSite;
		if (f.site) lastSite = f.site;
		const fn = site ? enclosing(sources[site.path], site.line) : null;
		const key = fn && site ? `${site.path}:${fn.line}` : null;
		const pos = f.site ? `${f.site.line}:${f.site.col}` : null;
		// Open, continue or end a library call around this frame.
		if (f.site && key && key !== home) {
			if (key !== callKey || (pos && seen.has(pos))) {
				close();
				call = make({
					parent: task.id,
					kind: "call",
					name: qualified(site!.path, fn!.name),
					stream,
					task: f.task,
					first: f.at,
					last: f.at,
					t0: time(f.at),
					t1: time(f.at),
					site: { path: site!.path, line: fn!.line, col: 1 },
					tone: "neutral",
					attrs: [["code.function", fn!.name], ["code.filepath", site!.path], ["code.lineno", String(fn!.line)]],
					frames: [],
				});
				callKey = key;
			}
			if (pos) seen.add(pos);
		} else if (f.site && call) close();
		// Only frames with a site of their own extend a call: a task resumed by a TURN may have
		// been blocked anywhere, and channel operations are not on the tape.
		if (call && f.site) extend(f.at);

		switch (f.kind) {
			case "OP": {
				const op = hostSpan(f, stream, time);
				if (blocked) {
					// The operation parked the task and is recorded when it completes: it spans the wait.
					const w = blocked.span;
					// The wait is (nearly always) the last span there: search from the end.
					const i = blocked.in.lastIndexOf(w);
					if (i >= 0) blocked.in.splice(i, 1);
					op.first = w.first;
					op.t0 = w.t0;
					op.frames = [...w.frames, f.at];
					op.attrs.push(["hirsel.blocked", formatDuration(w.t1 - w.t0, true)]);
					w.parent = op.id;
					op.children.push(w);
				}
				push(op);
				break;
			}
			case "ISSUE":
				issue = f;
				break;
			case "DONE":
				if (issue) push(hostSpan(issue, stream, time, f));
				issue = null;
				break;
			case "WAIT":
				wait = f;
				break;
			case "WAKE":
			case "TURN":
				if (wait) {
					const woke = f.kind === "WAKE" ? f : null;
					push(
						make({
							parent: null,
							kind: "wait",
							name: woke ? `wait · ${woke.reason}` : "wait",
							stream,
							task: f.task,
							first: wait.at,
							last: f.at,
							t0: time(wait.at),
							t1: time(f.at),
							tone: "muted",
							attrs: [["hirsel.woken_by", woke ? `WAKE ${woke.reason} @${woke.at}` : `TURN @${f.at}`]],
							frames: [wait.at, f.at],
						}),
					);
					wait = null;
					const holder: Span[] = call ? (call as Span).children : out;
					justWaited = { span: holder[holder.length - 1], in: holder };
				}
				break;
			case "CANCEL":
				push(make({ parent: null, kind: "wait", name: "cancelled", stream, task: f.task, first: f.at, last: f.at, t0: time(f.at), t1: time(f.at), tone: "warn", attrs: [] }));
				break;
		}
	}
	close();
	// Pending work at the end of the tape: an ISSUE never delivered, a WAIT never woken.
	if (issue) push(hostSpan(issue, stream, time));
	return out;
}

export function buildTrace(tape: Tape): Trace {
	// Streams interleave in no order the tape records, so each one gets its own clock.
	const roots: Span[] = [];
	let clocked = true;
	let epochNs: number | null = null;
	const ids = new Map<number, string>();
	const times = new Map<number, Map<number, number>>();
	for (const s of tape.streams) {
		const clock = clockOf(s.frames);
		clocked &&= clock.clocked;
		if (clock.wall && epochNs === null) epochNs = clock.wall.ms * 1e6 - clock.wall.mono;
		const time = (at: number) => clock.at.get(at) ?? at;
		times.set(s.id, clock.at);
		const parent = s.entry ? (ids.get(s.entry.parent) ?? null) : null;
		const span = streamTrace(s, tape, time, parent);
		ids.set(s.id, span.id);
		roots.push(span);
	}
	if (!clocked) {
		// Mixed axes would mislead: fall back to positions everywhere.
		return buildPositional(tape);
	}
	let count = 0;
	const walk = (s: Span) => {
		count++;
		s.children.forEach(walk);
	};
	roots.forEach(walk);
	const start = Math.min(...roots.map((r) => r.t0));
	const end = Math.max(...roots.map((r) => r.t1));
	return { roots, clocked, start, end, epochNs, spans: count, times };
}

function buildPositional(tape: Tape): Trace {
	const roots = tape.streams.map((s) => streamTrace(s, tape, (at) => at, null));
	let count = 0;
	const walk = (s: Span) => {
		count++;
		s.children.forEach(walk);
	};
	roots.forEach(walk);
	return {
		roots,
		clocked: false,
		start: Math.min(...roots.map((r) => r.t0), 0),
		end: Math.max(...roots.map((r) => r.t1), 1),
		epochNs: null,
		spans: count,
		times: new Map(tape.streams.map((s) => [s.id, new Map(s.frames.map((f) => [f.at, f.at]))])),
	};
}

export function formatDuration(ns: number, clocked: boolean): string {
	return clocked ? formatTime(ns, "ns") : formatTime(ns, "count", "fr");
}

/** The trace as OTLP/JSON (opentelemetry-proto ExportTraceServiceRequest). */
export function toOtlp(tape: Tape, trace: Trace): unknown {
	const traceId = (tape.header?.tapeId ?? "").padStart(32, "0").slice(-32);
	const epoch = trace.epochNs ?? 0;
	const nano = (t: number) => (trace.clocked ? BigInt(Math.round(epoch)) + BigInt(Math.round(t)) : BigInt(Math.round(t))).toString();
	const spans: unknown[] = [];
	const attr = (k: string, v: string) => ({ key: k, value: { stringValue: v } });
	const walk = (s: Span) => {
		const attrs: { key: string; value: Record<string, string> }[] = [...s.attrs.map(([k, v]) => attr(k, v)), attr("hirsel.span_kind", s.kind), attr("hirsel.frames", `${s.first}..${s.last}`)];
		if (s.site) {
			attrs.push(attr("code.filepath", s.site.path));
			if (s.site.line !== null) attrs.push({ key: "code.lineno", value: { intValue: String(s.site.line) } });
		}
		spans.push({
			traceId,
			spanId: s.id,
			...(s.parent ? { parentSpanId: s.parent } : {}),
			name: s.name,
			kind: s.kind === "host" ? 3 : 1,
			startTimeUnixNano: nano(s.t0),
			endTimeUnixNano: nano(s.t1),
			attributes: attrs,
			status: { code: s.tone === "fail" ? 2 : 0 },
		});
		s.children.forEach(walk);
	};
	trace.roots.forEach(walk);
	return {
		resourceSpans: [
			{
				resource: {
					attributes: [
						attr("service.name", tape.header?.identity || tape.file.name || "hirsel"),
						attr("hirsel.tape.id", tape.header?.tapeId ?? ""),
						attr("hirsel.revision", tape.header?.revision ?? ""),
						attr("hirsel.time_axis", trace.clocked ? "monotonic clock; frames between readings take the last one" : "frame positions"),
					],
				},
				scopeSpans: [{ scope: { name: "hirsel-tape-debugger", version: "0.1" }, spans }],
			},
		],
	};
}


/** One slice on a track: a span at its depth below the task. */
export type Slice = { span: Span; depth: number };

/** A task's track: its spans by depth (each row sorted by time) and when it was running. */
export type Track = {
	id: string;
	stream: number;
	task: number;
	name: string;
	span: Span;
	rows: Slice[][];
	/** [start, end) times of the task's turns: from its TURN to the next TURN or the end. */
	running: [number, number][];
};

/** A unit and its tasks' tracks. */
export type Group = { stream: number; name: string; span: Span; tracks: Track[] };

/** Perfetto-style tracks: a group per unit, a track per task, spans stacked by depth. */
export function tracksOf(trace: Trace, tape: Tape): Group[] {
	const groups: Group[] = [];
	for (const unit of trace.roots) {
		const s = tape.streams.find((x) => x.id === unit.stream);
		const time = trace.times.get(unit.stream) ?? new Map<number, number>();
		const tracks: Track[] = [];
		const addTask = (task: Span) => {
			const rows: Slice[][] = [];
			const walk = (sp: Span, depth: number) => {
				for (const c of sp.children) {
					if (c.kind === "task") {
						addTask(c);
						continue;
					}
					(rows[depth] ??= []).push({ span: c, depth });
					walk(c, depth + 1);
				}
			};
			const track: Track = { id: task.id, stream: unit.stream, task: task.task ?? 0, name: task.name, span: task, rows, running: [] };
			tracks.push(track);
			walk(task, 0);
			for (const r of rows) r.sort((a, b) => a.span.t0 - b.span.t0 || a.span.t1 - b.span.t1);
		};
		for (const c of unit.children) if (c.kind === "task") addTask(c);
		tracks.sort((a, b) => a.task - b.task);
		// Turns: a TURN runs its task until the next TURN (or the unit's last frame).
		if (s) {
			const byTask = new Map(tracks.map((t) => [t.task, t]));
			const frames = s.frames;
			const t = (at: number) => time.get(at) ?? at;
			let cur: { task: number; at: number } | null = null;
			for (const f of frames) {
				if (f.kind !== "TURN") continue;
				if (cur) byTask.get(cur.task)?.running.push([t(cur.at), t(f.at)]);
				cur = { task: f.task ?? 0, at: f.at };
			}
			if (cur && frames.length) byTask.get(cur.task)?.running.push([t(cur.at), t(frames[frames.length - 1].at)]);
		}
		groups.push({ stream: unit.stream, name: unit.name, span: unit, tracks });
	}
	return groups;
}

/** The time of a frame, or null when the trace does not hold it. */
export const frameTime = (trace: Trace, stream: number, at: number | null) => (at === null ? null : (trace.times.get(stream)?.get(at) ?? null));

// ---- the registry trace views ---------------------------------------------------------

const KIND_COLOR: Record<SpanKind, string> = {
	unit: "var(--chart-1)",
	task: "var(--chart-2)",
	call: "var(--chart-3)",
	host: "var(--chart-4)",
	wait: "",
};

/** Hover lines for a span: its frames, then its attributes. */
const detailOf = (s: Span) => [`frames @${s.first}${s.last !== s.first ? `..@${s.last}` : ""}`, ...s.attrs.map(([k, v]) => `${k}: ${v}`)];

function sliceOf(s: Span): TraceSlice {
	return {
		id: s.id,
		name: s.name,
		t0: s.t0,
		t1: s.t1,
		kind: s.kind,
		style: s.kind === "host" ? "strong" : s.kind === "wait" ? "wait" : "fill",
		tone: s.tone === "fail" ? "fail" : undefined,
		detail: detailOf(s),
	};
}

/** Groups for TraceTracks: a group per unit, a track per task. */
export function traceGroups(groups: Group[], clocked: boolean): TraceGroup[] {
	return groups.map((g) => ({
		id: String(g.stream),
		name: g.name,
		caption: `${g.tracks.length} tasks · ${formatDuration(g.span.t1 - g.span.t0, clocked)}`,
		tracks: g.tracks.map((t) => ({
			id: t.id,
			name: t.name,
			caption: `task ${t.task} · ${t.running.length} turns`,
			rows: t.rows.map((row) => row.map((sl) => sliceOf(sl.span))),
			running: t.running,
			slice: sliceOf(t.span),
		})),
	}));
}

/** The span tree for Waterfall. */
export function waterfallOf(roots: Span[]): WaterfallSpan[] {
	const walk = (s: Span): WaterfallSpan => ({
		id: s.id,
		name: s.name,
		t0: s.t0,
		t1: s.t1,
		kind: s.kind,
		color: KIND_COLOR[s.kind],
		style: s.kind === "wait" ? "wait" : "fill",
		tone: s.tone,
		detail: detailOf(s),
		children: s.children.map(walk),
	});
	return roots.map(walk);
}

/** Every span by id. */
export function spansById(roots: Span[]): Map<string, Span> {
	const out = new Map<string, Span>();
	const walk = (s: Span) => {
		out.set(s.id, s);
		s.children.forEach(walk);
	};
	roots.forEach(walk);
	return out;
}

/** Whether a span covers frame `at` of `stream`. Units and tasks cover every frame in their range. */
export const holdsFrame = (s: Span, stream: number, at: number | null) =>
	at !== null && s.stream === stream && (s.kind === "unit" || s.kind === "task" ? at >= s.first && at <= s.last && s.frames.includes(at) : s.frames.includes(at));

/** The time of the deepest span holding the frame: its start if the frame opens it, else its end. */
export function spanCursor(roots: Span[], stream: number, at: number | null): number | null {
	if (at === null) return null;
	let best: { span: Span; depth: number } | null = null;
	const walk = (s: Span, depth: number) => {
		if (s.stream !== stream) return;
		if (holdsFrame(s, stream, at) && (!best || depth > best.depth)) best = { span: s, depth };
		if (at < s.first || at > s.last) return;
		for (const c of s.children) walk(c, depth + 1);
	};
	roots.forEach((r) => walk(r, 0));
	const b = best as { span: Span; depth: number } | null;
	if (!b) return null;
	return b.span.first === at ? b.span.t0 : b.span.t1;
}

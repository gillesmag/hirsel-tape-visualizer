// Follows a tape while it is recorded: reads the server's stream of `tape-json --follow`
// events and builds the same `Tape` a finished decode gives, handing out a fresh copy at
// most every `every` ms (the views rebuild everything from it).
import type { Block, Header, Stream, Tape } from "./tape.js";

export type LiveTape = { name: string; size: number; modified: number };

export type LiveState = {
	/** waiting: no header yet; live: blocks arriving; ended: every stream ended; stopped: the
	 * connection closed first; failed: the tape or the connection failed. */
	status: "waiting" | "live" | "ended" | "stopped" | "failed";
	size: number;
	frames: number;
	/** When the last new bytes were seen. */
	lastGrowth: number | null;
	error: string | null;
};

type Event =
	| { type: "file"; name: string | null }
	| { type: "header"; header: Header }
	| { type: "stream"; id: number; name: string }
	| { type: "frames"; stream: number; entry: Stream["entry"]; frames: Stream["frames"] }
	| { type: "stream-end"; stream: number; end: string | null; error: string | null }
	| { type: "blocks"; blocks: Block[] }
	| { type: "source"; path: string; text: string | null }
	| { type: "tick"; size: number; complete: boolean }
	| { type: "error"; error: string };

export async function liveTapes(): Promise<LiveTape[]> {
	const r = await fetch("/api/live");
	return r.ok ? r.json() : [];
}

export async function followLive(
	name: string,
	update: (tape: Tape, state: LiveState) => void,
	signal: AbortSignal,
	every = 500,
): Promise<void> {
	const tape: Tape = { file: { name: `${name}.tape`, size: 0 }, sources: {}, header: null, blocks: [], streams: [], error: null };
	const byId = new Map<number, Stream>();
	const state: LiveState = { status: "waiting", size: 0, frames: 0, lastGrowth: null, error: null };

	// Arrays are copied so that views keyed on them see a change.
	const snapshot = (): Tape => ({
		...tape,
		file: { ...tape.file },
		sources: { ...tape.sources },
		blocks: tape.blocks.slice(),
		streams: tape.streams.map((s) => ({ ...s, frames: s.frames.slice() })),
	});
	// The views rebuild from scratch on every update, which takes longer as the tape grows:
	// updates come at most every `every` ms, and no closer than three times the last rebuild,
	// so the page keeps two thirds of its time for the reader.
	let dirty = false;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let cost = 0;
	const flush = () => {
		timer = null;
		if (!dirty) return;
		dirty = false;
		const t0 = performance.now();
		update(snapshot(), { ...state });
		requestAnimationFrame(() => (cost = performance.now() - t0));
	};
	const touch = (now = false) => {
		dirty = true;
		if (now) {
			if (timer) clearTimeout(timer);
			flush();
		} else timer ??= setTimeout(flush, Math.max(every, 3 * cost));
	};

	const apply = (e: Event) => {
		switch (e.type) {
			case "file":
				if (e.name) tape.file.name = e.name;
				break;
			case "header":
				tape.header = e.header;
				state.status = "live";
				touch(true);
				return;
			case "stream": {
				const s = byId.get(e.id);
				if (s) s.name = e.name;
				else {
					const fresh: Stream = { id: e.id, name: e.name, entry: null, end: null, error: null, frames: [] };
					byId.set(e.id, fresh);
					tape.streams.push(fresh);
				}
				break;
			}
			case "frames": {
				const s = byId.get(e.stream);
				if (!s) break;
				for (const f of e.frames) s.frames.push(f);
				s.entry = e.entry;
				state.frames += e.frames.length;
				break;
			}
			case "stream-end": {
				const s = byId.get(e.stream);
				if (s) Object.assign(s, { end: e.end, error: e.error });
				break;
			}
			case "blocks":
				for (const b of e.blocks) tape.blocks.push(b);
				break;
			case "source":
				tape.sources![e.path] = e.text;
				break;
			case "tick":
				if (e.size !== state.size) state.lastGrowth = Date.now();
				state.size = tape.file.size = e.size;
				if (e.complete) state.status = "ended";
				break;
			case "error":
				tape.error = state.error = e.error;
				state.status = "failed";
				break;
		}
		touch();
	};

	try {
		const r = await fetch(`/api/live/${encodeURIComponent(name)}`, { signal });
		if (!r.ok || !r.body) throw new Error(`live ${name}: ${r.status} ${await r.text()}`);
		const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
		// A block's frames come as one line of up to a few MB, in many chunks.
		let parts: string[] = [];
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			let from = 0;
			for (let nl = value.indexOf("\n"); nl >= 0; nl = value.indexOf("\n", from)) {
				parts.push(value.slice(from, nl));
				const line = parts.join("");
				parts = [];
				from = nl + 1;
				if (line) apply(JSON.parse(line) as Event);
			}
			if (from < value.length) parts.push(value.slice(from));
		}
		if (state.status === "live" || state.status === "waiting") state.status = "stopped";
	} catch (e) {
		if (signal.aborted) return;
		state.status = "failed";
		state.error = (e as Error).message;
	}
	touch(true);
}

// Tapes being recorded right now: `*.tape` files in LIVE_DIR (default ../live), each with
// optional sidecars written next to it while recording:
//   NAME.sites   HIRSEL_TAPE_SITES output, for source positions;
//   NAME.roots   one `PREFIX=DIR` per line, where the files those positions name are read.
import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

export const LIVE_DIR = resolve(process.env.LIVE_DIR ?? "../live");
export const TAPE_JSON = process.env.TAPE_JSON ?? resolve("../tape-json/target/release/tape-json");

export type LiveTape = { name: string; size: number; modified: number };

/** A tape name is a plain file name in LIVE_DIR, without `.tape`. */
export const validName = (name: string) => /^[\w.-]+$/.test(name) && !name.startsWith(".");

export async function liveTapes(): Promise<LiveTape[]> {
	const names = await readdir(LIVE_DIR).catch(() => [] as string[]);
	const tapes = await Promise.all(
		names
			.filter((n) => n.endsWith(".tape"))
			.map(async (n) => {
				const s = await stat(join(LIVE_DIR, n)).catch(() => null);
				return s?.isFile() ? { name: n.slice(0, -".tape".length), size: s.size, modified: s.mtimeMs } : null;
			}),
	);
	return tapes.filter((t): t is LiveTape => t !== null).sort((a, b) => b.modified - a.modified);
}

/** The arguments for `tape-json --follow` on one live tape. */
export async function followArgs(name: string): Promise<string[]> {
	const base = join(LIVE_DIR, name);
	const args = [`${base}.tape`, "--follow"];
	if (await stat(`${base}.sites`).catch(() => null)) args.push("--sites", `${base}.sites`);
	const roots = await readFile(`${base}.roots`, "utf8").catch(() => "");
	for (const line of roots.split("\n").map((l) => l.trim())) {
		if (line.includes("=") && !line.startsWith("#")) args.push("--root", line);
	}
	return args;
}

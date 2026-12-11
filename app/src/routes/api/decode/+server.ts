// Decodes an uploaded tape with tape-json, the Rust tool built on hirsel-tape-format.
import { error } from "@sveltejs/kit";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { RequestHandler } from "./$types";

const BIN = process.env.TAPE_JSON ?? resolve("../tape-json/target/release/tape-json");

export const POST: RequestHandler = async ({ request, url }) => {
	const bytes = new Uint8Array(await request.arrayBuffer());
	if (!bytes.length) error(400, "empty upload");
	const name = (url.searchParams.get("name") ?? "upload.tape").replace(/[^\w.-]/g, "_");
	const dir = await mkdtemp(join(tmpdir(), "tape-"));
	const path = join(dir, name);
	try {
		await writeFile(path, bytes, { mode: 0o600 });
		const out = await new Promise<string>((ok, fail) =>
			execFile(BIN, [path], { maxBuffer: 512 * 1024 * 1024 }, (e, stdout, stderr) =>
				e ? fail(new Error(stderr || e.message)) : ok(stdout),
			),
		);
		return new Response(out, { headers: { "content-type": "application/json" } });
	} catch (e) {
		error(500, `tape-json: ${(e as Error).message}`);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
};

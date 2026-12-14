// Streams one live tape as newline-delimited JSON: the events of `tape-json --follow`
// (see its doc comment), from the start of the tape, then as blocks reach the file. The
// stream ends when every stream of the tape has ended; closing the request stops the
// decoder.
import { error } from "@sveltejs/kit";
import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { followArgs, LIVE_DIR, TAPE_JSON, validName } from "#lib/server/live.js";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, request }) => {
	const { name } = params;
	if (!validName(name)) error(400, "bad tape name");
	if (!(await stat(join(LIVE_DIR, `${name}.tape`)).catch(() => null))) error(404, `no live tape ${name}`);
	const child = spawn(TAPE_JSON, await followArgs(name), { stdio: ["ignore", "pipe", "pipe"] });
	const stop = () => void child.kill();
	request.signal.addEventListener("abort", stop);
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			child.stdout.on("data", (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
			child.stderr.on("data", (chunk: Buffer) => console.error(`tape-json ${name}: ${chunk}`));
			child.on("close", (code) => {
				request.signal.removeEventListener("abort", stop);
				if (code && code !== 0 && !request.signal.aborted) {
					controller.enqueue(new TextEncoder().encode(JSON.stringify({ type: "error", error: `tape-json exited with ${code}` }) + "\n"));
				}
				try {
					controller.close();
				} catch {
					// The reader went away first.
				}
			});
		},
		cancel: stop,
	});
	return new Response(body, {
		headers: { "content-type": "application/x-ndjson", "cache-control": "no-store", "x-accel-buffering": "no" },
	});
};

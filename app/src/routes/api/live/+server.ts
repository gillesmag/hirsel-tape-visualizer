// Lists the tapes in LIVE_DIR, most recently written first.
import { json } from "@sveltejs/kit";
import { liveTapes } from "#lib/server/live.js";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async () => json(await liveTapes());

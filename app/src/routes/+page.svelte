<script lang="ts">
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { TapeDebugger } from "#lib/tape-debugger/index.js";
	import * as Select from "#lib/components/ui/select/index.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import { Empty } from "#lib/components/ui/empty/index.js";
	import { decodeFile, loadFixture, type Tape } from "#lib/tape.js";
	import { followLive, liveTapes, type LiveState, type LiveTape } from "#lib/live.js";
	import { cn } from "#lib/utils.js";

	let fixtures = $state<string[]>([]);
	let lives = $state<LiveTape[]>([]);
	/** What is open: a fixture's name, `live:NAME` for a live tape, or "" for an upload. */
	let name = $state("");
	// The views rebuild from the whole tape; nothing mutates it, so it is not made deep state.
	let tape = $state.raw<Tape | null>(null);
	let live = $state<LiveState | null>(null);
	let following: AbortController | null = null;
	let problem = $state<string | null>(null);
	let dragging = $state(false);
	let input = $state<HTMLInputElement | null>(null);
	let initial = $state<{ at?: number; view?: string; block?: number; stream?: number }>({});

	function close() {
		following?.abort();
		following = null;
		live = null;
	}

	/** Puts what is open in the address; opening something else drops the old position. */
	function address(key: "f" | "live", value: string) {
		const q = new URLSearchParams(location.search);
		if (q.get(key) !== value || q.has(key === "f" ? "live" : "f")) {
			initial = {};
			goto(`?${key}=${encodeURIComponent(value)}`, { shallow: true, replace: true });
		}
	}

	async function open(f: string) {
		if (f.startsWith("live:")) return openLive(f.slice("live:".length));
		problem = null;
		try {
			const t = await loadFixture(f);
			close();
			tape = t;
			name = f;
			address("f", f);
		} catch (e) {
			problem = (e as Error).message;
		}
	}

	function openLive(n: string) {
		close();
		problem = null;
		name = `live:${n}`;
		address("live", n);
		const ctl = (following = new AbortController());
		tape = null;
		live = { status: "waiting", size: 0, frames: 0, lastGrowth: null, error: null };
		followLive(
			n,
			(t, s) => {
				if (ctl.signal.aborted) return;
				tape = t;
				live = s;
				if (s.status === "failed") problem = s.error;
			},
			ctl.signal,
		);
	}

	async function upload(file: File) {
		problem = null;
		try {
			initial = {};
			const t = await decodeFile(file);
			close();
			tape = t;
			name = "";
			goto(location.pathname, { shallow: true, replace: true });
		} catch (e) {
			problem = (e as Error).message;
		}
	}

	async function refreshLives() {
		lives = await liveTapes().catch(() => []);
	}

	onMount(() => {
		(async () => {
			[fixtures] = await Promise.all([fetch("/fixtures/index.json").then((r) => r.json()), refreshLives()]);
			const q = new URLSearchParams(location.search);
			const num = (k: string) => (q.has(k) ? Number(q.get(k)) : undefined);
			initial = { at: num("at"), view: q.get("view") ?? undefined, block: num("block"), stream: num("stream") };
			const wantLive = q.get("live");
			if (wantLive) return openLive(wantLive);
			const want = q.get("f");
			await open(want && fixtures.includes(want) ? want : (fixtures.find((f) => f === "tasks-demo") ?? fixtures[0]));
		})();
		return close;
	});

	const kb = (n: number) => (n < 1 << 20 ? `${(n / 1024).toFixed(0)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`);
	const LIVE_TEXT: Record<LiveState["status"], string> = {
		waiting: "waiting for the header",
		live: "live",
		ended: "ended",
		stopped: "disconnected",
		failed: "failed",
	};
</script>

<svelte:head><title>{tape?.file.name ?? "tape"} · tape debugger</title></svelte:head>

<div
	class="relative h-dvh"
	role="region"
	aria-label="Tape debugger; drop a .tape file to open it"
	ondragover={(e) => {
		e.preventDefault();
		dragging = true;
	}}
	ondragleave={() => (dragging = false)}
	ondrop={(e) => {
		e.preventDefault();
		dragging = false;
		const file = e.dataTransfer?.files[0];
		if (file) upload(file);
	}}
>
	{#snippet picker()}
		<span class="caption">tape</span>
		<Select.Root type="single" value={name} onValueChange={(v) => v && open(v)} onOpenChange={(o) => o && refreshLives()}>
			<Select.Trigger size="sm" class="min-w-36 font-mono">{name || "uploaded"}</Select.Trigger>
			<Select.Content>
				{#if lives.length}
					<Select.Group>
						<Select.GroupHeading>live (being recorded)</Select.GroupHeading>
						{#each lives as l (l.name)}
							<Select.Item value={`live:${l.name}`} label={`live:${l.name}`} class="font-mono" />
						{/each}
					</Select.Group>
					<Select.Separator />
				{/if}
				<Select.Group>
					<Select.GroupHeading>fixtures</Select.GroupHeading>
					{#each fixtures as f (f)}
						<Select.Item value={f} label={f} class="font-mono" />
					{/each}
				</Select.Group>
			</Select.Content>
		</Select.Root>
		<Button size="sm" variant="outline" onclick={() => input?.click()}>open .tape</Button>
		{#if live}
			<span
				class="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground"
				title="Frames appear when the recorder seals a block: every 64 KiB or 21,845 frames per stream, and at the stream's end."
			>
				<span
					class={cn(
						"size-2 rounded-full",
						live.status === "live" && "animate-pulse bg-ok",
						live.status === "waiting" && "animate-pulse bg-warn",
						live.status === "ended" && "bg-muted-foreground",
						(live.status === "stopped" || live.status === "failed") && "bg-fail",
					)}
				></span>
				{LIVE_TEXT[live.status]} · {kb(live.size)} · {live.frames.toLocaleString()} frames
			</span>
		{/if}
		<input
			bind:this={input}
			type="file"
			class="hidden"
			onchange={(e) => {
				const file = (e.target as HTMLInputElement).files?.[0];
				if (file) upload(file);
			}}
		/>
	{/snippet}

	{#if tape}
		<TapeDebugger {tape} start={picker} {initial} />
	{:else}
		<Empty
			title={problem ? "The tape could not be read" : live ? "Waiting for the recording to start" : "Reading the tape"}
			description={problem ?? (live ? `${name.slice("live:".length)}.tape has no header block yet.` : "")}
		/>
	{/if}
	{#if problem && tape}
		<div class="absolute bottom-8 left-1/2 -translate-x-1/2 rounded-sm border border-fail bg-background px-3 py-1 text-fail">{problem}</div>
	{/if}
	{#if dragging}
		<div class="pointer-events-none absolute inset-0 grid place-items-center bg-background/80 text-[13px]">drop a .tape to decode it</div>
	{/if}
</div>

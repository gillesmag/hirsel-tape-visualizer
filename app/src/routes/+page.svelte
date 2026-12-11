<script lang="ts">
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { TapeDebugger } from "#lib/tape-debugger/index.js";
	import * as Select from "#lib/components/ui/select/index.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import { Empty } from "#lib/components/ui/empty/index.js";
	import { decodeFile, loadFixture, type Tape } from "#lib/tape.js";

	let fixtures = $state<string[]>([]);
	let name = $state("");
	let tape = $state<Tape | null>(null);
	let problem = $state<string | null>(null);
	let dragging = $state(false);
	let input = $state<HTMLInputElement | null>(null);
	let initial = $state<{ at?: number; view?: string; block?: number; stream?: number }>({});

	async function open(f: string) {
		problem = null;
		try {
			tape = await loadFixture(f);
			name = f;
			if (new URLSearchParams(location.search).get("f") !== f) {
				initial = {};
				goto(`?f=${encodeURIComponent(f)}`, { shallow: true, replace: true });
			}
		} catch (e) {
			problem = (e as Error).message;
		}
	}

	async function upload(file: File) {
		problem = null;
		try {
			initial = {};
			tape = await decodeFile(file);
			name = "";
			goto(location.pathname, { shallow: true, replace: true });
		} catch (e) {
			problem = (e as Error).message;
		}
	}

	onMount(async () => {
		fixtures = await (await fetch("/fixtures/index.json")).json();
		const q = new URLSearchParams(location.search);
		const num = (k: string) => q.has(k) ? Number(q.get(k)) : undefined;

		initial = {
			at: num("at"),
			view: q.get("view") ?? undefined,
			block: num("block"),
			stream: num("stream")
		};

		const want = q.get("f");

		await open(want && fixtures.includes(want)
			? want
			: fixtures.find((f) => f === "tasks-demo") ?? fixtures[0]);
	});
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
	ondragleave={() => dragging = false}
	ondrop={(e) => {
		e.preventDefault();
		dragging = false;
		const file = e.dataTransfer?.files[0];
		if (file) upload(file);
	}}
>
	{#snippet picker()}
		<span class="caption">tape</span>
		<Select.Root type="single" value={name} onValueChange={(v) => v && open(v)}>
			<Select.Trigger size="sm" class="min-w-36 font-mono">{name || "uploaded"}</Select.Trigger>
			<Select.Content>
				{#each fixtures as f (f)}
					<Select.Item value={f} label={f} class="font-mono" />
				{/each}
			</Select.Content>
		</Select.Root>
		<Button size="sm" variant="outline" onclick={() => input?.click()}>open .tape</Button>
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
		<TapeDebugger tape={tape} start={picker} initial={initial} />
	{:else}
		<Empty title={problem ? "The tape could not be read" : "Reading the tape"} description={problem ?? ""} />
	{/if}
	{#if problem && tape}
		<div class="absolute bottom-8 left-1/2 -translate-x-1/2 rounded-sm border border-fail bg-background px-3 py-1 text-fail">{problem}</div>
	{/if}
	{#if dragging}
		<div class="pointer-events-none absolute inset-0 grid place-items-center bg-background/80 text-[13px]">drop a .tape to decode it</div>
	{/if}
</div>

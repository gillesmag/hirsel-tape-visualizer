<script lang="ts">
	// Look inside one Hirsel tape: the file's blocks, each unit's stream of frames, the
	// schedule those frames imply, and the bytes of any frame or block.
	import * as Resizable from "#lib/components/ui/resizable/index.js";
	import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
	import { Panel } from "#lib/components/ui/panel/index.js";
	import { DataTable, type Column } from "#lib/components/ui/data-table/index.js";
	import { Sequence, SequenceMinimap } from "#lib/components/ui/sequence/index.js";
	import { Timeline } from "#lib/components/ui/timeline/index.js";
	import { KvInline } from "#lib/components/ui/kv-inline/index.js";
	import { Hash } from "#lib/components/ui/hash/index.js";
	import { Status } from "#lib/components/ui/status/index.js";
	import { Empty } from "#lib/components/ui/empty/index.js";
	import { PropertyGrid, Property } from "#lib/components/ui/property-grid/index.js";
	import { cn } from "#lib/utils.js";
	import { untrack, type Snippet } from "svelte";
	import BlockMap from "./block-map.svelte";
	import BlockDetail from "./block-detail.svelte";
	import FrameDetail from "./frame-detail.svelte";
	import SourceView from "./source-view.svelte";
	import { TraceTracks } from "#lib/components/ui/trace-tracks/index.js";
	import { Waterfall } from "#lib/components/ui/waterfall/index.js";
	import SpanDetail from "./span-detail.svelte";
	import Shortcuts from "./shortcuts.svelte";
	import { buildTrace, frameTime, holdsFrame, spanCursor, spansById, toOtlp, traceGroups, tracksOf, waterfallOf, type Span } from "#lib/trace.js";
	import {
		KINDS,
		KIND_HELP,
		frameTone,
		matches,
		schedule,
		sequenceLanes,
		sequenceRow,
		streamColor,
		summary,
		tapeState,
		sitesOf,
		fileName,
		pkgName,
		type Frame,
		type Kind,
		type Tape,
	} from "#lib/tape.js";

	type Props = {
		tape: Tape;
		start?: Snippet;
		/** Where to open: a frame position in the root stream, a view, or a block to inspect. */
		initial?: { at?: number; view?: string; block?: number; stream?: number };
	};
	let { tape, start, initial }: Props = $props();

	const VIEWS = ["frames", "sequence", "schedule", "trace"] as const;
	let view = $state<(typeof VIEWS)[number]>("frames");
	let streamId = $state(0);
	let selectedAt = $state<number | null>(null);
	let selectedBlock = $state<number | null>(null);
	/** Inspector shows the block rather than the frame. */
	let inspectBlock = $state(false);
	let onlyBlock = $state(false);
	let shown = $state<string[]>([...KINDS]);
	let find = $state("");
	let inView = $state<{ first: number; last: number } | null>(null);
	let sequence = $state<ReturnType<typeof Sequence> | null>(null);
	let traceView = $state<ReturnType<typeof Waterfall> | null>(null);

	/** Which tape this is. A live tape arrives as a new object on every update with the same identity. */
	const identity = $derived(`${tape.file.name ?? ""}|${tape.header?.tapeId ?? ""}`);

	// A new tape starts at its root stream with nothing selected.
	$effect(() => {
		void identity;
		untrack(() => reset());
	});
	function reset() {
		streamId = tape.streams[0]?.id ?? 0;
		selectedAt = null;
		selectedBlock = null;
		selectedSpan = null;
		inspectBlock = false;
		onlyBlock = false;
		const want = initial;
		if (!want) return;
		if (want.stream !== undefined && tape.streams.some((s) => s.id === want.stream)) streamId = want.stream;
		if (want.view && (VIEWS as readonly string[]).includes(want.view)) view = want.view as (typeof VIEWS)[number];
		if (want.block !== undefined && tape.blocks[want.block]) selectBlock(want.block);
		else if (want.at !== undefined) {
			const f = (tape.streams.find((s) => s.id === streamId)?.frames ?? []).find((x) => x.at === want.at);
			if (f) selectFrame(f);
		}
	}

	const stream = $derived(tape.streams.find((s) => s.id === streamId) ?? tape.streams[0]);
	const frames = $derived(stream?.frames ?? []);
	const counts = $derived.by(() => {
		const c = new Map<Kind, number>();
		for (const f of frames) c.set(f.kind, (c.get(f.kind) ?? 0) + 1);
		return c;
	});
	const visible = $derived(
		frames.filter(
			(f) =>
				shown.includes(f.kind) &&
				(!onlyBlock || selectedBlock === null || f.block === selectedBlock || f.startBlock === selectedBlock),
		),
	);
	const found = $derived(find ? visible.filter((f) => matches(f, find)) : []);
	const frame = $derived(selectedAt === null ? null : (frames.find((f) => f.at === selectedAt) ?? null));
	const block = $derived(selectedBlock === null ? null : (tape.blocks[selectedBlock] ?? null));
	const overall = $derived(tapeState(tape));
	const lanes = $derived(sequenceLanes(frames));
	const rows = $derived(visible.map((f) => sequenceRow(f, !!find && matches(f, find))));
	const sched = $derived(schedule(frames));
	const trace = $derived(buildTrace(tape));
	const groups = $derived(traceGroups(tracksOf(trace, tape), trace.clocked));
	const spanTree = $derived(waterfallOf(trace.roots));
	const byId = $derived(spansById(trace.roots));
	const traceUnit = $derived(trace.clocked ? ("ns" as const) : ("count" as const));
	const pickSpan = (s: { id: string }) => {
		const span = byId.get(s.id);
		if (span) selectSpan(span);
	};
	let traceMode = $state<"tracks" | "tree">("tracks");
	let help = $state(false);

	// The three side panes collapse to nothing and come back where they were.
	type PaneRef = { collapse: () => void; expand: () => void; isCollapsed: () => boolean };
	let leftPane = $state<PaneRef | null>(null);
	let rightPane = $state<PaneRef | null>(null);
	let bottomPane = $state<PaneRef | null>(null);
	let hidden = $state({ left: false, right: false, bottom: false });
	function togglePane(p: PaneRef | null) {
		if (!p) return;
		if (p.isCollapsed()) p.expand();
		else p.collapse();
	}
	/** Hide every side pane, or bring back all of them when they are already hidden. */
	function focusCentre() {
		const panes = [leftPane, rightPane, bottomPane].filter((p): p is PaneRef => p !== null);
		const allHidden = panes.every((p) => p.isCollapsed());
		for (const p of panes) {
			if (allHidden) p.expand();
			else p.collapse();
		}
	}
	let selectedSpan = $state<Span | null>(null);
	function selectSpan(s: Span) {
		selectedSpan = s;
		if (s.stream !== streamId) streamId = s.stream;
		const f = (tape.streams.find((x) => x.id === s.stream)?.frames ?? []).find((x) => x.at === s.first);
		if (f) selectFrame(f);
	}
	function exportOtlp() {
		const blob = new Blob([JSON.stringify(toOtlp(tape, trace), null, 1)], { type: "application/json" });
		const a = document.createElement("a");
		a.href = URL.createObjectURL(blob);
		a.download = `${(tape.file.name ?? "tape").replace(/\.tape$/, "")}.otlp.json`;
		a.click();
		URL.revokeObjectURL(a.href);
	}
	const sources = $derived(tape.sources ?? {});
	const files = $derived(Object.keys(sources));
	const sites = $derived(sitesOf(frames));
	let file = $state<string | null>(null);
	const current = $derived.by(() => {
		const s = selectedAt === null ? undefined : sites.get(selectedAt);
		return s && s.site.line !== null ? { path: s.site.path, line: s.site.line, col: s.site.col ?? 1, inferred: s.inferred } : null;
	});
	// The source pane follows the selected frame to its file.
	$effect(() => {
		if (current) file = current.path;
		else if (file === null || !files.includes(file)) file = files[0] ?? null;
	});
	const lineCounts = $derived.by(() => {
		const m = new Map<number, number>();
		for (const f of frames) if (f.site && f.site.path === file && f.site.line !== null && !f.siteFromIssue) m.set(f.site.line, (m.get(f.site.line) ?? 0) + 1);
		return m;
	});
	/** Step to the next frame made on this line of the open file, after the selected one. */
	function onLine(line: number) {
		const at = frames.filter((f) => f.site?.path === file && f.site?.line === line && !f.siteFromIssue);
		if (!at.length) return;
		const next = at.find((f) => selectedAt === null || f.at > selectedAt) ?? at[0];
		selectFrame(next);
		if (view === "sequence") sequence?.reveal(visible.indexOf(next), "center");
	}
	const seqIndex = $derived(selectedAt === null ? null : visible.findIndex((f) => f.at === selectedAt));

	function selectFrame(f: Frame) {
		selectedAt = f.at;
		selectedBlock = f.startBlock ?? f.block;
		inspectBlock = false;
	}

	function selectBlock(b: number) {
		const blk = tape.blocks[b];
		selectedBlock = b;
		inspectBlock = true;
		if (blk && tape.streams.some((s) => s.id === blk.stream)) streamId = blk.stream;
	}

	function step(by: number) {
		if (!visible.length) return;
		const i = selectedAt === null ? -1 : visible.findIndex((f) => f.at === selectedAt);
		const next = visible[Math.max(0, Math.min(visible.length - 1, i + by))];
		selectedSpan = null;
		selectFrame(next);
		if (view === "sequence") sequence?.reveal(visible.indexOf(next));
	}

	function nextMatch(dir: number) {
		if (!found.length) return;
		const i = found.findIndex((f) => selectedAt !== null && (dir > 0 ? f.at > selectedAt : f.at < selectedAt));
		const target = dir > 0 ? (i >= 0 ? found[i] : found[0]) : i >= 0 ? found[found.length - 1 - found.slice().reverse().findIndex((f) => f.at < (selectedAt ?? 0))] : found[found.length - 1];
		if (target) {
			selectFrame(target);
			if (view === "sequence") sequence?.reveal(visible.indexOf(target), "center");
		}
	}

	function onkey(e: KeyboardEvent) {
		if (e.target instanceof HTMLInputElement) return;
		if (e.key === "?") {
			help = !help;
			e.preventDefault();
			return;
		}
		if (help) return;
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		if (e.key === "[") return (togglePane(leftPane), e.preventDefault());
		if (e.key === "]") return (togglePane(rightPane), e.preventDefault());
		if (e.key === "\\") return (togglePane(bottomPane), e.preventDefault());
		if (e.key === "f") return (focusCentre(), e.preventDefault());
		if (e.key === "j" || e.key === "ArrowDown") (step(1), e.preventDefault());
		else if (e.key === "k" || e.key === "ArrowUp") (step(-1), e.preventDefault());
		else if (e.key === "v") view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
		else if (e.key === "b" && frame) selectBlock(frame.startBlock ?? frame.block ?? 0);
		else if (e.key === "/") {
			e.preventDefault();
			document.getElementById("tape-find")?.focus();
		} else if (e.key === "Escape") {
			inspectBlock = false;
			onlyBlock = false;
		}
	}

	const columns: Column<Frame>[] = [
		{ id: "at", header: "at", value: (f) => f.at, width: 52, align: "right", mono: true },
		{ id: "kind", header: "kind", value: (f) => f.kind, width: 76, cell: kindCell },
		{ id: "task", header: "task", value: (f) => f.task ?? null, width: 44, align: "right", mono: true },
		{ id: "gap", header: "gap", value: (f) => f.gap ?? null, width: 40, align: "right", mono: true, muted: true },
		{ id: "what", header: "what", value: (f) => summary(f), grow: true, width: 240, mono: true, cell: whatCell },
		{ id: "src", header: "source", value: (f) => (f.site ? `${fileName(f.site.path)}:${f.site.line}` : null), width: 112, mono: true, muted: true },
		{ id: "block", header: "blk", value: (f) => f.startBlock ?? f.block, width: 40, align: "right", mono: true, muted: true },
		{ id: "size", header: "bytes", value: (f) => (f.range ? f.range[1] - f.range[0] : null), width: 52, align: "right", mono: true, muted: true },
	];

	const tone: Record<string, string> = {
		neutral: "text-foreground",
		muted: "text-muted-foreground",
		ok: "text-ok",
		warn: "text-warn",
		fail: "text-fail",
		info: "text-info",
	};
	const field = "h-ctl-sm rounded-sm border border-line bg-transparent px-1.5 font-mono outline-none focus:border-line-strong";
</script>

{#snippet kindCell(f: Frame)}
	<span class={cn("font-mono", tone[frameTone(f)])} title={KIND_HELP[f.kind]}>{f.kind}</span>
{/snippet}
{#snippet whatCell(f: Frame)}
	<span class={cn("truncate", find && matches(f, find) && "bg-selection")} title={summary(f)}>{summary(f)}</span>
{/snippet}

<svelte:window onkeydown={onkey} />
<Shortcuts bind:open={help} />

<div class="flex h-full min-h-0 flex-col bg-background" data-density="compact">
	<header class="flex h-ctl-lg shrink-0 items-center gap-3 border-b border-line px-3">
		{@render start?.()}
		{#if tape.header}
			<KvInline
				items={[
					{ value: tape.file.name ?? "tape", mono: true },
					{ label: "kind", value: tape.header.kind },
					{ label: "format", value: tape.header.format, mono: true },
					{ label: "limit", value: tape.header.limit, mono: true },
					{ label: "bound", value: tape.header.bound, mono: true },
					{ label: "chooser", value: tape.header.chooser },
					{ label: "size", value: `${tape.file.size} B`, mono: true },
				]}
			/>
			<span class="flex items-center gap-1 text-muted-foreground">id <Hash value={tape.header.tapeId} /></span>
			<span class="flex items-center gap-1 text-muted-foreground">rev <Hash value={tape.header.revision} /></span>
		{:else}
			<span class="font-mono">{tape.file.name}</span>
		{/if}
		<span class="flex-1"></span>
		<Status tone={overall.tone} dot>{overall.label}</Status>
	</header>

	<Resizable.PaneGroup direction="horizontal" autoSaveId="tape-debugger" class="min-h-0 flex-1">
		<Resizable.Pane
			bind:this={leftPane}
			defaultSize={20}
			minSize={12}
			collapsible
			collapsedSize={0}
			onCollapse={() => (hidden.left = true)}
			onExpand={() => (hidden.left = false)}
			class="flex min-h-0 flex-col overflow-auto"
		>
			<Panel title="Streams">
				{#if !tape.streams.length}
					<Empty title="No streams" description={tape.error ?? "The index did not open."} />
				{/if}
				{#each tape.streams as s, i (s.id)}
					<button
						type="button"
						class={cn("flex h-row w-full items-center gap-2 px-2 text-left hover:bg-muted", s.id === stream?.id && "selected")}
						onclick={() => {
							streamId = s.id;
							selectedAt = null;
						}}
					>
						<span class="inline-block size-2 shrink-0 rounded-[2px]" style:background={streamColor(i)}></span>
						<span class="font-mono">{s.name}</span>
						<span class="text-muted-foreground">{s.frames.length}</span>
						<span class="flex-1"></span>
						{#if s.error}<Status tone={s.error === "Truncated" ? "warn" : "fail"}>{s.error}</Status>
						{:else if s.end}<Status tone={s.end === "Returned" ? "ok" : "warn"}>{s.end}</Status>{/if}
					</button>
				{/each}
			</Panel>
			<Panel title="Blocks · file order">
				<BlockMap {tape} selected={selectedBlock} onselect={selectBlock} />
			</Panel>
			{#if tape.header}
				<Panel title="Header" collapsible open={false}>
					<div class="p-2">
						<PropertyGrid>
							<Property label="identity" value={tape.header.identity || "(empty)"} mono />
							<Property label="charge policy" value={tape.header.chargePolicy} mono />
							<Property label="arg" value={tape.header.arg.len ? `${tape.header.arg.len} B` : "empty"} mono />
						</PropertyGrid>
						{#if tape.header.grants}<pre class="mt-2 overflow-x-auto font-mono text-[11px] leading-4">{tape.header.grants}</pre>{/if}
					</div>
				</Panel>
			{/if}
		</Resizable.Pane>
		<Resizable.Handle />

		<Resizable.Pane defaultSize={48} minSize={25} class="flex min-h-0 flex-col">
			<Resizable.PaneGroup direction="vertical" autoSaveId="tape-debugger-center" class="min-h-0 flex-1">
			<Resizable.Pane defaultSize={files.length ? 58 : 100} minSize={20} class="flex min-h-0 flex-col">
			<div class="flex h-ctl-lg shrink-0 items-center gap-2 overflow-x-auto border-b border-line px-2 whitespace-nowrap [scrollbar-width:none]">
				<div class="flex h-ctl items-center rounded-sm border border-line p-px">
					{#each VIEWS as v (v)}
						<button
							type="button"
							class={cn("h-full rounded-[3px] px-2 text-muted-foreground hover:text-foreground", view === v && "bg-muted text-foreground")}
							onclick={() => (view = v)}>{v}</button
						>
					{/each}
				</div>
				{#if view === "trace"}
					<span
						class="shrink-0 text-muted-foreground"
						title={trace.clocked
							? "The axis is the run's monotonic clock, rebuilt from the clock readings on the tape; a frame between readings takes the last one."
							: "This tape holds no clock readings, so the axis is frame positions."}>{trace.spans} spans · {trace.clocked ? "clock" : "positions"}</span
					>
					<div class="flex h-ctl shrink-0 items-center rounded-sm border border-line p-px">
						{#each ["tracks", "tree"] as const as m (m)}
							<button type="button" class={cn("h-full rounded-[3px] px-2 text-muted-foreground hover:text-foreground", traceMode === m && "bg-muted text-foreground")} onclick={() => (traceMode = m)}>{m}</button>
						{/each}
					</div>
					{#if traceMode === "tree"}
						<button type="button" class="shrink-0 rounded-sm border border-line px-1.5 text-muted-foreground hover:text-foreground" onclick={() => traceView?.collapseWhere((s) => s.kind === "call")}>fold calls</button>
					{/if}
					<button type="button" class="shrink-0 rounded-sm border border-line px-1.5 text-muted-foreground hover:text-foreground" title="Download the trace as OTLP/JSON, for Jaeger, Tempo or any OpenTelemetry collector" onclick={exportOtlp}>export OTLP</button>
				{:else}
				<ToggleGroup.Root type="multiple" bind:value={shown} size="sm" class="shrink-0">
					{#each KINDS.filter((k) => counts.has(k)) as k (k)}
						<ToggleGroup.Item value={k} title={KIND_HELP[k]} class="font-mono">
							{k}<span class="text-muted-foreground">{counts.get(k)}</span>
						</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
				{/if}
				<span class="flex-1"></span>
				{#if selectedBlock !== null}
					<button
						type="button"
						class={cn("shrink-0 rounded-sm px-1.5 text-muted-foreground hover:text-foreground", onlyBlock && "bg-muted text-foreground")}
						title="Show only the frames decoded with the selected block"
						onclick={() => (onlyBlock = !onlyBlock)}>block #{selectedBlock} only</button
					>
				{/if}
				<span class="caption">find</span>
				<input
					id="tape-find"
					class={cn(field, "w-36")}
					placeholder="op, kind, value…"
					bind:value={find}
					onkeydown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							nextMatch(e.shiftKey ? -1 : 1);
						} else if (e.key === "Escape") {
							find = "";
							(e.target as HTMLInputElement).blur();
						}
					}}
				/>
				{#if find}<span class="font-mono text-muted-foreground">{found.length}</span>{/if}
			</div>

			<div class="relative flex min-h-0 flex-1">
				{#if !frames.length}
					<Empty
						title="No frames"
						description={stream?.error ? `The ${stream.name} stream stops: ${stream.error}.` : tape.error ?? "This stream holds no frames."}
					/>
				{:else if view === "frames"}
					<DataTable
						class="min-h-0 flex-1"
						rows={visible}
						{columns}
						key={(f) => f.at}
						selected={selectedAt}
						onselect={selectFrame}
						empty="No frames of the shown kinds"
					/>
				{:else if view === "sequence"}
					<Sequence
						bind:this={sequence}
						class="min-h-0 flex-1"
						{lanes}
						{rows}
						selected={seqIndex === -1 ? null : seqIndex}
						onselect={(_r, i) => selectFrame(visible[i])}
						onrange={(first, last) => (inView = { first, last })}
						gutterLabel="at"
						laneWidth={84}
					/>
					<SequenceMinimap class="w-10 shrink-0 border-l border-line" {lanes} {rows} window={inView} cursor={seqIndex === null || seqIndex < 0 ? null : seqIndex} onjump={(i: number) => sequence?.reveal(i, "center")} />
				{:else if view === "trace" && traceMode === "tracks"}
					<TraceTracks
						class="min-h-0 flex-1"
						{identity}
						{groups}
						start={trace.start}
						end={trace.end}
						unit={traceUnit}
						countLabel="fr"
						cursor={frameTime(trace, streamId, selectedAt)}
						selected={selectedSpan?.id ?? null}
						onselect={pickSpan}
					/>
				{:else if view === "trace"}
					<Waterfall
						bind:this={traceView}
						class="min-h-0 flex-1"
						{identity}
						roots={spanTree}
						start={trace.start}
						end={trace.end}
						unit={traceUnit}
						countLabel="fr"
						cursor={spanCursor(trace.roots, streamId, selectedAt)}
						highlight={(w) => {
							const span = byId.get(w.id);
							return !!span && holdsFrame(span, streamId, selectedAt);
						}}
						selected={selectedSpan?.id ?? null}
						onselect={pickSpan}
					/>
				{:else}
					<div class="min-h-0 flex-1 overflow-auto p-2">
						<Timeline
							lanes={sched.lanes}
							items={sched.items}
							cursor={selectedAt}
							format={(t) => `@${Math.round(t)}`}
							onselect={(item) => {
								const at = typeof item.id === "number" ? item.id : Number(String(item.id).replace("turn-", ""));
								const f = frames.find((x) => x.at === at);
								if (f) selectFrame(f);
							}}
						/>
						<p class="mt-2 text-muted-foreground">
							Each span is one turn: from the TURN that dispatched the task to the next TURN. Points are the task's
							operations, waits and wakes. The axis is frame position, not time: a tape holds no wall time.
						</p>
					</div>
				{/if}
			</div>
			</Resizable.Pane>
			{#if files.length}
				<Resizable.Handle />
				<Resizable.Pane
					bind:this={bottomPane}
					defaultSize={42}
					minSize={15}
					collapsible
					collapsedSize={0}
					onCollapse={() => (hidden.bottom = true)}
					onExpand={() => (hidden.bottom = false)}
					class="flex min-h-0 flex-col"
				>
					<div class="flex h-ctl-lg shrink-0 items-center gap-2 overflow-x-auto border-b border-line px-2 whitespace-nowrap [scrollbar-width:none]">
						<span class="caption">source</span>
						<div class="flex h-ctl items-center rounded-sm border border-line p-px">
							{#each files as f (f)}
								<button
									type="button"
									class={cn("h-full rounded-[3px] px-2 font-mono text-muted-foreground hover:text-foreground", file === f && "bg-muted text-foreground")}
									title={f}
									onclick={() => (file = f)}>{fileName(f)}</button
								>
							{/each}
						</div>
						{#if file}<span class="font-mono text-muted-foreground">{pkgName(file)}</span>{/if}
						<span class="flex-1"></span>
						{#if current}
							<span class="font-mono {current.inferred ? 'text-muted-foreground' : ''}">
								{fileName(current.path)}:{current.line}:{current.col}{current.inferred ? " · task's last call" : ""}
							</span>
						{/if}
					</div>
					{#if file && sources[file]}
						<SourceView class="min-h-0 flex-1" text={sources[file] ?? ""} counts={lineCounts} current={current && current.path === file ? current : null} online={onLine} />
					{:else}
						<Empty title="Source not found" description={file ?? ""} />
					{/if}
				</Resizable.Pane>
			{/if}
			</Resizable.PaneGroup>
		</Resizable.Pane>
		<Resizable.Handle />

		<Resizable.Pane
			bind:this={rightPane}
			defaultSize={32}
			minSize={18}
			collapsible
			collapsedSize={0}
			onCollapse={() => (hidden.right = true)}
			onExpand={() => (hidden.right = false)}
			class="flex min-h-0 flex-col overflow-auto"
		>
			{#if inspectBlock && block}
				<BlockDetail {block} {tape} />
			{:else if frame && stream}
				{#if view === "trace" && selectedSpan}<SpanDetail span={selectedSpan} clocked={trace.clocked} />{/if}
				<FrameDetail {frame} {stream} blocks={tape.blocks} onblock={selectBlock} />
			{:else}
				<Empty title="Pick a frame or a block" description="j/k or ↑↓ step through frames; press ? for every shortcut." />
			{/if}
		</Resizable.Pane>
	</Resizable.PaneGroup>

	<footer class="flex h-row shrink-0 items-center gap-3 border-t border-line px-3 text-muted-foreground">
		{#each [["[", "left", leftPane], ["\\", "source", bottomPane], ["]", "inspector", rightPane]] as const as [k, label, p] (k)}
			<button
				type="button"
				class={cn("flex items-center gap-1 hover:text-foreground", hidden[label === "source" ? "bottom" : label === "left" ? "left" : "right"] && "line-through opacity-60")}
				onclick={() => togglePane(p)}
				title="Show or hide the {label} pane ({k})"><kbd class="font-mono text-foreground">{k}</kbd>{label}</button
			>
		{/each}
		<button type="button" class="flex items-center gap-1 hover:text-foreground" onclick={() => (help = true)} title="Keyboard and mouse shortcuts">
			<kbd class="font-mono text-foreground">?</kbd>shortcuts
		</button>
		<span class="flex-1"></span>
		<span class="font-mono">{visible.length}/{frames.length} frames · {tape.blocks.length} blocks</span>
	</footer>
</div>

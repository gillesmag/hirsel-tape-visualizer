<script lang="ts">
	import { PropertyGrid, Property } from "#lib/components/ui/property-grid/index.js";
	import { JsonTree } from "#lib/components/ui/json-tree/index.js";
	import { Status } from "#lib/components/ui/status/index.js";
	import { Panel } from "#lib/components/ui/panel/index.js";
	import { HexView } from "#lib/components/ui/hex-view/index.js";
	import { frameSpans } from "./layout.js";
	import { BLOCK_HEAD, KIND_HELP, argsText, headBits, summary, frameTone, type Block, type Frame, type Stream } from "#lib/tape.js";

	type Props = { frame: Frame; stream: Stream; blocks: Block[]; onblock?: (b: number) => void };
	let { frame, stream, blocks, onblock }: Props = $props();

	const holder = $derived(frame.startBlock ?? frame.block);
	const block = $derived(holder === null || holder === undefined ? null : blocks[holder]);
	const fileOffset = $derived(block && frame.range ? block.offset + BLOCK_HEAD + frame.range[0] : null);
	const bits = $derived(frame.head !== undefined ? headBits(frame.head) : null);
	const decoded = $derived.by(() => {
		const { debug: _d, bytes: _b, ...rest } = frame;
		return rest;
	});
	const tone = $derived(frameTone(frame));
</script>

<div class="flex flex-col gap-3 p-3">
	<div class="flex items-baseline gap-2">
		<span class="font-mono text-[13px]">{frame.kind}</span>
		<span class="font-mono text-muted-foreground">@{frame.at}</span>
		<span class="text-muted-foreground">in {stream.name}</span>
		{#if tone === "fail"}<Status tone="fail" dot>{frame.out?.status ?? frame.end}</Status>{/if}
	</div>
	<p class="text-muted-foreground">{KIND_HELP[frame.kind]}</p>

	<PropertyGrid>
		<Property label="position" value={frame.at} mono />
		<Property label="summary" value={summary(frame)} mono />
		{#if frame.task !== undefined}<Property label="task" value={frame.task} mono />{/if}
		{#if frame.gap !== undefined}<Property label="event gap" value={frame.gap} mono />{/if}
		{#if frame.opName}<Property label="operation" value={`${frame.opName} (${frame.op})`} mono />{/if}
		{#if frame.object !== undefined}<Property label="object" value={frame.object} mono />{/if}
		{#if frame.args}<Property label="args · {frame.args.form}" value={argsText(frame.args)} mono />{/if}
		{#if frame.out}
			<Property label="status" value={frame.out.status} mono />
			<Property label="value" value={frame.out.value} mono />
			<Property label="written" value={frame.out.written} mono />
			<Property label="payload" value={frame.out.payload.len ? `${frame.out.payload.len} B${frame.out.payload.text !== null ? " · " + JSON.stringify(frame.out.payload.text) : ""}` : null} mono />
		{/if}
		{#if frame.site}
			<Property label="source" value={`${frame.site.path}:${frame.site.line}:${frame.site.col}${frame.siteFromIssue ? " (its ISSUE's)" : ""}`} mono />
		{/if}
		<Property label="block">
			{#if block}
				<button type="button" class="font-mono hover:underline" onclick={() => onblock?.(block.index)}>
					#{block.index} <span class="text-muted-foreground">seq {block.seq}</span>
				</button>
				{#if frame.startBlock !== undefined && frame.startBlock !== frame.block}
					<span class="text-muted-foreground"> · completed by DATA in #{frame.block}</span>
				{/if}
			{:else}—{/if}
		</Property>
		<Property label="bytes" value={frame.range ? `${frame.range[1] - frame.range[0]} B at payload +${frame.range[0]}, file 0x${fileOffset?.toString(16)}` : "not matched"} mono />
	</PropertyGrid>

	{#if bits && frame.head !== undefined}
		<Panel title="Head byte">
			<div class="flex items-center gap-4 p-2 font-mono">
				<span class="text-[13px]">{frame.head.toString(2).padStart(8, "0")}</span>
				<span>kind <span class="text-foreground">{bits.kind}</span></span>
				<span class={bits.task ? "text-foreground" : "text-muted-foreground"} title="0x10: a task id follows">task {bits.task ? "✓" : "–"}</span>
				<span class={bits.slice ? "text-warn" : "text-muted-foreground"} title="0x20: the task before this TURN ended a slice">slice {bits.slice ? "✓" : "–"}</span>
				<span class={bits.pump ? "text-info" : "text-muted-foreground"} title="0x40: an input applied at a scheduler pump">pump {bits.pump ? "✓" : "–"}</span>
			</div>
		</Panel>
	{/if}

	{#if frame.bytes}
		<Panel title="Bytes">
			<div class="overflow-x-auto p-2">
				<HexView hex={frame.bytes.slice(0, 2048)} base={fileOffset ?? 0} spans={frameSpans(frame)} total={frame.range ? frame.range[1] - frame.range[0] : undefined} />
			</div>
		</Panel>
	{/if}

	<Panel title="Decoded">
		<div class="p-2"><JsonTree value={decoded} expandDepth={2} root="frame" /></div>
	</Panel>

	<Panel title="Rust Debug" collapsible open={false}>
		<pre class="overflow-x-auto p-2 font-mono text-[11px] leading-4">{frame.debug}</pre>
	</Panel>
</div>

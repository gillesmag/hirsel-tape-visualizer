<script lang="ts">
	import { PropertyGrid, Property } from "#lib/components/ui/property-grid/index.js";
	import { Status } from "#lib/components/ui/status/index.js";
	import { Panel } from "#lib/components/ui/panel/index.js";
	import { HexView } from "#lib/components/ui/hex-view/index.js";
	import { blockSpans } from "./layout.js";
	import { BLOCK_CHECK, BLOCK_HEAD, blockFlags, type Block, type Tape } from "#lib/tape.js";

	type Props = { block: Block; tape: Tape };
	let { block, tape }: Props = $props();

	const stream = $derived(tape.streams.find((s) => s.id === block.stream));
	const role = $derived(block.seq === 0 ? (block.stream === 0 ? "root header block" : "helper stream header block") : "frame block");
</script>

<div class="flex flex-col gap-3 p-3">
	<div class="flex items-baseline gap-2">
		<span class="font-mono text-[13px]">block #{block.index}</span>
		<span class="text-muted-foreground">{role}</span>
		{#if !block.complete}<Status tone="warn" dot>partial</Status>
		{:else if !block.checkOk}<Status tone="fail" dot>check fails</Status>
		{:else}<Status tone="ok" dot>check ok</Status>{/if}
	</div>

	<PropertyGrid>
		<Property label="file offset" value={`0x${block.offset.toString(16)} (${block.offset})`} mono />
		<Property label="stream" value={`${block.stream}${stream ? " · " + stream.name : ""}`} mono />
		<Property label="seq" value={block.seq} mono />
		<Property label="flags" value={blockFlags(block.flags)} mono />
		<Property label="magic" value={block.magicOk ? "HTB" : "bad"} mono />
		<Property label="payload" value={`${block.len} B`} mono />
		<Property label="size" value={`${BLOCK_HEAD + block.len + BLOCK_CHECK} B (20 head + payload + 8 check)`} mono />
		<Property label="check" value={`xxh3 ${block.check}`} mono />
		<Property label="frames" value={block.frames ? `${block.frames[1] - block.frames[0]} decoded here` : block.seq === 0 ? "header" : "—"} mono />
	</PropertyGrid>

	<Panel title="Head">
		<div class="overflow-x-auto p-2">
			<HexView hex={block.head} base={block.offset} spans={blockSpans(block)} />
		</div>
	</Panel>
	<p class="text-muted-foreground">
		The check is xxh3-64 over the 16-byte tape id, these 20 head bytes and the payload, so a block moved
		to another stream or position fails it.
	</p>
</div>

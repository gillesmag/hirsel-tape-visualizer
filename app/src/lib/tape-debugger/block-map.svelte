<script lang="ts">
	// The file as it lies on disk: one segment per block, sized by bytes and coloured by
	// stream, so interleaving, header blocks, END blocks and damage are visible at a glance.
	import { cn } from "#lib/utils.js";
	import { BLOCK_CHECK, BLOCK_HEAD, blockFlags, streamColor, type Tape } from "#lib/tape.js";

	type Props = { tape: Tape; selected: number | null; onselect: (b: number) => void };
	let { tape, selected, onselect }: Props = $props();

	const order = $derived(new Map(tape.streams.map((s, i) => [s.id, i])));
	const size = $derived(Math.max(tape.file.size, 1));
	// Tiny blocks would vanish next to a 64 KiB one; give each at least 3% of the strip.
	const widths = $derived.by(() => {
		const raw = tape.blocks.map((b) => (b.complete ? BLOCK_HEAD + b.len + BLOCK_CHECK : size - b.offset) / size);
		const floor = 0.03;
		const lifted = raw.map((w) => Math.max(w, floor));
		const sum = lifted.reduce((a, b) => a + b, 0);
		return lifted.map((w) => w / sum);
	});
	const lefts = $derived(widths.map((_, i) => widths.slice(0, i).reduce((a, b) => a + b, 0)));
	const colorOf = (stream: number) => {
		const i = order.get(stream);
		return i === undefined ? "var(--muted-foreground)" : streamColor(i);
	};
</script>

<div class="flex flex-col gap-2 p-2">
	<div class="relative h-7 w-full overflow-hidden rounded-sm border border-line">
		{#each tape.blocks as b, i (b.index)}
			<button
				type="button"
				class={cn(
					"absolute top-0 h-full border-r border-background",
					selected === b.index && "outline-2 -outline-offset-2 outline-foreground",
				)}
				style:left="{lefts[i] * 100}%"
				style:width="{widths[i] * 100}%"
				style:background={!b.complete || !b.checkOk
					? "repeating-linear-gradient(45deg, var(--fail) 0 4px, transparent 4px 8px)"
					: `color-mix(in oklab, ${colorOf(b.stream)} ${b.seq === 0 ? 35 : 70}%, transparent)`}
				title="#{b.index} stream {b.stream} seq {b.seq} · {b.len} B{b.flags ? ' · ' + blockFlags(b.flags) : ''}{b.checkOk ? '' : ' · check fails'}"
				onclick={() => onselect(b.index)}
			>
				{#if b.flags & 2}<span class="absolute right-0.5 top-0 font-mono text-[9px] text-background">END</span>{/if}
			</button>
		{/each}
	</div>
	<div class="flex flex-col">
		{#each tape.blocks as b (b.index)}
			<button
				type="button"
				class={cn("grid h-row grid-cols-[2rem_minmax(0,1fr)_auto_3rem_3.5rem] items-center gap-2 px-1 text-left font-mono whitespace-nowrap hover:bg-muted", selected === b.index && "selected")}
				onclick={() => onselect(b.index)}
			>
				<span class="text-muted-foreground">#{b.index}</span>
				<span class="flex min-w-0 items-center gap-1.5">
					<span class="inline-block size-2 shrink-0 rounded-[2px]" style:background={colorOf(b.stream)}></span>
					<span class="truncate">{tape.streams.find((s) => s.id === b.stream)?.name ?? `stream ${b.stream}`}</span>
				</span>
				<span class="text-muted-foreground" title="seq {b.seq}">seq {b.seq > 9999 ? "…" + String(b.seq).slice(-3) : b.seq}</span>
				<span class="text-right text-muted-foreground">{b.len >= 1024 ? `${(b.len / 1024).toFixed(1)}K` : b.len}</span>
				<span class={cn("text-right", !b.checkOk || !b.complete ? "text-fail" : b.flags ? "text-info" : "text-muted-foreground")}>
					{!b.complete ? "partial" : !b.checkOk ? "bad" : b.seq === 0 ? "header" : blockFlags(b.flags)}
				</span>
			</button>
		{/each}
	</div>
</div>

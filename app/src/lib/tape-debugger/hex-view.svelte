<script lang="ts">
	// Bytes as offset · hex · ascii rows, with named spans coloured so a reader can match
	// each field of the layout to its bytes.
	import { cn } from "$lib/utils.js";

	export type Span = { from: number; to: number; label: string; tone: string };

	type Props = {
		/** Lowercase hex, two characters a byte. */
		hex: string;
		/** File offset of the first byte, shown in the offset column. */
		base?: number;
		spans?: Span[];
		/** Bytes after these are not shown; the view says how many more there are. */
		total?: number;
		class?: string;
	};
	let { hex, base = 0, spans = [], total, class: className }: Props = $props();

	const bytes = $derived(Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16)));
	const rows = $derived(Array.from({ length: Math.ceil(bytes.length / 16) }, (_, r) => r * 16));
	const spanOf = (i: number) => spans.find((s) => i >= s.from && i < s.to);
	let hover = $state<Span | null>(null);
	const ascii = (b: number) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : "·");
</script>

<div class={cn("font-mono text-[11px] leading-[18px]", className)}>
	{#if spans.length}
		<div class="mb-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
			{#each spans as s (s.from)}
				<span
					class={cn("flex items-center gap-1", hover && hover !== s && "opacity-40")}
					role="note"
					onmouseenter={() => (hover = s)}
					onmouseleave={() => (hover = null)}
				>
					<span class="inline-block size-2 rounded-[2px]" style:background={s.tone}></span>{s.label}
				</span>
			{/each}
		</div>
	{/if}
	{#each rows as start (start)}
		<div class="flex gap-3 whitespace-pre">
			<span class="w-16 shrink-0 text-right text-muted-foreground">{(base + start).toString(16).padStart(6, "0")}</span>
			<span class="flex">
				{#each bytes.slice(start, start + 16) as b, j (j)}
					{@const i = start + j}
					{@const s = spanOf(i)}
					<span
						class={cn("w-[2.6ch] text-center", hover && s !== hover && "opacity-40", j === 8 && "ml-[1ch]")}
						style:background={s ? `color-mix(in oklab, ${s.tone} 22%, transparent)` : undefined}
						title={s ? `${s.label} · byte ${i}` : `byte ${i}`}
						role="note"
						onmouseenter={() => s && (hover = s)}
						onmouseleave={() => (hover = null)}>{b.toString(16).padStart(2, "0")}</span
					>
				{/each}
			</span>
			<span class="text-muted-foreground">{bytes.slice(start, start + 16).map(ascii).join("")}</span>
		</div>
	{/each}
	{#if total !== undefined && total > bytes.length}
		<div class="pl-[76px] text-muted-foreground">… {total - bytes.length} more bytes</div>
	{/if}
</div>

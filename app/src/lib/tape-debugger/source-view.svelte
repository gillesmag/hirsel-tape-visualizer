<script lang="ts">
	// One source file with the frames bound to it: a gutter count of the frames each line
	// made, the current frame's line marked, and a click on a line choosing its frames.
	import { cn } from "$lib/utils.js";
	import { tick } from "svelte";

	type Props = {
		text: string;
		/** Line → number of frames whose provider call is on that line. */
		counts: Map<number, number>;
		/** The current frame's line and column, and whether it is only the task's last known line. */
		current: { line: number; col: number; inferred: boolean } | null;
		online?: (line: number) => void;
		class?: string;
	};
	let { text, counts, current, online, class: className }: Props = $props();

	const lines = $derived(text.replace(/\n$/, "").split("\n"));
	let box = $state<HTMLDivElement | null>(null);

	// Keep the current line in view.
	$effect(() => {
		const line = current?.line;
		if (!line || !box) return;
		tick().then(() => {
			const el = box?.querySelector<HTMLElement>(`[data-line="${line}"]`);
			if (!el || !box) return;
			const top = el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2;
			box.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
		});
	});

	const KEYWORDS = new Set([
		"fn", "pub", "let", "mut", "take", "type", "if", "else", "for", "in", "while", "loop",
		"return", "match", "waits", "noalloc", "send", "cross", "use", "import", "true", "false",
		"Ok", "Error", "Some", "None", "break", "continue", "bytes", "const", "struct", "enum",
	]);

	type Token = { t: string; c: string };
	function tokens(line: string): Token[] {
		const out: Token[] = [];
		const re = /(\/\/.*$)|("(?:[^"\\]|\\.)*")|(\b\d[\w_]*\b)|(\b[A-Za-z_][A-Za-z0-9_]*\b)|(\s+)|(.)/g;
		let m: RegExpExecArray | null;
		while ((m = re.exec(line))) {
			if (m[1]) out.push({ t: m[1], c: "text-muted-foreground italic" });
			else if (m[2]) out.push({ t: m[2], c: "text-ok" });
			else if (m[3]) out.push({ t: m[3], c: "text-info" });
			else if (m[4]) {
				const w = m[4];
				const c = KEYWORDS.has(w) ? "text-brand" : /^[A-Z]/.test(w) ? "text-warn" : "";
				out.push({ t: w, c });
			} else out.push({ t: m[0], c: "" });
		}
		return out;
	}
</script>

<div bind:this={box} class={cn("relative overflow-auto font-mono text-[12px] leading-[20px]", className)}>
	<div class="min-w-max py-1">
		{#each lines as line, i (i)}
			{@const n = i + 1}
			{@const count = counts.get(n)}
			{@const here = current?.line === n}
			<button
				type="button"
				data-line={n}
				class={cn(
					"flex w-full text-left",
					count ? "cursor-pointer hover:bg-muted" : "cursor-default",
					here && (current?.inferred ? "bg-muted" : "selected"),
				)}
				onclick={() => count && online?.(n)}
				title={count ? `${count} frame${count === 1 ? "" : "s"} from this line; click to step through them` : undefined}
			>
				<span class="w-8 shrink-0 pr-1 text-right text-info">{count ?? ""}</span>
				<span class={cn("w-10 shrink-0 pr-3 text-right", here ? "text-foreground" : "text-muted-foreground")}>{n}</span>
				<span class="relative pr-4 whitespace-pre">
					{#each tokens(line) as tok, j (j)}<span class={tok.c}>{tok.t}</span>{/each}
					{#if here && current && !current.inferred}
						<span
							class="absolute -bottom-px h-0.5 bg-brand"
							style:left="{current.col - 1}ch"
							style:width="2ch"
						></span>
					{/if}
				</span>
			</button>
		{/each}
	</div>
</div>

<script lang="ts">
	import { cn } from "$lib/utils.js";
	import JsonNode from "./json-node.svelte";
	import { diffJson, formatPath, getPath, preview, type Change, type Path } from "./diff.js";

	type Props = {
		/** A parsed value, or a JSON string to parse. */
		value: unknown;
		/** The previous value (parsed or a JSON string). When set, only what changed from it to `value` is shown. */
		diff?: unknown;
		/** Show only the subtree at this path, under a breadcrumb. `[]` or unset shows the whole value. */
		pinned?: Path;
		/** Called with a path to pin, or `[]` to unpin. Enables the pin affordances. */
		onpin?: (path: Path) => void;
		/** Levels open on first render. */
		expandDepth?: number;
		/** Name of the root in copied paths. */
		root?: string;
		class?: string;
	};

	let {
		value,
		diff,
		pinned,
		onpin,
		expandDepth = 2,
		root = "$",
		class: className,
	}: Props = $props();

	function parse(v: unknown): unknown {
		if (typeof v !== "string") return v;
		try {
			return JSON.parse(v);
		} catch {
			return v;
		}
	}

	const parsed = $derived(parse(value));
	const pin = $derived(pinned ?? []);
	const target = $derived(getPath(parsed, pin));

	const changes = $derived.by((): Change[] | null => {
		if (diff === undefined || !target.found) return null;
		const before = getPath(parse(diff), pin);
		if (!before.found) return [{ path: [], kind: "added", after: target.value }];
		return diffJson(before.value, target.value);
	});

	function segmentLabel(seg: string | number): string {
		return typeof seg === "number" ? `[${seg}]` : seg;
	}

	let toast = $state<{ text: string; ok: boolean } | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | undefined;

	async function writeClipboard(text: string): Promise<boolean> {
		try {
			if (navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(text);
				return true;
			}
		} catch {
			// Fall through to the legacy path.
		}
		const focused = document.activeElement as HTMLElement | null;
		const ta = document.createElement("textarea");
		ta.value = text;
		ta.setAttribute("readonly", "");
		ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
		document.body.appendChild(ta);
		try {
			ta.select();
			return document.execCommand("copy");
		} catch {
			return false;
		} finally {
			ta.remove();
			focused?.focus?.();
		}
	}

	async function copyPath(path: string) {
		const ok = await writeClipboard(path);
		toast = { text: ok ? `copied ${path}` : "copy failed", ok };
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => (toast = null), ok ? 1200 : 2400);
	}
</script>

<div data-slot="json-tree" class={cn("relative font-mono text-[0.95em] leading-5", className)}>
	{#if pin.length}
		<div class="mb-1 flex h-row items-center gap-1 overflow-hidden border-b border-line whitespace-nowrap">
			<button
				type="button"
				class="text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground"
				disabled={!onpin}
				onclick={() => onpin?.([])}>{root}</button
			>
			{#each pin as seg, i (i)}
				<span class="text-muted-foreground">›</span>
				{#if i === pin.length - 1}
					<span class="truncate text-foreground">{segmentLabel(seg)}</span>
				{:else}
					<button
						type="button"
						class="truncate text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground"
						disabled={!onpin}
						onclick={() => onpin?.(pin.slice(0, i + 1))}>{segmentLabel(seg)}</button
					>
				{/if}
			{/each}
			{#if onpin}
				<button
					type="button"
					class="ml-auto shrink-0 px-1 text-muted-foreground hover:text-foreground"
					title="Unpin"
					aria-label="Unpin"
					onclick={() => onpin([])}>×</button
				>
			{/if}
		</div>
	{/if}

	{#if !target.found}
		<div class="flex h-row items-center text-muted-foreground">absent at this step</div>
	{:else if changes}
		{#if changes.length === 0}
			<div class="flex h-row items-center text-muted-foreground">unchanged</div>
		{:else}
			<div class="grid grid-cols-[fit-content(50%)_minmax(0,1fr)] gap-x-4">
				{#each changes as c, i (i)}
					{@const full = [...pin, ...c.path]}
					{@const label = c.path.length ? formatPath(c.path) : pin.length ? segmentLabel(pin[pin.length - 1]) : root}
					<div
						class="group col-span-2 grid h-row grid-cols-subgrid items-center hover:bg-muted/60"
						role="presentation"
						onclick={(e) => e.altKey && onpin?.(full)}
						ondblclick={() => copyPath(formatPath(full, root))}
					>
						<span class="truncate text-muted-foreground" title={formatPath(full, root)}>{label}</span>
						<span class="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
							{#if c.kind === "removed"}
								<span class="truncate text-muted-foreground line-through">{preview(c.before)}</span>
							{:else if c.kind === "added"}
								<span class="truncate text-ok">{preview(c.after)}</span>
							{:else}
								<span class="max-w-[45%] shrink-0 truncate text-muted-foreground">{preview(c.before)}</span>
								<span class="shrink-0 text-muted-foreground">→</span>
								<span class="truncate text-foreground">{preview(c.after)}</span>
							{/if}
							{#if onpin && c.kind !== "removed"}
								<button
									type="button"
									class="invisible ml-auto shrink-0 px-1 text-muted-foreground group-hover:visible hover:text-foreground"
									title="Follow this value across steps"
									onclick={() => onpin(full)}>pin</button
								>
							{/if}
						</span>
					</div>
				{/each}
			</div>
		{/if}
	{:else}
		<JsonNode
			name={null}
			value={target.value}
			depth={0}
			{expandDepth}
			path={pin}
			{root}
			last
			oncopypath={copyPath}
			{onpin}
		/>
	{/if}

	{#if toast}
		<div
			class={cn(
				"absolute top-0 right-0 rounded-sm bg-selection px-1.5",
				toast.ok ? "text-foreground" : "text-fail"
			)}
		>
			{toast.text}
		</div>
	{/if}
</div>

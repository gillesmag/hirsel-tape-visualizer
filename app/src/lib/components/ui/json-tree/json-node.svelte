<script lang="ts">
	import JsonNode from "./json-node.svelte";
	import { formatPath, type Path } from "./diff.js";

	type Props = {
		name: string | number | null;
		value: unknown;
		depth: number;
		expandDepth: number;
		/** Segments from the tree's root to this node. */
		path: Path;
		/** Name of the root in copied paths. */
		root: string;
		last: boolean;
		oncopypath?: (path: string) => void;
		onpin?: (path: Path) => void;
	};

	let { name, value, depth, expandDepth, path, root, last, oncopypath, onpin }: Props = $props();

	const isArray = $derived(Array.isArray(value));
	const isObject = $derived(value !== null && typeof value === "object");
	const entries = $derived(
		isObject ? Object.entries(value as Record<string, unknown>) : ([] as [string, unknown][])
	);
	// svelte-ignore state_referenced_locally
	let open = $state(depth < expandDepth);

	const copy = () => oncopypath?.(formatPath(path, root));

	function scalarClass(v: unknown): string {
		if (v === null || v === undefined) return "text-muted-foreground";
		if (typeof v === "string") return "text-foreground";
		return "text-info";
	}

	function scalar(v: unknown): string {
		if (v === undefined) return "undefined";
		return JSON.stringify(v);
	}
</script>

{#snippet pin()}
	{#if onpin}
		<button
			type="button"
			class="invisible ml-auto shrink-0 px-1 text-muted-foreground group-hover:visible hover:text-foreground"
			title="Follow this value across steps (alt-click a row)"
			onclick={() => onpin(path)}>pin</button
		>
	{/if}
{/snippet}

<div style:padding-left="{depth ? 1 : 0}rem">
	{#if isObject}
		<div class="group flex w-full items-start hover:bg-muted/60">
			<button
				type="button"
				class="flex min-w-0 flex-1 items-center text-left"
				onclick={(e) => (e.altKey && onpin ? onpin(path) : (open = !open))}
				ondblclick={copy}
			>
				<span class="w-3 shrink-0 text-[0.65em] text-muted-foreground">{open ? "▼" : "▶"}</span>
				{#if name !== null}<span class="text-muted-foreground">{name}:&nbsp;</span>{/if}
				<span class="text-muted-foreground">{isArray ? "[" : "{"}</span>
				{#if !open}
					<span class="px-1 text-muted-foreground">
						{entries.length}
						{isArray ? (entries.length === 1 ? "item" : "items") : entries.length === 1 ? "key" : "keys"}
					</span>
					<span class="text-muted-foreground">{isArray ? "]" : "}"}{last ? "" : ","}</span>
				{/if}
			</button>
			{@render pin()}
		</div>
		{#if open}
			{#each entries as [k, v], i (k)}
				<JsonNode
					name={isArray ? null : k}
					value={v}
					depth={depth + 1}
					{expandDepth}
					path={[...path, isArray ? i : k]}
					{root}
					last={i === entries.length - 1}
					{oncopypath}
					{onpin}
				/>
			{/each}
			<div class="pl-3 text-muted-foreground">{isArray ? "]" : "}"}{last ? "" : ","}</div>
		{/if}
	{:else}
		<div
			class="group flex items-start pl-3 hover:bg-muted/60"
			role="presentation"
			onclick={(e) => e.altKey && onpin?.(path)}
			ondblclick={copy}
		>
			{#if name !== null}<span class="shrink-0 text-muted-foreground">{name}:&nbsp;</span>{/if}
			<span class="min-w-0 break-all whitespace-pre-wrap {scalarClass(value)}">{scalar(value)}</span><span
				class="text-muted-foreground">{last ? "" : ","}</span
			>
			{@render pin()}
		</div>
	{/if}
</div>

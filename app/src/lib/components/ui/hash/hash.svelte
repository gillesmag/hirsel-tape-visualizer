<script lang="ts">
	import { cn } from "$lib/utils.js";
	import { shortHash } from "$lib/format.js";
	import type { HTMLAttributes } from "svelte/elements";

	type Props = HTMLAttributes<HTMLButtonElement> & {
		/** The full digest, with or without an `algo:` prefix. */
		value: string;
		head?: number;
		tail?: number;
		/** Show the full value instead of the short form. */
		full?: boolean;
	};

	let { value, head = 6, tail = 4, full = false, class: className, ...rest }: Props = $props();
	let copied = $state(false);

	async function copy() {
		await navigator.clipboard?.writeText(value);
		copied = true;
		setTimeout(() => (copied = false), 900);
	}
</script>

<button
	type="button"
	title={value}
	onclick={copy}
	data-slot="hash"
	class={cn(
		"rounded-sm font-mono text-[0.95em] whitespace-nowrap transition-colors hover:text-foreground",
		copied ? "bg-selection text-foreground" : "text-muted-foreground",
		className
	)}
	{...rest}
>
	{full ? value : shortHash(value, head, tail)}
</button>

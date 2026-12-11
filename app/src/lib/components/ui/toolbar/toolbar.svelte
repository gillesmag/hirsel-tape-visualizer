<script lang="ts">
	import { cn } from "#lib/utils.js";
	import type { HTMLAttributes } from "svelte/elements";

	let { class: className, children, ...rest }: HTMLAttributes<HTMLDivElement> = $props();
</script>

<div
	role="toolbar"
	data-slot="toolbar"
	class={cn("flex h-ctl-lg shrink-0 items-center gap-gap border-b border-line px-pad", className)}
	{...rest}
>
	{@render children?.()}
</div>

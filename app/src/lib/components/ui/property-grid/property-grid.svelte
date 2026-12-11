<script lang="ts">
	import { cn } from "#lib/utils.js";
	import type { HTMLAttributes } from "svelte/elements";

	let { class: className, children, ...rest }: HTMLAttributes<HTMLDListElement> = $props();
</script>

<dl
	data-slot="property-grid"
	class={cn("grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-px", className)}
	{...rest}
>
	{@render children?.()}
</dl>

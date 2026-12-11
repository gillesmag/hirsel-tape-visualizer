<script lang="ts">
	import { cn } from "#lib/utils.js";
	let { class: className }: { class?: string } = $props();
</script>

<div role="separator" aria-orientation="vertical" class={cn("mx-1 h-3.5 w-px bg-line-strong", className)}></div>

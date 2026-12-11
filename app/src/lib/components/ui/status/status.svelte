<script lang="ts" module>
	import { tv, type VariantProps } from "tailwind-variants";

	export const statusVariants = tv({
		base: "inline-flex items-center gap-1.5 whitespace-nowrap",
		variants: {
			tone: {
				neutral: "text-foreground",
				muted: "text-muted-foreground",
				ok: "text-ok",
				warn: "text-warn",
				fail: "text-fail",
				info: "text-info",
			},
		},
		defaultVariants: { tone: "neutral" },
	});

	export type StatusTone = NonNullable<VariantProps<typeof statusVariants>["tone"]>;
</script>

<script lang="ts">
	import { cn } from "$lib/utils.js";
	import type { HTMLAttributes } from "svelte/elements";

	type Props = HTMLAttributes<HTMLSpanElement> & {
		tone?: StatusTone;
		/** Draw a small dot before the word. */
		dot?: boolean;
	};

	let { tone = "neutral", dot = false, class: className, children, ...rest }: Props = $props();
</script>

<span data-slot="status" class={cn(statusVariants({ tone }), className)} {...rest}>
	{#if dot}<span class="size-1.5 shrink-0 rounded-full bg-current"></span>{/if}
	{@render children?.()}
</span>

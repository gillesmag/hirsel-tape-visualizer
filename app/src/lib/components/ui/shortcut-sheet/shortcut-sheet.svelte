<script lang="ts">
	// Every key and gesture a tool answers to, by where it works, in a dialog. Bind `open`
	// to a `?` key with the keys hook.
	import * as Dialog from "#lib/components/ui/dialog/index.js";
	import type { ShortcutGroup } from "./types.js";

	type Props = {
		groups: ShortcutGroup[];
		open?: boolean;
		title?: string;
		/** A line under the title, e.g. where a group of keys works. */
		description?: string;
	};
	let { groups, open = $bindable(false), title = "Keyboard and mouse", description }: Props = $props();
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			{#if description}<Dialog.Description>{description}</Dialog.Description>{/if}
		</Dialog.Header>
		<div class="grid max-h-[70vh] grid-cols-1 gap-x-8 gap-y-4 overflow-y-auto sm:grid-cols-2">
			{#each groups as g (g.title)}
				<section>
					<h3 class="caption mb-1">{g.title}</h3>
					<dl class="grid grid-cols-[minmax(0,auto)_1fr] gap-x-3 gap-y-1">
						{#each g.items as [k, what] (k)}
							<dt><kbd class="rounded-sm border border-line px-1 font-mono whitespace-nowrap text-foreground">{k}</kbd></dt>
							<dd class="text-muted-foreground">{what}</dd>
						{/each}
					</dl>
				</section>
			{/each}
		</div>
	</Dialog.Content>
</Dialog.Root>

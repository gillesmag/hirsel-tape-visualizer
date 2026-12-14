<script lang="ts">
	// Every key and gesture the debugger answers to, by where it works. `?` opens it.
	import { ShortcutSheet, type ShortcutGroup } from "#lib/components/ui/shortcut-sheet/index.js";

	let { open = $bindable(false) }: { open?: boolean } = $props();

	const GROUPS: ShortcutGroup[] = [
		{
			title: "Frames",
			items: [
				["j / ↓", "next frame"],
				["k / ↑", "previous frame"],
				["b", "inspect the frame's block"],
				["esc", "back to the frame; clear the block filter"],
			],
		},
		{
			title: "Views and search",
			items: [
				["v", "next view: frames, sequence, schedule, trace"],
				["/", "find"],
				["enter / shift+enter", "next / previous match"],
				["?", "this list"],
			],
		},
		{
			title: "Layout",
			items: [
				["[", "show or hide the left sidebar (streams, blocks)"],
				["]", "show or hide the inspector"],
				["\\", "show or hide the source pane"],
				["f", "hide all three, or bring them back"],
			],
		},
		{
			title: "Trace · zoom",
			items: [
				["W / S", "zoom in / out at the pointer"],
				["ctrl/⌘ + wheel", "zoom at the pointer (or pinch)"],
				["double-click a slice", "fit the slice"],
				["0", "whole run"],
			],
		},
		{
			title: "Trace · move",
			items: [
				["A / D", "pan left / right"],
				["End", "to the end of the run; a live tape's window then follows the end"],
				["drag, sideways scroll", "pan"],
				["wheel", "scroll through the tracks"],
				["drag on the overview", "pick a window; drag the brush to move it"],
				["click on the overview", "centre the window there"],
			],
		},
		{
			title: "Trace · select",
			items: [
				["click a slice", "select it: inspector, frame and source follow"],
				["click a track name", "select the task's span"],
				["hover", "a slice's name, duration and attributes"],
			],
		},
		{
			title: "Source",
			items: [["click a line", "step to the next frame made on that line"]],
		},
	];
</script>

<ShortcutSheet groups={GROUPS} bind:open description="W/A/S/D and 0 work while the pointer is over the trace tracks." />

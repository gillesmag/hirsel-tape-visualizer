<script lang="ts">
	import { PropertyGrid, Property } from "$lib/components/ui/property-grid/index.js";
	import { formatDuration, type Span } from "$lib/trace.js";

	type Props = { span: Span; clocked: boolean };
	let { span, clocked }: Props = $props();

	const HELP: Record<Span["kind"], string> = {
		unit: "a unit: one stream of the tape, from its first frame to its END",
		task: "a task's lifetime, named after the function its first own-package call sits in",
		call: "a library call: consecutive frames whose innermost site is in this function",
		host: "a provider operation: an OP, or an ISSUE with its DONE",
		wait: "the task parked: from its WAIT to the WAKE or TURN that resumed it",
	};
</script>

<div class="flex flex-col gap-3 border-b border-line p-3">
	<div class="flex items-baseline gap-2">
		<span class="font-mono text-[10px] text-muted-foreground uppercase">{span.kind} span</span>
		<span class="truncate font-mono text-[13px]">{span.name}</span>
	</div>
	<p class="text-muted-foreground">{HELP[span.kind]}</p>
	<PropertyGrid>
		<Property label="span id" value={span.id} mono />
		{#if span.parent}<Property label="parent" value={span.parent} mono />{/if}
		<Property label="frames" value={`@${span.first} .. @${span.last}`} mono />
		<Property label="duration" value={formatDuration(span.t1 - span.t0, clocked)} mono />
		<Property label="start" value={formatDuration(span.t0, clocked)} mono />
		{#if span.site}<Property label="source" value={`${span.site.path}:${span.site.line}`} mono />{/if}
		{#each span.attrs as [k, v] (k)}
			<Property label={k} value={v} mono />
		{/each}
	</PropertyGrid>
</div>

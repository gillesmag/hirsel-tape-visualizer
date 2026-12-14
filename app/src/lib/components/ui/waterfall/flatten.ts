import type { WaterfallSpan } from "./types.js";

/** Depth-first rows, skipping the children of collapsed spans. */
export function flatten(roots: WaterfallSpan[], collapsed: Set<string>): { span: WaterfallSpan; depth: number }[] {
	const out: { span: WaterfallSpan; depth: number }[] = [];
	const walk = (s: WaterfallSpan, depth: number) => {
		out.push({ span: s, depth });
		if (!collapsed.has(s.id)) for (const c of s.children) walk(c, depth + 1);
	};
	roots.forEach((r) => walk(r, 0));
	return out;
}

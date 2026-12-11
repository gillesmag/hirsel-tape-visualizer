// Structural diff of two JSON values, reported at the deepest point that differs.
// A key or element present on one side only is one change carrying its whole value.
// Arrays whose elements all carry a unique `id`, `_id` or `name` are matched by that
// field (no move detection), otherwise by index.

export type PathSegment = string | number;
export type Path = PathSegment[];

export type Change = {
	path: Path;
	kind: "added" | "removed" | "changed";
	before?: unknown;
	after?: unknown;
};

type Obj = Record<string, unknown>;

const hasOwn = (o: object, k: PropertyKey) => Object.prototype.hasOwnProperty.call(o, k);
const isObject = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

export function diffJson(before: unknown, after: unknown): Change[] {
	const out: Change[] = [];
	walk(before, after, [], out);
	return out;
}

function walk(a: unknown, b: unknown, path: Path, out: Change[]): void {
	if (Object.is(a, b)) return;
	if (Array.isArray(a) && Array.isArray(b)) return diffArray(a, b, path, out);
	if (isObject(a) && isObject(b)) {
		for (const k in a) {
			if (!hasOwn(a, k)) continue;
			if (hasOwn(b, k)) walk(a[k], b[k], [...path, k], out);
			else out.push({ path: [...path, k], kind: "removed", before: a[k] });
		}
		for (const k in b) {
			if (hasOwn(b, k) && !hasOwn(a, k)) out.push({ path: [...path, k], kind: "added", after: b[k] });
		}
		return;
	}
	out.push({ path, kind: "changed", before: a, after: b });
}

const KEY_FIELDS = ["id", "_id", "name"] as const;

/** The field every element of both arrays carries as a unique string or number, if any. */
function keyField(a: unknown[], b: unknown[]): string | null {
	if (a.length === 0 && b.length === 0) return null;
	for (const field of KEY_FIELDS) {
		if (uniqueKeys(a, field) && uniqueKeys(b, field)) return field;
	}
	return null;
}

function uniqueKeys(xs: unknown[], field: string): boolean {
	const seen = new Set<string>();
	for (const x of xs) {
		if (!isObject(x) || !hasOwn(x, field)) return false;
		const k = keyOf(x[field]);
		if (k === null || seen.has(k)) return false;
		seen.add(k);
	}
	return true;
}

function keyOf(v: unknown): string | null {
	if (typeof v === "string") return `s:${v}`;
	if (typeof v === "number") return `n:${v}`;
	return null;
}

function diffArray(a: unknown[], b: unknown[], path: Path, out: Change[]): void {
	const field = keyField(a, b);
	if (field === null) {
		const shared = Math.min(a.length, b.length);
		for (let i = 0; i < shared; i++) walk(a[i], b[i], [...path, i], out);
		for (let i = shared; i < a.length; i++) out.push({ path: [...path, i], kind: "removed", before: a[i] });
		for (let i = shared; i < b.length; i++) out.push({ path: [...path, i], kind: "added", after: b[i] });
		return;
	}
	// Matched and added elements are addressed by their index in `after`, removed ones by their index in `before`.
	const afterIndex = new Map<string, number>();
	b.forEach((x, i) => afterIndex.set(keyOf((x as Obj)[field])!, i));
	const matched = new Set<string>();
	a.forEach((x, i) => {
		const k = keyOf((x as Obj)[field])!;
		const j = afterIndex.get(k);
		if (j === undefined) out.push({ path: [...path, i], kind: "removed", before: x });
		else {
			matched.add(k);
			walk(x, b[j], [...path, j], out);
		}
	});
	b.forEach((x, j) => {
		if (!matched.has(keyOf((x as Obj)[field])!)) out.push({ path: [...path, j], kind: "added", after: x });
	});
}

/** The value at `path`, or `found: false` when any segment is missing. */
export function getPath(value: unknown, path: Path): { found: boolean; value?: unknown } {
	let cur = value;
	for (const seg of path) {
		if (Array.isArray(cur)) {
			const i = typeof seg === "number" ? seg : /^\d+$/.test(seg) ? Number(seg) : -1;
			if (!Number.isInteger(i) || i < 0 || i >= cur.length) return { found: false };
			cur = cur[i];
		} else if (isObject(cur) && hasOwn(cur, String(seg))) {
			cur = cur[String(seg)];
		} else {
			return { found: false };
		}
	}
	return { found: true, value: cur };
}

const IDENT = /^[A-Za-z_$][\w$]*$/;

/** `config.rounds`, `items[2].name`, `meta["a b"]`; with `root`, `$.config.rounds`. */
export function formatPath(path: Path, root = ""): string {
	let s = root;
	for (const seg of path) {
		if (typeof seg === "number") s += `[${seg}]`;
		else if (IDENT.test(seg)) s += s ? `.${seg}` : seg;
		else s += `[${JSON.stringify(seg)}]`;
	}
	return s;
}

/** Compact one-line rendering of a value, cut to `max` characters as head…tail. */
export function preview(value: unknown, max = 60): string {
	let s: string;
	if (value === undefined) s = "undefined";
	else {
		try {
			s = JSON.stringify(value) ?? String(value);
		} catch {
			s = String(value);
		}
	}
	if (s.length <= max) return s;
	const head = Math.ceil((max - 1) * 0.6);
	const tail = max - 1 - head;
	return `${s.slice(0, head)}…${s.slice(s.length - tail)}`;
}

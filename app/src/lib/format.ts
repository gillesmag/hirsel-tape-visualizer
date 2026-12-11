// Formatters for dense tools. Each returns a short string meant for a narrow column.

/** `sha256:6939f2fc…580c` → `6939f2…580c`. Keeps `head` and `tail` hex chars. */
export function shortHash(hash: string, head = 6, tail = 4): string {
	const hex = hash.includes(":") ? hash.slice(hash.indexOf(":") + 1) : hash;
	if (hex.length <= head + tail + 1) return hex;
	return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

/** 1536 → `1.5 KB`. */
export function bytes(n: number): string {
	if (n < 1024) return `${n} B`;
	const units = ["KB", "MB", "GB", "TB"];
	let v = n / 1024;
	let i = 0;
	while (v >= 1024 && i < units.length - 1) {
		v /= 1024;
		i++;
	}
	return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/** Milliseconds as the shortest readable duration: `12 ms`, `1.4 s`, `3 m 20 s`. */
export function ms(n: number): string {
	if (n < 1000) return `${n} ms`;
	if (n < 60_000) return `${(n / 1000).toFixed(n < 10_000 ? 2 : 1)} s`;
	const m = Math.floor(n / 60_000);
	const s = Math.round((n % 60_000) / 1000);
	return s ? `${m} m ${s} s` : `${m} m`;
}

/** A fixed-point milli value (1000 = 1) as a number with up to `digits` decimals. */
export function milli(n: number, digits = 3): string {
	return num(n / 1000, digits);
}

/** Grouped number with at most `digits` decimals and no trailing zeros. */
export function num(n: number, digits = 2): string {
	return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

/** Signed difference: `+3`, `−1.2`, `0`. */
export function delta(n: number, digits = 2): string {
	if (n === 0) return "0";
	return `${n > 0 ? "+" : "−"}${num(Math.abs(n), digits)}`;
}

/** Wall clock time of a ms timestamp, `14:03:22.418`. */
export function clock(tsMs: number): string {
	const d = new Date(tsMs);
	const p = (v: number, w = 2) => String(v).padStart(w, "0");
	return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

/** Parse JSON, returning the text unchanged when it is not JSON. */
export function tryJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

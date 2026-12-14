/** One section of the sheet: a title and its bindings, each a key (or gesture) and what it does. */
export type ShortcutGroup = { title: string; items: [keys: string, action: string][] };

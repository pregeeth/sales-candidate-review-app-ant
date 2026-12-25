/** Markup that is already safe to print. Everything else is escaped by `html`. */
export class Safe {
  readonly value: string;
  constructor(value: string) { this.value = value; }
  toString() { return this.value; }
}
type Part = Safe | string | number | false | null | undefined | Part[];

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const render = (p: Part): string =>
  Array.isArray(p) ? p.map(render).join("")
  : p instanceof Safe ? p.value
  : p === false || p == null ? ""
  : escape(String(p));

export const html = (strings: TemplateStringsArray, ...parts: Part[]) =>
  new Safe(strings.reduce((out, s, i) => out + render(parts[i - 1]) + s));

export const time = (iso: string) =>
  html`<time datetime="${iso}">${new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</time>`;

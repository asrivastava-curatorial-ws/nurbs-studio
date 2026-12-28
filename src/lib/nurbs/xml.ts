/** A small reader of XML, for the files that are written in it: enough for them, and the same with or without a browser. */
export interface XmlNode {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: readonly XmlNode[];
  /** The words straight inside it. */
  readonly text: string;
}
const plain = (s: string): string =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

export function parseXml(source: string): XmlNode {
  interface Open {
    name: string;
    attrs: Record<string, string>;
    children: XmlNode[];
    text: string;
  }
  const root: Open = { name: '', attrs: {}, children: [], text: '' };
  const stack: Open[] = [root];
  const tag = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<(\/?)([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  let from = 0;
  for (let m = tag.exec(source); m; m = tag.exec(source)) {
    const here = stack[stack.length - 1] as Open;
    here.text += plain(source.slice(from, m.index));
    from = tag.lastIndex;
    if (m[1] !== undefined) here.text += m[1];
    if (!m[3]) continue;
    // Names keep only what follows their prefix.
    const name = m[3].replace(/^.*:/, '');
    if (m[2]) {
      const done = stack.length > 1 ? (stack.pop() as Open) : null;
      if (!done || done.name !== name) throw new Error(`The XML of this file is broken near </${m[3]}>.`);
      (stack[stack.length - 1] as Open).children.push(done);
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (m[4] ?? '').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1] as string] = plain(a[2] ?? a[3] ?? '');
    const node: Open = { name, attrs, children: [], text: '' };
    if (m[5]) (stack[stack.length - 1] as Open).children.push(node);
    else stack.push(node);
  }
  if (stack.length > 1) throw new Error(`The XML of this file ends inside <${(stack[stack.length - 1] as Open).name}>.`);
  const first = root.children[0];
  if (!first) throw new Error('This file holds no XML.');
  return first;
}
export const kids = (n: XmlNode | undefined, name: string): XmlNode[] => n?.children.filter((c) => c.name === name) ?? [];
export const kid = (n: XmlNode | undefined, ...path: string[]): XmlNode | undefined => path.reduce<XmlNode | undefined>((at, name) => at?.children.find((c) => c.name === name), n);
/** Every node of a name, however deep. */
export function find(n: XmlNode, name: string): XmlNode[] {
  return n.children.flatMap((c) => [...(c.name === name ? [c] : []), ...find(c, name)]);
}
export const numbers = (s: string | undefined): number[] =>
  (s ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
export const escaped = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

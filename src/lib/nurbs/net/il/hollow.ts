/**
 * Windows, menus, canvases and drawing: plugins name them, and here there are none.  What a
 * plugin does with them is taken note of where it matters (the entries of a component's menu)
 * and otherwise goes nowhere: it is asked for nothing and stops nothing.
 */
import { decodePng, encodePng, pictureSize, toBase64 } from '../../png';
import { neededBytes, putBytes } from '../disk';
import { Color, now, type Seen } from '../geometry';
import { MemoryStream } from '../more';
import { fail, type HostType, List, makeEnum, Net, NetEnum, text } from '../runtime';
import { Hollow } from './soft';
import { Picture } from './system';
import type { MadeDelegate } from './vm';

type Fn = (...a: unknown[]) => unknown;

/** An entry of a menu, with those under it. */
export class MenuItem extends Net {
  Text: string;
  Checked: unknown = false;
  Enabled: unknown = true;
  Visible: unknown = true;
  CheckOnClick: unknown = false;
  Tag: unknown = null;
  Name: unknown = '';
  ToolTipText: unknown = '';
  Image: unknown = null;
  Font: unknown = null;
  readonly DropDownItems = new Menu();
  $events: Map<string, unknown[]> = new Map();
  constructor(
    override readonly $n: string,
    label: unknown = '',
    click: unknown = null,
  ) {
    super();
    this.Text = text(label);
    if (typeof click === 'function') this.$events.set('Click', [click]);
  }
  get DropDown(): Menu {
    return this.DropDownItems;
  }
  get HasDropDownItems(): boolean {
    return this.DropDownItems.Count > 0;
  }
  get Items(): Menu {
    return this.DropDownItems;
  }
  /** As if something had been written into it, and Enter pressed. */
  Write(s: string): void {
    this.Text = s;
    for (const f of this.$events.get('TextChanged') ?? []) (f as Fn)(this, s);
    for (const f of this.$events.get('KeyDown') ?? [])
      (f as Fn)(this, Object.assign(new Hollow('KeyEventArgs'), { KeyCode: new NetEnum('Keys', 'Enter', 13), KeyData: new NetEnum('Keys', 'Enter', 13), KeyValue: 13, Handled: false }));
  }
  /** As if it had been clicked. */
  PerformClick(): void {
    if (this.CheckOnClick === true) this.Checked = this.Checked !== true;
    for (const f of this.$events.get('Click') ?? []) (f as Fn)(this, new Hollow('EventArgs'));
  }
  Dispose(): void {
    // Nothing is held.
  }
}
/** A menu: its entries one after another. */
export class Menu extends List {
  constructor() {
    super([]);
  }
  override get $n(): string {
    return 'ToolStripItemCollection';
  }
  get Items(): Menu {
    return this;
  }
  override Add(v: unknown, image?: unknown, click?: unknown): MenuItem {
    const item = v instanceof MenuItem ? v : new MenuItem('ToolStripMenuItem', v, click ?? (typeof image === 'function' ? image : null));
    this.$a.push(item);
    return item;
  }
  override AddRange(v: unknown): void {
    for (const x of v as unknown[]) this.Add(x);
  }
  Dispose(): void {
    // Nothing is held.
  }
}
/** Entries Grasshopper's own helpers add: Menu_AppendItem(menu, "text", clicked, enabled, checked). */
export const appendItem: Fn = (menu, label, ...a) => {
  const item = new MenuItem(
    'ToolStripMenuItem',
    label,
    a.find((x) => typeof x === 'function'),
  );
  const flags = a.filter((x) => typeof x === 'boolean');
  if (flags.length) item.Enabled = flags[0];
  if (flags.length > 1) item.Checked = flags[1];
  item.Tag = a.find((x) => x !== null && typeof x === 'object' && !(x instanceof Picture)) ?? null;
  const into = menu instanceof MenuItem ? menu.DropDownItems : menu;
  if (into instanceof Menu) into.Add(item);
  return item;
};
export const appendSeparator: Fn = (menu) => {
  const item = new MenuItem('ToolStripSeparator');
  if (menu instanceof Menu) menu.Add(item);
  return item;
};
/** A box in the menu to write in: what is written is told by its two functions. */
export const appendText: Fn = (menu, value, keyed, changed) => {
  const item = new MenuItem('ToolStripTextBox', value);
  item.$events.set('KeyDown', typeof keyed === 'function' ? [keyed] : []);
  item.$events.set('TextChanged', typeof changed === 'function' ? [changed] : []);
  if (menu instanceof Menu) menu.Add(item);
  return item;
};

/** A place or a size on the screen, and a rectangle: numbers that code reckons with even where nothing is drawn. */
export class Spot extends Net {
  constructor(
    override readonly $n: string,
    public X = 0,
    public Y = 0,
    public Width = 0,
    public Height = 0,
  ) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  override $copy(): Spot {
    return new Spot(this.$n, this.X, this.Y, this.Width, this.Height);
  }
  override $eq(o: unknown): boolean {
    return o instanceof Spot && o.X === this.X && o.Y === this.Y && o.Width === this.Width && o.Height === this.Height;
  }
  get Left(): number {
    return this.X;
  }
  get Top(): number {
    return this.Y;
  }
  get Right(): number {
    return this.X + this.Width;
  }
  get Bottom(): number {
    return this.Y + this.Height;
  }
  get IsEmpty(): boolean {
    return !this.X && !this.Y && !this.Width && !this.Height;
  }
  get Location(): Spot {
    return new Spot('PointF', this.X, this.Y);
  }
  set Location(p: Spot) {
    [this.X, this.Y] = [p.X, p.Y];
  }
  get Size(): Spot {
    return new Spot('SizeF', 0, 0, this.Width, this.Height);
  }
  set Size(p: Spot) {
    [this.Width, this.Height] = [p.Width, p.Height];
  }
  Contains(p: unknown, y?: unknown): boolean {
    const [a, b] = p instanceof Spot ? [p.X, p.Y] : [Number(p), Number(y)];
    return a >= this.X && a < this.Right && b >= this.Y && b < this.Bottom;
  }
  Inflate(x: unknown, y: unknown): void {
    this.X -= Number(x);
    this.Y -= Number(y);
    this.Width += 2 * Number(x);
    this.Height += 2 * Number(y);
  }
  Offset(x: unknown, y?: unknown): void {
    this.X += x instanceof Spot ? x.X : Number(x);
    this.Y += x instanceof Spot ? x.Y : Number(y);
  }
  override ToString(): string {
    return `{X=${this.X},Y=${this.Y},Width=${this.Width},Height=${this.Height}}`;
  }
}
const spots = (name: string, short: string, make: (a: number[], b: unknown[]) => Spot): HostType => ({
  name,
  is: (v) => v instanceof Spot && v.$n === short,
  zero: () => new Spot(short),
  make: (a) => make(a.map(Number), a),
  from: (v) => (v instanceof Spot ? new Spot(short, v.X, v.Y, v.Width, v.Height) : undefined),
  own: {
    Empty: new Spot(short),
    Round: (v: unknown) => {
      const s = v as Spot;
      return new Spot(short, Math.round(s.X), Math.round(s.Y), Math.round(s.Width), Math.round(s.Height));
    },
    Inflate: (v: unknown, x: unknown, y: unknown) => {
      const s = (v as Spot).$copy();
      s.Inflate(x, y);
      return s;
    },
    Union: (a: unknown, b: unknown) => {
      const [p, q] = [a as Spot, b as Spot];
      const [x, y] = [Math.min(p.X, q.X), Math.min(p.Y, q.Y)];
      return new Spot(short, x, y, Math.max(p.Right, q.Right) - x, Math.max(p.Bottom, q.Bottom) - y);
    },
    Add: (a: unknown, b: unknown) => new Spot(short, (a as Spot).X + ((b as Spot).X || (b as Spot).Width), (a as Spot).Y + ((b as Spot).Y || (b as Spot).Height)),
    Subtract: (a: unknown, b: unknown) => new Spot(short, (a as Spot).X - ((b as Spot).X || (b as Spot).Width), (a as Spot).Y - ((b as Spot).Y || (b as Spot).Height)),
    FromLTRB: (a: unknown, b: unknown, c: unknown, d: unknown) => new Spot(short, Number(a), Number(b), Number(c) - Number(a), Number(d) - Number(b)),
  },
});
const rect =
  (short: string) =>
  (n: number[], b: unknown[]): Spot =>
    b[0] instanceof Spot ? new Spot(short, b[0].X, b[0].Y, (b[1] as Spot).Width, (b[1] as Spot).Height) : new Spot(short, n[0], n[1], n[2], n[3]);

interface Dots {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array | Uint8ClampedArray;
}
/** A picture as its points of colour: made blank, or read from its file when it is first looked into. */
export class Canvas extends Picture {
  private readonly how = new Map<string, Seen>();
  constructor(
    bytes: Uint8Array,
    private readonly blank: Dots | null = null,
  ) {
    super(bytes);
  }
  static of(width: number, height: number): Canvas {
    if (!(width > 0 && height > 0 && width * height <= 64_000_000)) fail('ArgumentException', 'Parameter is not valid.');
    return new Canvas(new Uint8Array(), { width: Math.round(width), height: Math.round(height), rgba: new Uint8Array(4 * Math.round(width) * Math.round(height)) });
  }
  $dots(): Dots {
    if (this.blank) return this.blank;
    const { bytes } = this;
    return now().kept(this.how, 'dots', () => {
      if (bytes[0] === 0x89) return decodePng(bytes);
      const read = now().ctx.picture;
      const kind = pictureSize(bytes)?.mime;
      if (!read || !kind) return fail('ArgumentException', 'Parameter is not valid: this is no picture that can be read here.') as never;
      return now().later(() => read(`data:${kind};base64,${toBase64(bytes)}`));
    });
  }
  override get Width(): number {
    return this.blank?.width ?? pictureSize(this.bytes)?.width ?? this.$dots().width;
  }
  override get Height(): number {
    return this.blank?.height ?? pictureSize(this.bytes)?.height ?? this.$dots().height;
  }
  get Size(): Spot {
    return new Spot('Size', 0, 0, this.Width, this.Height);
  }
  private at(x: unknown, y: unknown): [Dots, number] {
    const d = this.$dots();
    const [i, j] = [Math.trunc(Number(x)), Math.trunc(Number(y))];
    if (!(i >= 0 && j >= 0 && i < d.width && j < d.height)) fail('ArgumentOutOfRangeException', 'That point is outside the picture.');
    return [d, 4 * (j * d.width + i)];
  }
  GetPixel(x: unknown, y: unknown): Color {
    const [{ rgba }, k] = this.at(x, y);
    return new Color(rgba[k + 3] as number, rgba[k] as number, rgba[k + 1] as number, rgba[k + 2] as number);
  }
  SetPixel(x: unknown, y: unknown, c: unknown): void {
    const [{ rgba }, k] = this.at(x, y);
    const v = c as Color;
    rgba.set([Number(v.R), Number(v.G), Number(v.B), Number(v.A)], k);
  }
  /** The same in another size, each point the nearest one of this. */
  $sized(width: number, height: number): Canvas {
    const d = this.$dots();
    const out = Canvas.of(width, height);
    const to = out.$dots();
    for (let j = 0; j < to.height; j++)
      for (let i = 0; i < to.width; i++) {
        const k = 4 * (Math.floor((j * d.height) / to.height) * d.width + Math.floor((i * d.width) / to.width));
        (to.rgba as Uint8Array).set(d.rgba.subarray(k, k + 4), 4 * (j * to.width + i));
      }
    return out;
  }
  GetThumbnailImage(w: unknown, h: unknown): Canvas {
    return this.$sized(Number(w), Number(h));
  }
  override Clone(): Canvas {
    const d = this.$dots();
    return new Canvas(new Uint8Array(), { ...d, rgba: d.rgba.slice() });
  }
  Save(to: unknown, ..._format: unknown[]): void {
    const d = this.$dots();
    const png = encodePng(d.width, d.height, d.rgba instanceof Uint8Array ? d.rgba : new Uint8Array(d.rgba));
    if (to instanceof MemoryStream) to.$put(png);
    else if (!/\.png$/i.test(text(to))) fail('NotSupportedException', 'Pictures are written as PNG here: give the file a name that ends in .png.');
    else putBytes(to, png);
  }
}
const pictureFrom = (a: readonly unknown[]): Picture => {
  const [x, y, z] = a;
  if (typeof x === 'number') return Canvas.of(x, Number(y));
  if (x instanceof MemoryStream) return new Canvas(Uint8Array.from(x.ToArray()));
  if (x instanceof Picture) {
    const c = x instanceof Canvas ? x : new Canvas(x.bytes);
    return y instanceof Spot ? c.$sized(y.Width, y.Height) : typeof y === 'number' ? c.$sized(y, Number(z)) : c;
  }
  if (typeof x === 'string') return new Canvas(neededBytes(x));
  return fail('ArgumentException', 'A picture is made from its size, its bytes or its file.');
};
export const HOLLOW_TYPES: readonly HostType[] = [
  spots('Drawing.Point', 'Point', (n) => new Spot('Point', n[0], n[1])),
  spots('PointF', 'PointF', (n) => new Spot('PointF', n[0], n[1])),
  spots('Size', 'Size', (n) => new Spot('Size', 0, 0, n[0], n[1])),
  spots('SizeF', 'SizeF', (n) => new Spot('SizeF', 0, 0, n[0], n[1])),
  spots('Drawing.Rectangle', 'Rectangle', rect('Rectangle')),
  spots('RectangleF', 'RectangleF', rect('RectangleF')),
  { name: 'Bitmap', is: (v) => v instanceof Picture, make: pictureFrom },
  { name: 'Image', is: (v) => v instanceof Picture, own: { FromStream: (s: unknown) => pictureFrom([s]), FromFile: (p: unknown) => pictureFrom([p]) } },
  { name: 'Icon', is: (v) => v instanceof Picture, make: pictureFrom },
  ...['ToolStripMenuItem', 'ToolStripItem', 'ToolStripDropDownItem', 'ToolStripSeparator', 'ToolStripTextBox', 'ToolStripButton', 'ToolStripComboBox', 'ToolStripLabel', 'GH_MenuTextBox'].map(
    (name): HostType => ({
      name,
      is: (v) => v instanceof MenuItem,
      make: (a) => new MenuItem(name, typeof a[0] === 'string' ? a[0] : '', a.find((x) => typeof x === 'function') as MadeDelegate | undefined),
    }),
  ),
  ...['ToolStripDropDown', 'ContextMenuStrip', 'ToolStripDropDownMenu', 'ToolStripItemCollection', 'ToolStrip'].map(
    (name): HostType => ({ name, is: (v) => v instanceof Menu, make: () => new Menu() }),
  ),
  makeEnum('DialogResult', ['None', 'OK', 'Cancel', 'Abort', 'Retry', 'Ignore', 'Yes', 'No']),
];

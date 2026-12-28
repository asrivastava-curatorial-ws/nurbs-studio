/**
 * Example models, each written as the command lines that build it: small hands-on exhibits to
 * print and play with.  They run from the Examples menu (so every step shows in the command
 * history), they are what the manual's tutorials follow, and the tests build every one of them
 * and check the parts are sound, fit together and can be printed.
 *
 * All sizes are in millimetres.  Clearances suit an ordinary filament printer: 0.2 between
 * parts that turn on each other, 0.05 where a part is pressed onto a rod.
 */

export interface Exhibit {
  readonly id: string;
  readonly title: string;
  /** What it is and what a visitor does with it. */
  readonly about: string;
  /** The parts by name, to print one of each unless a count is given. */
  readonly parts: readonly { readonly name: string; readonly count?: number; readonly note?: string }[];
  readonly lines: readonly string[];
}

const n = (v: number): string => String(Number(v.toFixed(5)));
const pt = (x: number, y: number, z = 0, world = false): string => `${world ? 'w' : ''}${n(x)},${n(y)},${n(z)}`;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/* ------------------------------------------------------------ angle fan -- */

export const FAN = { leaves: 12, step: 30, thickness: 3, gap: 0.2, rod: 5, bore: 5.4, pinRadius: 1.2, pinHeight: 1, pinAt: 6.6, groove: 1.8 };

/**
 * A fan of leaves on a rod.  A pin on top of each leaf rides in a groove under the next, so each
 * leaf can turn 30° on its neighbour and no further: opened, twelve leaves make a full circle,
 * one twelfth at a time.
 */
export function angleFan(): Exhibit {
  const f = FAN;
  const pitch = f.thickness + f.gap;
  // The groove lets the pin travel 30° and a little more for its own width and some play.
  const spare = ((f.pinRadius + 0.1) / f.pinAt) * (180 / Math.PI);
  const [a0, a1] = [90 - f.step - spare, 90 + spare];
  const at = (deg: number) => pt(f.pinAt * Math.cos(rad(deg)), f.pinAt * Math.sin(rad(deg)));
  const lines = [
    'SetView Top',
    '; One leaf: a round hub with an arm, a hole for the rod, a pin on top and a groove underneath.',
    'Circle 0,0,0 9',
    'Rectangle Rounded 7 0,-7,0 62,7,0',
    'CurveBoolean #1 Enter #2 Enter Union Yes',
    `Circle 0,0,0 ${n(f.bore / 2)}`,
    `ExtrudeCrv all Enter ${n(f.thickness)}`,
    'SelCrv',
    'Delete',
    'SetObjectName all Enter blank',
    `Cylinder ${pt(0, f.pinAt, f.thickness - 0.5)} ${n(f.pinRadius)} ${n(f.pinHeight + 0.5)}`,
    'BooleanUnion blank last Enter',
    `Arc Center 0,0,0 ${at(a0)} ${at(a1)}`,
    `Pipe last Enter ${n(f.groove)} ${n(f.groove)}`,
    'BooleanDifference blank Enter last Enter',
    'SelCrv',
    'Delete',
    '; Twelve leaves from it, each with its number cut into the top, turned and raised into place.',
  ];
  for (let k = 1; k <= f.leaves; k++) {
    lines.push(
      'Copy blank Enter InPlace',
      `SetObjectName last Enter leaf-${k}`,
      'SelNone',
      `TextObject ${pt(k < 10 ? 50 : 47, -2.5, f.thickness - 0.6)} ${k} 5 Solids 1`,
      `BooleanDifference leaf-${k} Enter last Enter`,
    );
    if (k > 1) lines.push(`Rotate leaf-${k} Enter 0,0,0 ${n(f.step * (k - 1))}`, `Move leaf-${k} Enter Vertical ${n(pitch * (k - 1))}`);
    lines.push('SelNone');
  }
  const top = pitch * f.leaves;
  lines.push(
    'Delete blank Enter',
    '; The rod, and a cap for each end with a blind hole that the rod is pressed into.',
    `Cylinder ${pt(0, 0, -4.1)} ${n(f.rod / 2)} ${n(top + 8.1)}`,
    'SetObjectName last Enter rod',
    `Cylinder ${pt(0, 0, -6)} 9 5.8`,
    `Cylinder ${pt(0, 0, -4.2)} ${n(f.rod / 2 + 0.05)} 4.1`,
    'BooleanDifference #-2 Enter last Enter',
    'SetObjectName last Enter cap-a',
    `Cylinder ${pt(0, 0, top)} 9 5.8`,
    `Cylinder ${pt(0, 0, top - 0.1)} ${n(f.rod / 2 + 0.05)} 4.1`,
    'BooleanDifference #-2 Enter last Enter',
    'SetObjectName last Enter cap-b',
    '; The top cap has a ring-shaped pocket underneath, for the pin of the last leaf to turn in.',
    `Tube ${pt(0, 0, top - 0.1)} ${n(f.pinAt + 2)} 1.4 ${n(f.pinAt - 2)}`,
    'BooleanDifference cap-b Enter last Enter',
    'ZoomExtentsAll',
  );
  return {
    id: 'angle-fan',
    title: 'Angle fan',
    about: 'Twelve numbered leaves on a rod. Each turns 30° on the one below and stops, so opening the fan counts out a full circle a twelfth at a time.',
    parts: [...Array.from({ length: f.leaves }, (_, i) => ({ name: `leaf-${i + 1}` })), { name: 'rod', note: 'or a 5 mm dowel' }, { name: 'cap-a' }, { name: 'cap-b' }],
    lines,
  };
}

/* --------------------------------------------------------- wheel cipher -- */

export const CIPHER = { radius: 20, thickness: 8, bore: 6.3, letter: 3, raise: 0.6, order: 'JKXTUBDHQCVMWNAGLFRPSZIYEO' };

/**
 * One disc of a wheel cipher, the letters of the alphabet standing proud round its rim in a
 * scrambled order.  A row of such discs on an axle, each scrambled differently, is the cipher
 * Thomas Jefferson described in the 1790s: line up a message, read off any other row.
 */
export function wheelCipher(): Exhibit {
  const c = CIPHER;
  const lines = [
    'SetView Top',
    `Cylinder 0,0,0 ${n(c.radius)} ${n(c.thickness)}`,
    `Cylinder 0,0,-1 ${n(c.bore / 2)} ${n(c.thickness + 2)}`,
    'BooleanDifference #1 Enter #2 Enter',
    'SetObjectName all Enter disc',
    '; Each letter is drawn on a construction plane laid against the rim.',
  ];
  const count = c.order.length;
  const z = (c.thickness - c.letter) / 2;
  [...c.order].forEach((letter, i) => {
    const a = rad((360 * i) / count);
    const o: [number, number, number] = [c.radius * Math.cos(a), c.radius * Math.sin(a), z];
    lines.push(
      `CPlane 3Point ${pt(...o, true)} ${pt(o[0] - Math.sin(a), o[1] + Math.cos(a), o[2], true)} ${pt(o[0], o[1], o[2] + 1, true)}`,
      `TextObject ${pt(-1.23, 0, -c.raise)} ${letter} ${n(c.letter)} Solids ${n(c.raise * 2)}`,
      'SetObjectName last Enter glyph',
    );
  });
  lines.push(
    'CPlane World Top',
    'BooleanUnion disc glyph Enter',
    '; Its number, cut into the face.',
    `TextObject ${pt(-1.6, 11, c.thickness - 0.6)} 1 4 Solids 1`,
    'BooleanDifference disc Enter last Enter',
    'ZoomExtentsAll',
  );
  return {
    id: 'wheel-cipher',
    title: 'Wheel cipher disc',
    about:
      'A disc with the alphabet raised round its rim in a scrambled order. Several on an axle make the wheel cipher described by Thomas Jefferson: set a message along one row and send any other.',
    parts: [{ name: 'disc', note: 'print several, each with its own order of letters (change the order in the macro)' }],
    lines,
  };
}

/* ----------------------------------------------------------- gear board -- */

export const GEARS = { module: 2, a: 20, b: 12, backlash: 0.15, bore: 6.4, peg: 6, face: 6 };

/** Two spur gears that turn each other on a board with two pegs: turn the big one five times and the small one goes round eight and a third. */
export function gearBoard(): Exhibit {
  const g = GEARS;
  const centres = (g.module * (g.a + g.b)) / 2;
  const lines = [
    'SetView Top',
    `Gear 0,0,0 ${g.a} ${n(g.module)} 20 ${n(g.backlash)} ${n(g.bore)}`,
    `ExtrudeCrv all Enter ${n(g.face)}`,
    'SelCrv',
    'Delete',
    'SetObjectName all Enter gear-a',
    `Gear ${pt(centres, 0)} ${g.b} ${n(g.module)} 20 ${n(g.backlash)} ${n(g.bore)}`,
    'SelCrv',
    `ExtrudeCrv ${n(g.face)}`,
    'SetObjectName last Enter gear-b',
    'SelCrv',
    'Delete',
    '; Half a tooth round, so a gap of the small gear faces a tooth of the big one.',
    `Rotate gear-b Enter ${pt(centres, 0)} ${n(180 / g.b)}`,
    'Move gear-a gear-b Enter Vertical 0.2',
    'SelNone',
    '; The board, with a peg for each gear.',
    `Rectangle Rounded 6 -26,-26,0 ${pt(centres + 20, 26)}`,
    'ExtrudeCrv last Enter -5',
    'SelCrv',
    'Delete',
    `Cylinder 0,0,-1 ${n(g.peg / 2)} ${n(g.face + 1.5)}`,
    `Cylinder ${pt(centres, 0, -1)} ${n(g.peg / 2)} ${n(g.face + 1.5)}`,
    'BooleanUnion #-3 #-2 #-1 Enter',
    'SetObjectName last Enter board',
    'ZoomExtentsAll',
  ];
  return {
    id: 'gear-board',
    title: 'Gear pair',
    about: 'A 20-tooth and a 12-tooth gear on a board. Turning one turns the other the opposite way and faster or slower: five turns of the large gear are eight and a third of the small.',
    parts: [{ name: 'gear-a' }, { name: 'gear-b' }, { name: 'board' }],
    lines,
  };
}

/* ------------------------------------------------------- Tower of Hanoi -- */

export const HANOI = { discs: 5, peg: 8, bore: 8.6, thick: 7, largest: 23, step: 3 };

/** The Tower of Hanoi: move the pile to another peg, one disc at a time, never a larger on a smaller. */
export function towerOfHanoi(): Exhibit {
  const h = HANOI;
  const lines = [
    'SetView Top',
    'Box -75,-25,0 75,25,0 6',
    `Cylinder -50,0,5 ${n(h.peg / 2)} 46`,
    `Cylinder 0,0,5 ${n(h.peg / 2)} 46`,
    `Cylinder 50,0,5 ${n(h.peg / 2)} 46`,
    'BooleanUnion #1 #2 #3 #4 Enter',
    'SetObjectName all Enter base',
  ];
  for (let i = 0; i < h.discs; i++) {
    const z = 6.2 + (h.thick + 0.2) * i;
    lines.push(
      `Cylinder ${pt(-50, 0, z)} ${n(h.largest - h.step * i)} ${n(h.thick)}`,
      `Cylinder ${pt(-50, 0, z - 1)} ${n(h.bore / 2)} ${n(h.thick + 2)}`,
      'BooleanDifference #-2 Enter last Enter',
      `SetObjectName last Enter disc-${i + 1}`,
      `SelName disc-${i + 1}`,
      'FilletEdge all 1',
      'SelNone',
    );
  }
  lines.push('ZoomExtentsAll');
  return {
    id: 'tower-of-hanoi',
    title: 'Tower of Hanoi',
    about: 'Five discs and three pegs. Move the whole pile to another peg, one disc at a time, never putting a larger disc on a smaller: it cannot be done in fewer than 31 moves.',
    parts: [{ name: 'base' }, ...Array.from({ length: h.discs }, (_, i) => ({ name: `disc-${i + 1}` }))],
    lines,
  };
}

/* --------------------------------------------------------- spinning top -- */

/** The half section of the top, as radius and height, from its tip up to the end of its stem. */
export const TOP_SECTION: readonly (readonly [number, number])[] = [
  [0, 0],
  [2, 2],
  [14, 16],
  [20, 20],
  [20, 23],
  [4, 26],
  [3, 44],
  [0, 44],
];

/** A spinning top: a half section drawn in the Front view and turned about its axis. */
export function spinningTop(): Exhibit {
  return {
    id: 'spinning-top',
    title: 'Spinning top',
    about: 'A top turned from a half section. Its weight sits low and wide, which is what keeps it upright while it spins.',
    parts: [{ name: 'top', note: 'print it stem up, with supports under the rim' }],
    lines: [
      'SetView Front',
      `Polyline ${TOP_SECTION.map(([r, h]) => pt(r, h)).join(' ')} Close`,
      'Revolve last Enter 0,0,0 0,10,0 360',
      'SelCrv',
      'Delete',
      'SetObjectName all Enter top',
      'SetView Top',
      'ZoomExtentsAll',
    ],
  };
}

/* --------------------------------------------------------- trefoil knot -- */

export const KNOT = { scale: 12, radius: 4, points: 36 };

/** A trefoil knot as a tube: the simplest knot there is, to turn over in the hand. */
export function trefoilKnot(): Exhibit {
  const k = KNOT;
  const pts = Array.from({ length: k.points }, (_, i) => {
    const t = (2 * Math.PI * i) / k.points;
    return pt(k.scale * (Math.sin(t) + 2 * Math.sin(2 * t)), k.scale * (Math.cos(t) - 2 * Math.cos(2 * t)), -k.scale * Math.sin(3 * t), true);
  });
  return {
    id: 'trefoil-knot',
    title: 'Trefoil knot',
    about: 'The simplest knot, as one closed tube. However it is turned it cannot be undone into a plain ring, and it is not the same as its mirror image.',
    parts: [{ name: 'knot', note: 'print with supports, or split in two with WireCut' }],
    lines: [
      'SetView Top',
      `Points ${pts.join(' ')} Enter`,
      'CurveThroughPt all Enter 3 Interpolated Yes',
      `Pipe last Enter ${n(k.radius)} ${n(k.radius)}`,
      'SelPt',
      'Delete',
      'SelCrv',
      'Delete',
      'SetObjectName all Enter knot',
      'ZoomExtentsAll',
    ],
  };
}

/* ---------------------------------------------------- seven-piece cube -- */

/**
 * The seven pieces, each as the cells it fills in one way of packing them into a cube of three
 * cells a side (found by trying every placement; there are 240 ways in all, not counting turns
 * of the whole cube).  They are every bent shape that three or four cubes joined by their faces
 * can make.
 */
export const CUBE = {
  cell: 16,
  inset: 0.15,
  pieces: {
    corner: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
    ],
    ell: [
      [1, 0, 0],
      [2, 0, 0],
      [2, 1, 0],
      [2, 2, 0],
    ],
    tee: [
      [0, 0, 2],
      [0, 1, 2],
      [1, 1, 2],
      [0, 2, 2],
    ],
    zed: [
      [1, 1, 0],
      [1, 2, 0],
      [1, 0, 1],
      [1, 1, 1],
    ],
    'twist-left': [
      [0, 1, 0],
      [0, 2, 0],
      [0, 2, 1],
      [1, 2, 1],
    ],
    'twist-right': [
      [2, 1, 1],
      [2, 2, 1],
      [1, 2, 2],
      [2, 2, 2],
    ],
    tripod: [
      [2, 0, 1],
      [1, 0, 2],
      [2, 0, 2],
      [2, 1, 2],
    ],
  } as Readonly<Record<string, readonly (readonly [number, number, number])[]>>,
};

/**
 * The seven-piece cube puzzle (known as the Soma cube, after the puzzle Piet Hein devised in
 * 1933): seven pieces that pack into a cube.  Each piece is a few boxes joined into one solid,
 * a hair smaller all round than the cells it fills so that the pieces slide past each other.
 */
export function sevenPieceCube(): Exhibit {
  const { cell, inset, pieces } = CUBE;
  const lines = ['SetView Top', '; Each piece is boxes joined into one solid, built where it sits in the finished cube.'];
  for (const [name, cells] of Object.entries(pieces)) {
    const has = (x: number, y: number, z: number) => cells.some((c) => c[0] === x && c[1] === y && c[2] === z);
    // One box for every two cells that share a wall, a hair inside the walls all round.  Boxes of the same piece
    // share whole cells, so they join into one solid whose every face, dents included, stands back by the inset.
    let boxes = 0;
    for (const [x, y, z] of cells)
      for (const [dx, dy, dz] of [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ] as const) {
        if (!has(x + dx, y + dy, z + dz)) continue;
        const lo = [x * cell + inset, y * cell + inset, z * cell + inset] as const;
        const hi = [(x + dx + 1) * cell - inset, (y + dy + 1) * cell - inset, (z + dz + 1) * cell - inset] as const;
        lines.push(`Box ${pt(lo[0], lo[1], lo[2])} ${pt(hi[0], hi[1], lo[2])} ${n(hi[2] - lo[2])}`);
        boxes++;
      }
    lines.push(`BooleanUnion ${Array.from({ length: boxes }, (_, i) => `#${i - boxes}`).join(' ')} Enter`, `SetObjectName last Enter ${name}`, 'SelNone');
  }
  lines.push('SetView Perspective', 'ZoomExtentsAll');
  return {
    id: 'seven-piece-cube',
    title: 'Seven-piece cube',
    about:
      'Seven pieces, every bent shape that three or four cubes can make, which pack into a cube in 240 ways. Known as the Soma cube after Piet Hein’s puzzle of 1933. The model is built solved; print the pieces apart.',
    parts: Object.keys(pieces).map((name) => ({ name })),
    lines,
  };
}

export const EXHIBITS: readonly Exhibit[] = [angleFan(), wheelCipher(), gearBoard(), towerOfHanoi(), sevenPieceCube(), spinningTop(), trefoilKnot()];

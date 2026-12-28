/**
 * Mesh and drawing formats of other programs, written (and some read) here by hand: 3D Studio,
 * AMF, Collada and KMZ, FBX, USDZ, VRML, X3D, LightWave, POV-Ray, RenderMan, GTS, raw triangles,
 * OFF, sliced outlines (SLC), EPS, and point clouds of laser scanners (E57).
 */
import { strToU8, unzipSync, type Zippable, zipSync } from 'fflate';
import { applyMatrix, IDENTITY, type Matrix, multiply, polyline, type Vec3 } from './core';
import { type Imported, type MeshPart, movedMesh } from './formats';
import { type TriMesh, weld } from './mesh';
import { escaped, find, kid, kids, numbers, parseXml, type XmlNode } from './xml';

const empty = (): Imported => ({ meshes: [], curves: [], points: [], clouds: [], left: [] });
const short = (x: number): string => {
  const s = Number(x.toPrecision(9)).toString();
  return s === '-0' ? '0' : s;
};
const rgb = (hex: string | undefined): [number, number, number] =>
  hex && /^#[0-9a-f]{6}/i.test(hex) ? ([1, 3, 5].map((k) => Number.parseInt(hex.slice(k, k + 2), 16) / 255) as [number, number, number]) : [0.8, 0.8, 0.8];
const three = (list: ArrayLike<number>, i: number): Vec3 => [list[3 * i] as number, list[3 * i + 1] as number, list[3 * i + 2] as number];
const triples = (list: ArrayLike<number>, between = ' ', after = ' '): string => Array.from({ length: list.length / 3 }, (_, i) => three(list, i).map(short).join(between)).join(after);
/** Names a format takes: letters, digits and underscores, none twice. */
function namesFor(parts: readonly { readonly name: string }[], most = 60): string[] {
  const used = new Set<string>();
  return parts.map((p, i) => {
    let base =
      p.name
        .normalize('NFKD')
        .replace(/[^A-Za-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, most) || `Object_${i + 1}`;
    if (/^\d/.test(base)) base = `_${base}`.slice(0, most);
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base.slice(0, most - String(k).length - 1)}_${k}`;
    used.add(name.toLowerCase());
    return name;
  });
}
const coloursOf = (parts: readonly MeshPart[]): string[] => [...new Set(parts.map((p) => (p.colour ?? '#cccccc').toLowerCase()))];

/* ------------------------------------------------------------- plain text -- */

/** GTS (GNU Triangulated Surface): corners, edges, and triangles by their edges. */
export function writeGts(parts: readonly MeshPart[]): string {
  const m = weld(together(parts), 1e-9);
  const edges = new Map<string, number>();
  const list: [number, number][] = [];
  const edge = (a: number, b: number): number => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    let at = edges.get(key);
    if (at === undefined) {
      list.push([a, b]);
      at = list.length;
      edges.set(key, at);
    }
    return at;
  };
  const faces: string[] = [];
  for (let i = 0; i + 2 < m.indices.length; i += 3) {
    const [a, b, c] = three(m.indices, i / 3);
    faces.push(`${edge(a, b)} ${edge(b, c)} ${edge(c, a)}`);
  }
  return `${m.positions.length / 3} ${list.length} ${faces.length} GtsSurface GtsFace GtsEdge GtsVertex\n${triples(m.positions, ' ', '\n')}\n${list.map(([a, b]) => `${a + 1} ${b + 1}`).join('\n')}\n${faces.join('\n')}\n`;
}
export function readGts(text: string, name: string): Imported {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !/^[#!]/.test(l.trim()));
  const [nv, ne, nf] = numbers(lines[0]?.replace(/[A-Za-z].*/, '')) as [number, number, number];
  if (!(nv > 0) || !(nf > 0)) throw new Error('This is not a GTS file.');
  const positions = lines.slice(1, 1 + nv).flatMap((l) => numbers(l).slice(0, 3));
  const edges = lines.slice(1 + nv, 1 + nv + ne).map(
    (l) =>
      numbers(l)
        .slice(0, 2)
        .map((x) => x - 1) as [number, number],
  );
  const indices = lines.slice(1 + nv + ne, 1 + nv + ne + nf).flatMap((l) => {
    const [e, f] = numbers(l).map((x) => edges[x - 1] as [number, number]) as [[number, number], [number, number]];
    // The first two edges meet at the second corner.
    const b = e.find((x) => f.includes(x)) as number;
    return [e[0] === b ? e[1] : e[0], b, f[0] === b ? f[1] : f[0]];
  });
  return { ...empty(), meshes: [{ name, mesh: { positions, indices } }] };
}
/** RAW: nine numbers to a line, the corners of one triangle. */
export const writeRaw = (parts: readonly MeshPart[]): string =>
  parts
    .map((p) =>
      Array.from({ length: p.mesh.indices.length / 3 }, (_, i) =>
        three(p.mesh.indices, i)
          .map((v) => three(p.mesh.positions, v).map(short).join(' '))
          .join(' '),
      ).join('\n'),
    )
    .join('\n')
    .concat('\n');
export function readRaw(text: string, name: string): Imported {
  const out = empty();
  let at = name;
  const by = new Map<string, number[]>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const v = numbers(line);
    if (v.some(Number.isNaN)) {
      at = line;
      continue;
    }
    if (v.length !== 9 && v.length !== 12) throw new Error('This is not a file of raw triangles: nine numbers are looked for on a line.');
    const list = by.get(at) ?? [];
    list.push(...(v.length === 9 ? v : [...v.slice(0, 9), ...v.slice(0, 3), ...v.slice(6, 12)]));
    by.set(at, list);
  }
  for (const [n, positions] of by) out.meshes.push({ name: n, mesh: weld({ positions, indices: Array.from({ length: positions.length / 3 }, (_, i) => i) }, 0) });
  if (!out.meshes.length) throw new Error('This file holds no triangles.');
  return out;
}
/** All parts as one mesh. */
export function together(parts: readonly MeshPart[]): TriMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const p of parts) {
    const first = positions.length / 3;
    for (const x of p.mesh.positions) positions.push(x);
    for (const i of p.mesh.indices) indices.push(i + first);
  }
  return { positions, indices };
}
export function writeOff(parts: readonly MeshPart[]): string {
  const m = together(parts);
  return `OFF\n${m.positions.length / 3} ${m.indices.length / 3} 0\n${triples(m.positions, ' ', '\n')}\n${Array.from({ length: m.indices.length / 3 }, (_, i) => `3 ${three(m.indices, i).join(' ')}`).join('\n')}\n`;
}
/** POV-Ray: a mesh to include in a scene, z kept up by turning it for POV's left-handed space. */
export function writePov(parts: readonly MeshPart[]): string {
  const names = namesFor(parts);
  const point = (list: ArrayLike<number>, i: number) => `<${short(list[3 * i] as number)},${short(list[3 * i + 2] as number)},${short(list[3 * i + 1] as number)}>`;
  const one = (p: MeshPart, k: number) => {
    const n = p.mesh.positions.length / 3;
    const normals =
      p.normals && p.normals.length === p.mesh.positions.length ? `\n  normal_vectors { ${n}, ${Array.from({ length: n }, (_, i) => point(p.normals as ArrayLike<number>, i)).join(', ')} }` : '';
    return `#declare ${names[k]} = mesh2 {\n  vertex_vectors { ${n}, ${Array.from({ length: n }, (_, i) => point(p.mesh.positions, i)).join(', ')} }${normals}\n  face_indices { ${p.mesh.indices.length / 3}, ${Array.from({ length: p.mesh.indices.length / 3 }, (_, i) => `<${three(p.mesh.indices, i).join(',')}>`).join(', ')} }\n  pigment { rgb <${rgb(p.colour).map(short).join(',')}> }\n}\n`;
  };
  return `// Made by NURBS Studio. In a scene: #include "this file", then object { Model }.\n${parts.map(one).join('')}#declare Model = union {\n${names.map((n) => `  object { ${n} }`).join('\n')}\n}\n`;
}
/** RenderMan (RIB): each mesh as polygons, to be read into a scene as an archive. */
export function writeRib(parts: readonly MeshPart[]): string {
  const one = (p: MeshPart) => {
    const f = p.mesh.indices.length / 3;
    return `AttributeBegin\nAttribute "identifier" "name" ["${p.name.replace(/["\\]/g, '')}"]\nColor [${rgb(p.colour).map(short).join(' ')}]\nPointsPolygons [${Array.from({ length: f }, () => 3).join(' ')}] [${Array.from(p.mesh.indices).join(' ')}] "P" [${triples(p.mesh.positions)}]${p.normals?.length === p.mesh.positions.length ? ` "N" [${triples(p.normals)}]` : ''}\nAttributeEnd\n`;
  };
  return `##RenderMan RIB-Structure 1.1 Entity\n# Made by NURBS Studio\n${parts.map(one).join('')}`;
}
/** VRML 97.  Its up is y: the model is turned upright in it. */
export function writeVrml(parts: readonly MeshPart[], unitMm: number): string {
  const one = (p: MeshPart, k: number) =>
    `    Shape {\n      appearance Appearance { material Material { diffuseColor ${rgb(p.colour).map(short).join(' ')} } }\n      geometry DEF M${k + 1} IndexedFaceSet {\n        solid FALSE\n        coord Coordinate { point [ ${triples(p.mesh.positions, ' ', ', ')} ] }\n${p.normals?.length === p.mesh.positions.length ? `        normal Normal { vector [ ${triples(p.normals, ' ', ', ')} ] }\n` : ''}        coordIndex [ ${Array.from({ length: p.mesh.indices.length / 3 }, (_, i) => `${three(p.mesh.indices, i).join(',')},-1`).join(', ')} ]\n      }\n    }`;
  return `#VRML V2.0 utf8\n# Made by NURBS Studio. One unit is ${short(unitMm)} mm.\nTransform {\n  rotation 1 0 0 -1.5707963267948966\n  children [\n${parts.map(one).join(',\n')}\n  ]\n}\n`;
}
export function writeX3d(parts: readonly MeshPart[], unitMm: number): string {
  const one = (p: MeshPart) =>
    `      <Shape DEF="${escaped(p.name.replace(/\s+/g, '_'))}"><Appearance><Material diffuseColor="${rgb(p.colour).map(short).join(' ')}"/></Appearance><IndexedFaceSet solid="false" coordIndex="${Array.from({ length: p.mesh.indices.length / 3 }, (_, i) => `${three(p.mesh.indices, i).join(' ')} -1`).join(' ')}"><Coordinate point="${triples(p.mesh.positions)}"/>${p.normals?.length === p.mesh.positions.length ? `<Normal vector="${triples(p.normals)}"/>` : ''}</IndexedFaceSet></Shape>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<X3D profile="Interchange" version="3.3">\n  <head><unit category="length" name="unit" conversionFactor="${short(unitMm / 1000)}"/><meta name="generator" content="NURBS Studio"/></head>\n  <Scene>\n    <Transform rotation="1 0 0 -1.5707963267948966">\n${parts.map(one).join('\n')}\n    </Transform>\n  </Scene>\n</X3D>\n`;
}
/** X3D: indexed faces and lines, where their transforms put them. */
export function readX3d(text: string): Imported {
  const x = parseXml(text);
  if (x.name !== 'X3D') throw new Error('This is not an X3D file.');
  const out = empty();
  const factor = find(x, 'unit').find((u) => u.attrs.category === 'length')?.attrs.conversionFactor;
  if (factor) out.unit = Number(factor) * 1000;
  const defs = new Map<string, XmlNode>();
  const note = (n: XmlNode): void => {
    if (n.attrs.DEF) defs.set(n.attrs.DEF, n);
    n.children.forEach(note);
  };
  note(x);
  const own = (n: XmlNode | undefined): XmlNode | undefined => (n?.attrs.USE ? (defs.get(n.attrs.USE) ?? n) : n);
  const turn = (s: string | undefined): Matrix => {
    const [a = 0, b = 0, c = 1, w = 0] = numbers(s);
    const l = Math.hypot(a, b, c) || 1;
    const [i, j, k] = [a / l, b / l, c / l];
    const [co, si, t] = [Math.cos(w), Math.sin(w), 1 - Math.cos(w)];
    return [
      t * i * i + co,
      t * i * j - si * k,
      t * i * k + si * j,
      0,
      t * i * j + si * k,
      t * j * j + co,
      t * j * k - si * i,
      0,
      t * i * k - si * j,
      t * j * k + si * i,
      t * k * k + co,
      0,
      0,
      0,
      0,
      1,
    ];
  };
  const shift = (v: readonly number[]): Matrix => [1, 0, 0, v[0] ?? 0, 0, 1, 0, v[1] ?? 0, 0, 0, 1, v[2] ?? 0, 0, 0, 0, 1];
  const upright: Matrix = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];
  let skipped = 0;
  const visit = (n: XmlNode, by: Matrix, deep: number): void => {
    if (deep > 60) return;
    if (n.name === 'Transform') {
      const c = numbers(n.attrs.center);
      const s = numbers(n.attrs.scale ?? '1 1 1');
      const so = turn(n.attrs.scaleOrientation);
      const back = turn(
        n.attrs.scaleOrientation
          ? numbers(n.attrs.scaleOrientation)
              .map((v, i) => (i === 3 ? -v : v))
              .join(' ')
          : undefined,
      );
      const scale: Matrix = [s[0] ?? 1, 0, 0, 0, 0, s[1] ?? 1, 0, 0, 0, 0, s[2] ?? 1, 0, 0, 0, 0, 1];
      const m = [shift(numbers(n.attrs.translation)), shift(c), turn(n.attrs.rotation), so, scale, back, shift(c.map((v) => -v))].reduce(multiply, by);
      for (const k of n.children) visit(own(k) as XmlNode, m, deep + 1);
      return;
    }
    if (n.name === 'Shape') {
      const material = own(kid(own(kid(n, 'Appearance')), 'Material'));
      const c = numbers(material?.attrs.diffuseColor);
      const colour =
        c.length === 3
          ? `#${c
              .map((v) =>
                Math.round(v * 255)
                  .toString(16)
                  .padStart(2, '0'),
              )
              .join('')}`
          : undefined;
      let any = false;
      for (const g0 of n.children) {
        const g = own(g0) as XmlNode;
        const flat = numbers(own(kid(g, 'Coordinate'))?.attrs.point);
        const pts = Array.from({ length: flat.length / 3 }, (_, i) => applyMatrix(by, three(flat, i)));
        const rows = (list: readonly number[]): number[][] => {
          const all: number[][] = [[]];
          for (const v of list) {
            if (v < 0) all.push([]);
            else (all[all.length - 1] as number[]).push(v);
          }
          return all.filter((r) => r.length);
        };
        const name = n.attrs.DEF ?? g.attrs.DEF ?? `shape ${out.meshes.length + 1}`;
        if (g.name === 'IndexedFaceSet' || g.name === 'IndexedTriangleSet' || g.name === 'TriangleSet') {
          const list = numbers(g.attrs.coordIndex ?? g.attrs.index);
          const faces =
            g.name === 'IndexedFaceSet' ? rows(list) : Array.from({ length: (list.length || pts.length) / 3 }, (_, i) => (list.length ? [...three(list, i)] : [3 * i, 3 * i + 1, 3 * i + 2]));
          const turned = g.attrs.ccw === 'false';
          const indices = faces.flatMap((f) => f.slice(2).flatMap((_, i) => (turned ? [f[0], f[i + 2], f[i + 1]] : [f[0], f[i + 1], f[i + 2]]) as number[]));
          if (indices.length) out.meshes.push({ name, mesh: weld({ positions: pts.flat(), indices }, 0), ...(colour ? { colour } : {}) });
          any = true;
        } else if (g.name === 'IndexedLineSet') {
          for (const r of rows(numbers(g.attrs.coordIndex))) if (r.length > 1) out.curves.push({ name, curve: polyline(r.map((i) => pts[i] as Vec3)) });
          any = true;
        } else if (g.name === 'PointSet') {
          out.clouds.push({ name, points: pts.flat() });
          any = true;
        }
      }
      if (!any) skipped++;
      return;
    }
    for (const k of n.children) visit(own(k) as XmlNode, by, deep + 1);
  };
  visit(kid(x, 'Scene') ?? x, upright, 0);
  if (skipped) out.left.push(`${skipped} shape${skipped === 1 ? '' : 's'} of a kind not read here`);
  if (!out.meshes.length && !out.curves.length && !out.clouds.length) throw new Error('This X3D file holds no faces, lines or points that can be read.');
  return out;
}
/** XAML, for programs made with Windows Presentation Foundation. */
export const writeXaml = (parts: readonly MeshPart[]): string =>
  `<Model3DGroup xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">\n${parts.map((p) => `  <GeometryModel3D><GeometryModel3D.Geometry><MeshGeometry3D Positions="${triples(p.mesh.positions, ',', ' ')}"${p.normals?.length === p.mesh.positions.length ? ` Normals="${triples(p.normals, ',', ' ')}"` : ''} TriangleIndices="${Array.from(p.mesh.indices).join(' ')}"/></GeometryModel3D.Geometry><GeometryModel3D.Material><DiffuseMaterial Brush="${(p.colour ?? '#cccccc').toUpperCase()}"/></GeometryModel3D.Material></GeometryModel3D>`).join('\n')}\n</Model3DGroup>\n`;
/** XGL, a plain XML form of OpenGL meshes. */
export function writeXgl(parts: readonly MeshPart[], unitMm: number): string {
  const one = (p: MeshPart, k: number) => {
    const n = p.mesh.positions.length / 3;
    const normals = p.normals && p.normals.length === p.mesh.positions.length ? p.normals : null;
    return `<MESH ID="${k}">\n${Array.from({ length: n }, (_, i) => `<P ID="${i}">${three(p.mesh.positions, i).map(short).join(',')}</P>`).join('\n')}\n${normals ? `${Array.from({ length: n }, (_, i) => `<N ID="${i}">${three(normals, i).map(short).join(',')}</N>`).join('\n')}\n` : ''}<MAT ID="0"><AMB>${rgb(
      p.colour,
    )
      .map((v) => short(v * 0.2))
      .join(',')}</AMB><DIFF>${rgb(p.colour).map(short).join(',')}</DIFF></MAT>\n${Array.from(
      { length: p.mesh.indices.length / 3 },
      (_, i) =>
        `<F><MATREF>0</MATREF>${three(p.mesh.indices, i)
          .map((v, j) => `<FV${j + 1}><PREF>${v}</PREF>${normals ? `<NREF>${v}</NREF>` : ''}</FV${j + 1}>`)
          .join('')}</F>`,
    ).join('\n')}\n</MESH>`;
  };
  return `<WORLD>\n<NAME>NURBS Studio</NAME>\n<!-- one unit is ${short(unitMm)} mm -->\n<BACKGROUND><BACKCOLOR>1,1,1</BACKCOLOR></BACKGROUND>\n<LIGHTING><AMBIENT>0.3,0.3,0.3</AMBIENT><DIRECTIONALLIGHT><DIFFUSE>1,1,1</DIFFUSE><DIRECTION>0.3,0.5,1</DIRECTION></DIRECTIONALLIGHT></LIGHTING>\n${parts.map(one).join('\n')}\n${parts.map((_, k) => `<OBJECT><TRANSFORM><FORWARD>0,0,1</FORWARD><UP>0,1,0</UP><POSITION>0,0,0</POSITION></TRANSFORM><MESHREF>${k}</MESHREF></OBJECT>`).join('\n')}\n</WORLD>\n`;
}

/* -------------------------------------------------------------------- AMF -- */

const AMF_UNITS: Readonly<Record<string, number>> = { millimeter: 1, micrometer: 0.001, micron: 0.001, inch: 25.4, feet: 304.8, foot: 304.8, meter: 1000 };
export function writeAmf(parts: readonly MeshPart[], unit: 'millimeter' | 'inch' | 'feet' | 'meter' = 'millimeter', scale = 1): string {
  const colours = coloursOf(parts);
  const one = (p: MeshPart, k: number) => {
    const m = weld(p.mesh, 1e-9);
    return `  <object id="${k + 1}">\n    <metadata type="name">${escaped(p.name)}</metadata>\n    <mesh>\n      <vertices>${Array.from({ length: m.positions.length / 3 }, (_, i) => {
      const [x, y, z] = three(m.positions, i).map((v) => short(v * scale));
      return `<vertex><coordinates><x>${x}</x><y>${y}</y><z>${z}</z></coordinates></vertex>`;
    }).join('')}</vertices>\n      <volume materialid="${colours.indexOf((p.colour ?? '#cccccc').toLowerCase()) + 1}">${Array.from({ length: m.indices.length / 3 }, (_, i) => {
      const [a, b, c] = three(m.indices, i);
      return `<triangle><v1>${a}</v1><v2>${b}</v2><v3>${c}</v3></triangle>`;
    }).join('')}</volume>\n    </mesh>\n  </object>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<amf unit="${unit}" version="1.1">\n  <metadata type="cad">NURBS Studio</metadata>\n${colours
    .map((c, i) => {
      const [r, g, b] = rgb(c).map(short);
      return `  <material id="${i + 1}"><color><r>${r}</r><g>${g}</g><b>${b}</b></color></material>`;
    })
    .join('\n')}\n${parts.map(one).join('\n')}\n</amf>\n`;
}
export function readAmf(bytes: Uint8Array): Imported {
  let source = bytes;
  // Often it is packed.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) source = Object.values(unzipSync(bytes))[0] ?? bytes;
  const x = parseXml(new TextDecoder().decode(source));
  if (x.name.toLowerCase() !== 'amf') throw new Error('This is not an AMF file.');
  const out: Imported = { ...empty(), unit: AMF_UNITS[(x.attrs.unit ?? 'millimeter').toLowerCase()] ?? 1 };
  const value = (n: XmlNode | undefined, name: string): number => Number(kid(n, name)?.text ?? 0);
  const colourOf = (n: XmlNode | undefined): string | undefined => {
    const c = kid(n, 'color');
    return c
      ? `#${['r', 'g', 'b']
          .map((k) =>
            Math.round(Math.max(0, Math.min(1, value(c, k))) * 255)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')}`
      : undefined;
  };
  const materials = new Map(kids(x, 'material').map((m) => [m.attrs.id ?? '', colourOf(m)]));
  const objects = new Map<string, MeshPart[]>();
  for (const o of kids(x, 'object')) {
    const mesh = kid(o, 'mesh');
    const positions = kids(kid(mesh, 'vertices'), 'vertex').flatMap((v) => ['x', 'y', 'z'].map((k) => value(kid(v, 'coordinates'), k)));
    const name =
      kids(o, 'metadata')
        .find((m) => m.attrs.type === 'name')
        ?.text.trim() || `object ${o.attrs.id ?? ''}`.trim();
    const volumes = kids(mesh, 'volume');
    objects.set(
      o.attrs.id ?? '',
      volumes.map((v, i) => {
        const colour = colourOf(v) ?? materials.get(v.attrs.materialid ?? '') ?? colourOf(o);
        const indices = kids(v, 'triangle').flatMap((t) => ['v1', 'v2', 'v3'].map((k) => value(t, k)));
        const used = [...new Set(indices)];
        const now = new Map(used.map((a, j) => [a, j]));
        return {
          name: volumes.length > 1 ? `${name} ${i + 1}` : name,
          mesh: { positions: used.flatMap((a) => positions.slice(3 * a, 3 * a + 3)), indices: indices.map((a) => now.get(a) as number) },
          ...(colour ? { colour } : {}),
        };
      }),
    );
  }
  // A plate of several objects places them; without one each stands where it is.
  const plates = kids(x, 'constellation');
  const place = (id: string, by: Matrix, deep: number): void => {
    const plate = plates.find((c) => c.attrs.id === id);
    if (!plate || deep > 20) {
      for (const p of objects.get(id) ?? []) out.meshes.push({ ...p, mesh: by === IDENTITY ? p.mesh : movedMesh(p.mesh, by) });
      return;
    }
    for (const i of kids(plate, 'instance')) {
      const [rx, ry, rz] = ['rx', 'ry', 'rz'].map((k) => (value(i, k) * Math.PI) / 180) as [number, number, number];
      const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
      const m: Matrix = [
        cz * cy,
        cz * sy * sx - sz * cx,
        cz * sy * cx + sz * sx,
        value(i, 'deltax'),
        sz * cy,
        sz * sy * sx + cz * cx,
        sz * sy * cx - cz * sx,
        value(i, 'deltay'),
        -sy,
        cy * sx,
        cy * cx,
        value(i, 'deltaz'),
        0,
        0,
        0,
        1,
      ];
      place(i.attrs.objectid ?? '', multiply(by, m), deep + 1);
    }
  };
  const placed = new Set(plates.flatMap((c) => kids(c, 'instance').map((i) => i.attrs.objectid)));
  for (const id of [...plates.map((c) => c.attrs.id ?? ''), ...objects.keys()]) if (!placed.has(id)) place(id, IDENTITY, 0);
  if (!out.meshes.length) throw new Error('This AMF file holds no meshes.');
  return out;
}

/* ---------------------------------------------------------------- Collada -- */

export function writeDae(parts: readonly MeshPart[], unitMm: number, at = new Date()): string {
  const names = namesFor(parts);
  const colours = coloursOf(parts);
  const now = at.toISOString();
  const geometry = (p: MeshPart, k: number) => {
    const n = p.mesh.positions.length / 3;
    const normals = p.normals && p.normals.length === p.mesh.positions.length ? p.normals : null;
    const source = (id: string, list: ArrayLike<number>) =>
      `<source id="${names[k]}-${id}"><float_array id="${names[k]}-${id}-array" count="${list.length}">${triples(list)}</float_array><technique_common><accessor source="#${names[k]}-${id}-array" count="${n}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>`;
    return `    <geometry id="${names[k]}-mesh" name="${escaped(p.name)}"><mesh>${source('positions', p.mesh.positions)}${normals ? source('normals', normals) : ''}<vertices id="${names[k]}-vertices"><input semantic="POSITION" source="#${names[k]}-positions"/>${normals ? `<input semantic="NORMAL" source="#${names[k]}-normals"/>` : ''}</vertices><triangles count="${p.mesh.indices.length / 3}" material="colour"><input semantic="VERTEX" source="#${names[k]}-vertices" offset="0"/><p>${Array.from(p.mesh.indices).join(' ')}</p></triangles></mesh></geometry>`;
  };
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset><contributor><authoring_tool>NURBS Studio</authoring_tool></contributor><created>${now}</created><modified>${now}</modified><unit name="unit" meter="${short(unitMm / 1000)}"/><up_axis>Z_UP</up_axis></asset>
  <library_effects>
${colours.map((c, i) => `    <effect id="effect${i}"><profile_COMMON><technique sid="common"><lambert><diffuse><color>${rgb(c).map(short).join(' ')} 1</color></diffuse></lambert></technique></profile_COMMON></effect>`).join('\n')}
  </library_effects>
  <library_materials>
${colours.map((c, i) => `    <material id="material${i}" name="${c}"><instance_effect url="#effect${i}"/></material>`).join('\n')}
  </library_materials>
  <library_geometries>
${parts.map(geometry).join('\n')}
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="Scene" name="Scene">
${parts.map((p, k) => `      <node id="${names[k]}" name="${escaped(p.name)}"><instance_geometry url="#${names[k]}-mesh"><bind_material><technique_common><instance_material symbol="colour" target="#material${colours.indexOf((p.colour ?? '#cccccc').toLowerCase())}"/></technique_common></bind_material></instance_geometry></node>`).join('\n')}
    </visual_scene>
  </library_visual_scenes>
  <scene><instance_visual_scene url="#Scene"/></scene>
</COLLADA>
`;
}
/** KMZ, for Google Earth: the model as Collada, and where on the Earth it stands. */
export function writeKmz(parts: readonly MeshPart[], unitMm: number, title: string, place: { readonly latitude: number; readonly longitude: number; readonly north: number } | null): Uint8Array {
  const [lat, lon, north] = [place?.latitude ?? 0, place?.longitude ?? 0, place?.north ?? 0];
  const kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${escaped(title)}</name><Placemark><name>${escaped(title)}</name><LookAt><longitude>${lon}</longitude><latitude>${lat}</latitude><altitude>0</altitude><range>200</range><tilt>60</tilt><heading>0</heading></LookAt><Model id="model"><altitudeMode>relativeToGround</altitudeMode><Location><longitude>${lon}</longitude><latitude>${lat}</latitude><altitude>0</altitude></Location><Orientation><heading>${short(-north)}</heading><tilt>0</tilt><roll>0</roll></Orientation><Scale><x>1</x><y>1</y><z>1</z></Scale><Link><href>models/model.dae</href></Link></Model></Placemark></Document></kml>\n`;
  return zipSync({ 'doc.kml': strToU8(kml), 'models/model.dae': strToU8(writeDae(parts, unitMm)) });
}

/* ------------------------------------------------------------------ USDZ -- */

/** USDZ, which iPhones and iPads show in a room: a text scene in a zip whose files start on a multiple of 64. */
export function writeUsdz(parts: readonly MeshPart[], unitMm: number): Uint8Array {
  const names = namesFor(parts);
  const colours = coloursOf(parts);
  const tuples = (list: ArrayLike<number>) => Array.from({ length: list.length / 3 }, (_, i) => `(${three(list, i).map(short).join(', ')})`).join(', ');
  const scene = `#usda 1.0
(
    defaultPrim = "Model"
    metersPerUnit = ${short(unitMm / 1000)}
    upAxis = "Z"
)

def Xform "Model" (
    kind = "component"
)
{
    def Scope "Materials"
    {
${colours
  .map(
    (c, i) => `        def Material "M${i}"
        {
            token outputs:surface.connect = </Model/Materials/M${i}/Surface.outputs:surface>
            def Shader "Surface"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = (${rgb(c)
                  .map((v) => short(v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
                  .join(', ')})
                float inputs:roughness = 0.5
                token outputs:surface
            }
        }`,
  )
  .join('\n')}
    }
${parts
  .map(
    (p, k) => `    def Mesh "${names[k]}" (
        prepend apiSchemas = ["MaterialBindingAPI"]
    )
    {
        int[] faceVertexCounts = [${Array.from({ length: p.mesh.indices.length / 3 }, () => 3).join(', ')}]
        int[] faceVertexIndices = [${Array.from(p.mesh.indices).join(', ')}]
        rel material:binding = </Model/Materials/M${colours.indexOf((p.colour ?? '#cccccc').toLowerCase())}>
        point3f[] points = [${tuples(p.mesh.positions)}]
${p.normals?.length === p.mesh.positions.length ? `        normal3f[] normals = [${tuples(p.normals)}] (\n            interpolation = "vertex"\n        )\n` : ''}        uniform token subdivisionScheme = "none"
    }`,
  )
  .join('\n')}
}
`;
  const data = strToU8(scene);
  // A local header is 30 long, with the name after it; what is added to it must have a head of 4.
  const start = 30 + 'model.usda'.length;
  const pad = (64 - ((start + 4) % 64)) % 64;
  const files: Zippable = { 'model.usda': [data, { level: 0, extra: { 6534: new Uint8Array(pad) } }] };
  return zipSync(files, { level: 0 });
}

/* ----------------------------------------------------------- binary files -- */

/** Bytes put together piece by piece. */
class Bytes {
  private parts: Uint8Array[] = [];
  length = 0;
  put(b: Uint8Array | readonly number[]): this {
    const u = b instanceof Uint8Array ? b : Uint8Array.from(b);
    this.parts.push(u);
    this.length += u.length;
    return this;
  }
  number(size: 1 | 2 | 4 | 8, v: number, how: 'int' | 'float' = 'int', little = true): this {
    const d = new DataView(new ArrayBuffer(size));
    if (how === 'float') size === 4 ? d.setFloat32(0, v, little) : d.setFloat64(0, v, little);
    else if (size === 1) d.setUint8(0, v);
    else if (size === 2) d.setUint16(0, v, little);
    else if (size === 4) d.setInt32(0, v | 0, little);
    else d.setBigInt64(0, BigInt(Math.trunc(v)), little);
    return this.put(new Uint8Array(d.buffer));
  }
  done(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const p of this.parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}
/** A mesh cut so that no piece has more corners or faces than a format can count. */
function pieces(m: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> }, most: number): TriMesh[] {
  if (m.positions.length / 3 <= most && m.indices.length / 3 <= most) return [{ positions: Array.from(m.positions), indices: Array.from(m.indices) }];
  const out: TriMesh[] = [];
  let now = new Map<number, number>();
  let part: { positions: number[]; indices: number[] } = { positions: [], indices: [] };
  for (let i = 0; i + 2 < m.indices.length; i += 3) {
    if (now.size + 3 > most || part.indices.length / 3 + 1 > most) {
      out.push(part);
      part = { positions: [], indices: [] };
      now = new Map();
    }
    for (const v of three(m.indices, i / 3)) {
      let at = now.get(v);
      if (at === undefined) {
        at = now.size;
        now.set(v, at);
        part.positions.push(...three(m.positions, v));
      }
      part.indices.push(at);
    }
  }
  out.push(part);
  return out;
}

/** 3D Studio (3DS): objects of up to 65,535 corners, with names of up to ten letters. */
export function write3ds(parts: readonly MeshPart[]): Uint8Array {
  const chunk = (id: number, ...body: Uint8Array[]): Uint8Array => {
    const b = new Bytes().number(2, id).number(4, 6 + body.reduce((n, x) => n + x.length, 0));
    for (const x of body) b.put(x);
    return b.done();
  };
  const words = (s: string) => new Bytes().put(strToU8(s)).number(1, 0).done();
  const colours = coloursOf(parts);
  const colour = (id: number, c: string) => chunk(id, chunk(0x0011, Uint8Array.from(rgb(c).map((v) => Math.round(v * 255)))));
  const materials = colours.map((c, i) => chunk(0xafff, chunk(0xa000, words(`Colour ${i + 1}`)), colour(0xa010, c), colour(0xa020, c)));
  const cut = parts.flatMap((p) => pieces(weld(p.mesh, 0), 65535).map((mesh) => ({ ...p, mesh })));
  const names = namesFor(cut, 10);
  const objects = cut.map((p, k) => {
    const n = p.mesh.positions.length / 3;
    const f = p.mesh.indices.length / 3;
    const v = new Bytes().number(2, n);
    for (const x of p.mesh.positions) v.number(4, x, 'float');
    const faces = new Bytes().number(2, f);
    for (let i = 0; i < f; i++) for (const x of [...three(p.mesh.indices, i), 7]) faces.number(2, x);
    const worn = new Bytes().put(words(`Colour ${colours.indexOf((p.colour ?? '#cccccc').toLowerCase()) + 1}`)).number(2, f);
    for (let i = 0; i < f; i++) worn.number(2, i);
    return chunk(0x4000, words(names[k] as string), chunk(0x4100, chunk(0x4110, v.done()), chunk(0x4120, faces.done(), chunk(0x4130, worn.done()))));
  });
  return chunk(0x4d4d, chunk(0x0002, new Bytes().number(4, 3).done()), chunk(0x3d3d, chunk(0x3d3e, new Bytes().number(4, 3).done()), ...materials, ...objects));
}

/** LightWave (LWO2).  Its up is y. */
export function writeLwo(parts: readonly MeshPart[], unitMm: number): Uint8Array {
  const even = (b: Uint8Array) => (b.length % 2 ? new Bytes().put(b).number(1, 0).done() : b);
  const words = (s: string) => even(new Bytes().put(strToU8(s)).number(1, 0).done());
  const chunk = (id: string, body: Uint8Array) => new Bytes().put(strToU8(id)).number(4, body.length, 'int', false).put(even(body)).done();
  const sub = (id: string, body: Uint8Array) => new Bytes().put(strToU8(id)).number(2, body.length, 'int', false).put(even(body)).done();
  const colours = coloursOf(parts);
  const m = together(parts);
  const k = unitMm / 1000;
  const points = new Bytes();
  for (let i = 0; i < m.positions.length / 3; i++) {
    const [x, y, z] = three(m.positions, i);
    for (const v of [x * k, z * k, y * k]) points.number(4, v, 'float', false);
  }
  const index = (b: Bytes, i: number) => (i < 0xff00 ? b.number(2, i, 'int', false) : b.number(4, 0xff000000 + i, 'int', false));
  const faces = new Bytes().put(strToU8('FACE'));
  const tags = new Bytes().put(strToU8('SURF'));
  let at = 0;
  for (const p of parts)
    for (let i = 0; i < p.mesh.indices.length / 3; i++, at++) {
      faces.number(2, 3, 'int', false);
      // It counts corners the other way round: its space is left-handed.
      for (const v of three(m.indices, at)) index(faces, v);
      index(tags, at).number(2, colours.indexOf((p.colour ?? '#cccccc').toLowerCase()), 'int', false);
    }
  const surfaces = colours.map((c, i) => {
    const colr = new Bytes();
    for (const v of rgb(c)) colr.number(4, v, 'float', false);
    return chunk(
      'SURF',
      new Bytes()
        .put(words(`Colour ${i + 1}`))
        .put(words(''))
        .put(sub('COLR', colr.number(2, 0).done()))
        .put(sub('DIFF', new Bytes().number(4, 1, 'float', false).number(2, 0).done()))
        .done(),
    );
  });
  const body = new Bytes().put(strToU8('LWO2'));
  const names = new Bytes();
  for (const [i] of colours.entries()) names.put(words(`Colour ${i + 1}`));
  body.put(chunk('TAGS', names.done()));
  body.put(chunk('LAYR', new Bytes().number(4, 0).number(4, 0).number(4, 0).number(4, 0).put(words('Model')).done()));
  body.put(chunk('PNTS', points.done())).put(chunk('POLS', faces.done())).put(chunk('PTAG', tags.done()));
  for (const s of surfaces) body.put(s);
  return new Bytes().put(strToU8('FORM')).number(4, body.length, 'int', false).put(body.done()).done();
}

/** FBX (binary, 7.4), which game engines and film programs read.  Its unit is the centimetre, times a factor. */
export function writeFbx(parts: readonly MeshPart[], unitMm: number, at = new Date()): Uint8Array {
  type Prop =
    | { readonly i: number }
    | { readonly l: number }
    | { readonly d: number }
    | { readonly s: string }
    | { readonly c: boolean }
    | { readonly ds: ArrayLike<number> }
    | { readonly is: ArrayLike<number> }
    | { readonly r: Uint8Array };
  interface Node {
    readonly name: string;
    readonly props: readonly Prop[];
    readonly nodes?: readonly Node[];
  }
  const I = (i: number): Prop => ({ i });
  const L = (l: number): Prop => ({ l });
  const S = (s: string): Prop => ({ s });
  const n = (name: string, props: readonly Prop[] = [], nodes?: readonly Node[]): Node => ({ name, props, ...(nodes ? { nodes } : {}) });
  const p70 = (...list: [string, string, string, string, ...Prop[]][]) =>
    n(
      'Properties70',
      [],
      list.map(([a, b, c, d, ...v]) => n('P', [S(a), S(b), S(c), S(d), ...v])),
    );
  const prop = (p: Prop): Uint8Array => {
    const b = new Bytes();
    if ('i' in p) return b.put(strToU8('I')).number(4, p.i).done();
    if ('l' in p) return b.put(strToU8('L')).number(8, p.l).done();
    if ('d' in p) return b.put(strToU8('D')).number(8, p.d, 'float').done();
    if ('c' in p)
      return b
        .put(strToU8('C'))
        .number(1, p.c ? 1 : 0)
        .done();
    if ('s' in p) {
      const u = strToU8(p.s);
      return b.put(strToU8('S')).number(4, u.length).put(u).done();
    }
    if ('r' in p) return b.put(strToU8('R')).number(4, p.r.length).put(p.r).done();
    const [letter, size, data] = 'ds' in p ? (['d', 8, new Uint8Array(Float64Array.from(p.ds).buffer)] as const) : (['i', 4, new Uint8Array(Int32Array.from(p.is).buffer)] as const);
    return b
      .put(strToU8(letter))
      .number(4, data.length / size)
      .number(4, 0)
      .number(4, data.length)
      .put(data)
      .done();
  };
  const write = (x: Node, from: number): Uint8Array => {
    const props = x.props.map(prop);
    const size = props.reduce((k, p) => k + p.length, 0);
    const name = strToU8(x.name);
    let end = from + 13 + name.length + size;
    const inside: Uint8Array[] = [];
    if (x.nodes) {
      for (const y of x.nodes) {
        const b = write(y, end);
        inside.push(b);
        end += b.length;
      }
      inside.push(new Uint8Array(13));
      end += 13;
    }
    const b = new Bytes().number(4, end).number(4, props.length).number(4, size).number(1, name.length).put(name);
    for (const p of [...props, ...inside]) b.put(p);
    return b.done();
  };
  const colours = coloursOf(parts);
  const id = (kind: number, k: number) => 1_000_000 * kind + k;
  const called = (name: string, kind: string) => S(`${name}\u0000\u0001${kind}`);
  const top: Node[] = [
    n(
      'FBXHeaderExtension',
      [],
      [
        n('FBXHeaderVersion', [I(1003)]),
        n('FBXVersion', [I(7400)]),
        n('EncryptionType', [I(0)]),
        n(
          'CreationTimeStamp',
          [],
          [
            n('Version', [I(1000)]),
            n('Year', [I(at.getUTCFullYear())]),
            n('Month', [I(at.getUTCMonth() + 1)]),
            n('Day', [I(at.getUTCDate())]),
            n('Hour', [I(at.getUTCHours())]),
            n('Minute', [I(at.getUTCMinutes())]),
            n('Second', [I(at.getUTCSeconds())]),
            n('Millisecond', [I(0)]),
          ],
        ),
        n('Creator', [S('NURBS Studio')]),
      ],
    ),
    n('FileId', [{ r: Uint8Array.from([0x28, 0xb3, 0x2a, 0xeb, 0xb6, 0x24, 0xcc, 0xc2, 0xbf, 0xc8, 0xb0, 0x2a, 0xa9, 0x2b, 0xfc, 0xf1]) }]),
    n('CreationTime', [S('1970-01-01 10:00:00:000')]),
    n('Creator', [S('NURBS Studio')]),
    n(
      'GlobalSettings',
      [],
      [
        n('Version', [I(1000)]),
        p70(
          ['UpAxis', 'int', 'Integer', '', I(2)],
          ['UpAxisSign', 'int', 'Integer', '', I(1)],
          ['FrontAxis', 'int', 'Integer', '', I(1)],
          ['FrontAxisSign', 'int', 'Integer', '', I(-1)],
          ['CoordAxis', 'int', 'Integer', '', I(0)],
          ['CoordAxisSign', 'int', 'Integer', '', I(1)],
          ['OriginalUpAxis', 'int', 'Integer', '', I(2)],
          ['OriginalUpAxisSign', 'int', 'Integer', '', I(1)],
          ['UnitScaleFactor', 'double', 'Number', '', { d: unitMm / 10 }],
          ['OriginalUnitScaleFactor', 'double', 'Number', '', { d: unitMm / 10 }],
        ),
      ],
    ),
    n('Documents', [], [n('Count', [I(1)]), n('Document', [L(1), S('Scene'), S('Scene')], [n('RootNode', [L(0)])])]),
    n('References', [], []),
    n(
      'Definitions',
      [],
      [
        n('Version', [I(100)]),
        n('Count', [I(1 + 2 * parts.length + colours.length)]),
        n('ObjectType', [S('GlobalSettings')], [n('Count', [I(1)])]),
        n('ObjectType', [S('Geometry')], [n('Count', [I(parts.length)])]),
        n('ObjectType', [S('Model')], [n('Count', [I(parts.length)])]),
        n('ObjectType', [S('Material')], [n('Count', [I(colours.length)])]),
      ],
    ),
    n(
      'Objects',
      [],
      [
        ...parts.map((p, k) => {
          const polygons = Array.from(p.mesh.indices, (v, i) => (i % 3 === 2 ? -v - 1 : v));
          const normals = p.normals && p.normals.length === p.mesh.positions.length ? p.normals : null;
          return n(
            'Geometry',
            [L(id(2, k + 1)), called(p.name, 'Geometry'), S('Mesh')],
            [
              n('Properties70', [], []),
              n('GeometryVersion', [I(124)]),
              n('Vertices', [{ ds: p.mesh.positions }]),
              n('PolygonVertexIndex', [{ is: polygons }]),
              ...(normals
                ? [
                    n(
                      'LayerElementNormal',
                      [I(0)],
                      [n('Version', [I(101)]), n('Name', [S('')]), n('MappingInformationType', [S('ByVertice')]), n('ReferenceInformationType', [S('Direct')]), n('Normals', [{ ds: normals }])],
                    ),
                  ]
                : []),
              n(
                'LayerElementMaterial',
                [I(0)],
                [n('Version', [I(101)]), n('Name', [S('')]), n('MappingInformationType', [S('AllSame')]), n('ReferenceInformationType', [S('IndexToDirect')]), n('Materials', [{ is: [0] }])],
              ),
              n(
                'Layer',
                [I(0)],
                [
                  n('Version', [I(100)]),
                  ...(normals ? [n('LayerElement', [], [n('Type', [S('LayerElementNormal')]), n('TypedIndex', [I(0)])])] : []),
                  n('LayerElement', [], [n('Type', [S('LayerElementMaterial')]), n('TypedIndex', [I(0)])]),
                ],
              ),
            ],
          );
        }),
        ...parts.map((p, k) =>
          n(
            'Model',
            [L(id(3, k + 1)), called(p.name, 'Model'), S('Mesh')],
            [
              n('Version', [I(232)]),
              p70(
                ['Lcl Translation', 'Lcl Translation', '', 'A', { d: 0 }, { d: 0 }, { d: 0 }],
                ['Lcl Rotation', 'Lcl Rotation', '', 'A', { d: 0 }, { d: 0 }, { d: 0 }],
                ['Lcl Scaling', 'Lcl Scaling', '', 'A', { d: 1 }, { d: 1 }, { d: 1 }],
                ['DefaultAttributeIndex', 'int', 'Integer', '', I(0)],
              ),
              n('Shading', [{ c: true }]),
              n('Culling', [S('CullingOff')]),
            ],
          ),
        ),
        ...colours.map((c, k) => {
          const [r, g, b] = rgb(c) as [number, number, number];
          return n(
            'Material',
            [L(id(4, k + 1)), called(`Colour ${k + 1}`, 'Material'), S('')],
            [
              n('Version', [I(102)]),
              n('ShadingModel', [S('lambert')]),
              n('MultiLayer', [I(0)]),
              p70(['DiffuseColor', 'Color', '', 'A', { d: r }, { d: g }, { d: b }], ['DiffuseFactor', 'Number', '', 'A', { d: 1 }]),
            ],
          );
        }),
      ],
    ),
    n(
      'Connections',
      [],
      parts.flatMap((p, k) => [
        n('C', [S('OO'), L(id(3, k + 1)), L(0)]),
        n('C', [S('OO'), L(id(2, k + 1)), L(id(3, k + 1))]),
        n('C', [S('OO'), L(id(4, colours.indexOf((p.colour ?? '#cccccc').toLowerCase()) + 1)), L(id(3, k + 1))]),
      ]),
    ),
  ];
  const out = new Bytes().put(strToU8('Kaydara FBX Binary  ')).put([0, 0x1a, 0]).number(4, 7400);
  for (const x of top) out.put(write(x, out.length));
  out.put(new Uint8Array(13));
  out.put([0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e]).put(new Uint8Array(4));
  out
    .put(new Uint8Array(16 - (out.length % 16) || 16))
    .number(4, 7400)
    .put(new Uint8Array(120));
  out.put([0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b]);
  return out.done();
}

/* ------------------------------------------------------------ slices: SLC -- */

/** SLC: the outlines of slices, for printers that take them. */
export function writeSlc(layers: readonly { readonly z: number; readonly loops: readonly (readonly Vec3[])[] }[], thickness: number, unit: 'MM' | 'INCH' = 'MM'): Uint8Array {
  const all = layers.flatMap((l) => l.loops.flat());
  const span = (k: 0 | 1) => [Math.min(...all.map((p) => p[k])), Math.max(...all.map((p) => p[k]))].map(short).join(',');
  const zs = layers.map((l) => l.z);
  const head = `-SLCVER 2.0 -UNIT ${unit} -TYPE PART -PACKAGE NURBS Studio -EXTENTS ${span(0)} ${span(1)} ${[Math.min(...zs), Math.max(...zs) + thickness].map(short).join(',')}\r\n\u001a`;
  const b = new Bytes().put(strToU8(head)).put(new Uint8Array(256)).number(1, 1);
  for (const v of [Math.min(...zs), thickness, 0, 0]) b.number(4, v, 'float');
  for (const l of layers) {
    b.number(4, l.z, 'float').number(4, l.loops.length);
    for (const loop of l.loops) {
      b.number(4, loop.length).number(4, 0);
      for (const p of loop) b.number(4, p[0], 'float').number(4, p[1], 'float');
    }
  }
  return b
    .number(4, Math.max(...zs) + thickness, 'float')
    .put([255, 255, 255, 255])
    .done();
}
export function readSlc(bytes: Uint8Array, name: string): Imported {
  const end = bytes.indexOf(0x1a);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.max(0, end)));
  if (end < 0 || end > 2048 || !/-SLCVER/i.test(head)) throw new Error('This is not an SLC file.');
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = end + 1 + 256;
  i += 1 + 16 * (bytes[i] as number);
  const out: Imported = { ...empty(), unit: /-UNIT\s+INCH/i.test(head) ? 25.4 : 1 };
  while (i + 8 <= bytes.length) {
    const z = d.getFloat32(i, true);
    const count = d.getUint32(i + 4, true);
    i += 8;
    if (count === 0xffffffff) break;
    for (let k = 0; k < count; k++) {
      const n = d.getUint32(i, true);
      i += 8;
      const pts = Array.from({ length: n }, (_, j): Vec3 => [d.getFloat32(i + 8 * j, true), d.getFloat32(i + 8 * j + 4, true), z]);
      i += 8 * n;
      if (pts.length > 1) out.curves.push({ name, curve: polyline(pts) });
    }
  }
  if (!out.curves.length) throw new Error('This SLC file holds no outlines.');
  return out;
}

/* ------------------------------------------------------------------- EPS -- */

export interface DrawnPath {
  readonly points: readonly (readonly [number, number])[];
  readonly colour?: string;
  readonly closed?: boolean;
  readonly filled?: boolean;
  readonly dashed?: boolean;
}
/** Encapsulated PostScript: lines drawn at their true size (one unit so many millimetres). */
export function writeEps(
  paths: readonly DrawnPath[],
  unitMm: number,
  title: string,
  words: readonly { readonly at: readonly [number, number]; readonly text: string; readonly height: number; readonly turn: number; readonly colour?: string }[] = [],
  width = 0.25,
): string {
  const k = (unitMm * 72) / 25.4;
  const all = [...paths.flatMap((p) => p.points), ...words.map((w) => w.at)];
  const [x0, x1, y0, y1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
  const pad = 2;
  const n = (v: number) => Number(v.toFixed(4)).toString();
  const [w, h] = [(x1 - x0) * k + 2 * pad, (y1 - y0) * k + 2 * pad];
  const at = (p: readonly [number, number]) => `${n((p[0] - x0) * k + pad)} ${n((p[1] - y0) * k + pad)}`;
  const body = paths
    .filter((p) => p.points.length > 1)
    .map(
      (p) =>
        `${rgb(p.colour ?? '#000000')
          .map(n)
          .join(
            ' ',
          )} setrgbcolor ${p.dashed ? '[3 2] 0 setdash ' : '[] 0 setdash '}newpath ${p.points.map((q, i) => `${at(q)} ${i ? 'lineto' : 'moveto'}`).join(' ')}${p.closed ? ' closepath' : ''} ${p.filled ? 'fill' : 'stroke'}`,
    )
    .join('\n');
  // Letters beyond the plain ones have no name every printer knows: they are left as question marks.
  const said = words
    .map(
      (w) =>
        `${rgb(w.colour ?? '#000000')
          .map(n)
          .join(
            ' ',
          )} setrgbcolor gsave /Helvetica findfont ${n(w.height * k * 1.38)} scalefont setfont ${at(w.at)} translate ${n((w.turn * 180) / Math.PI)} rotate 0 0 moveto (${w.text.replace(/[()\\]/g, '\\$&').replace(/[^\u0020-\u007e]/g, '?')}) show grestore`,
    )
    .join('\n');
  return `%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 ${Math.ceil(w)} ${Math.ceil(h)}\n%%HiResBoundingBox: 0 0 ${n(w)} ${n(h)}\n%%Title: (${title.replace(/[()\\]/g, '')})\n%%Creator: (NURBS Studio)\n%%EndComments\n${n((width * 72) / 25.4)} setlinewidth 1 setlinecap 1 setlinejoin\n${body}\n${said ? `${said}\n` : ''}showpage\n%%EOF\n`;
}

/* ------------------------------------------------------------- E57 scans -- */

/** The points of a laser scanner's E57 file: every scan, where its pose puts it. */
export function readE57(bytes: Uint8Array): Imported {
  const word = new TextDecoder('latin1').decode(bytes.subarray(0, 8));
  if (word !== 'ASTM-E57') throw new Error('This is not an E57 file.');
  const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const page = Number(head.getBigUint64(40, true)) || 1024;
  const [xmlAt, xmlLength] = [Number(head.getBigUint64(24, true)), Number(head.getBigUint64(32, true))];
  const inside = page - 4;
  /** Every page ends in four bytes of checksum, which are no part of what is written. */
  const plain = (at: number, length: number): Uint8Array => {
    const out = new Uint8Array(length);
    let done = 0;
    let i = at;
    while (done < length && i < bytes.length) {
      const room = inside - (i % page);
      if (room <= 0) {
        i += page - (i % page);
        continue;
      }
      const n = Math.min(room, length - done);
      out.set(bytes.subarray(i, i + n), done);
      done += n;
      i += n;
    }
    return out;
  };
  const logical = (at: number): number => Math.floor(at / page) * inside + (at % page);
  const physical = (at: number): number => Math.floor(at / inside) * page + (at % inside);
  const x = parseXml(new TextDecoder().decode(plain(xmlAt, xmlLength)));
  const out: Imported = { ...empty(), unit: 1000 };
  const value = (n: XmlNode | undefined, otherwise = 0): number => {
    const v = Number(n?.text.trim());
    return n?.text.trim() && Number.isFinite(v) ? v : otherwise;
  };
  let none = 0;
  for (const [k, scan] of kids(kid(x, 'data3D'), 'vectorChild').entries()) {
    const points = kid(scan, 'points');
    const count = Number(points?.attrs.recordCount ?? 0);
    const fields = kid(points, 'prototype')?.children ?? [];
    if (!points || !count) continue;
    const at = logical(Number(points.attrs.fileOffset));
    const section = plain(physical(at), 32);
    const sv = new DataView(section.buffer);
    const [length, dataAt] = [Number(sv.getBigUint64(8, true)), Number(sv.getBigUint64(16, true))];
    const from = logical(dataAt);
    const data = plain(dataAt, at + length - from);
    const dv = new DataView(data.buffer);
    /** How a field is kept: a real number, or a whole one from its least value up in just enough bits. */
    const kinds = fields.map((f) => {
      const type = f.attrs.type;
      if (type === 'Float') return { bits: f.attrs.precision === 'single' ? 32 : 64, real: true, low: 0, scale: 1, shift: 0 };
      const [low, high] = [Number(f.attrs.minimum ?? -(2 ** 31)), Number(f.attrs.maximum ?? 2 ** 31 - 1)];
      return {
        bits: high > low ? Math.ceil(Math.log2(high - low + 1)) : 0,
        real: false,
        low,
        scale: type === 'ScaledInteger' ? Number(f.attrs.scale ?? 1) : 1,
        shift: type === 'ScaledInteger' ? Number(f.attrs.offset ?? 0) : 0,
      };
    });
    const wanted = ['cartesianX', 'cartesianY', 'cartesianZ', 'sphericalRange', 'sphericalAzimuth', 'sphericalElevation', 'cartesianInvalidState', 'sphericalInvalidState'];
    const columns = new Map<string, Float64Array>();
    fields.forEach((f) => {
      if (wanted.includes(f.name)) columns.set(f.name, new Float64Array(count));
    });
    // The bytes of each field, gathered from the packets they are spread over.
    const streams: Bytes[] = fields.map(() => new Bytes());
    for (let i = 0; i + 4 <= data.length; ) {
      const size = dv.getUint16(i + 2, true) + 1;
      if (data[i] === 1) {
        const n = dv.getUint16(i + 4, true);
        let p = i + 6 + 2 * n;
        for (let s = 0; s < n; s++) {
          const l = dv.getUint16(i + 6 + 2 * s, true);
          streams[s]?.put(data.subarray(p, p + l));
          p += l;
        }
      } else if (data[i] !== 0 && data[i] !== 2) break;
      i += size;
    }
    fields.forEach((f, s) => {
      const column = columns.get(f.name);
      const kind = kinds[s];
      if (!column || !kind) return;
      const b = (streams[s] as Bytes).done();
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      if (kind.real) {
        const step = kind.bits / 8;
        for (let i = 0; i < count && (i + 1) * step <= b.length; i++) column[i] = step === 4 ? v.getFloat32(i * step, true) : v.getFloat64(i * step, true);
        return;
      }
      for (let i = 0; i < count; i++) {
        // Bits follow one another without gaps, the lowest first.
        let value2 = 0;
        for (let got = 0, bit = i * kind.bits; got < kind.bits; ) {
          const [byte, off] = [Math.floor(bit / 8), bit % 8];
          const take = Math.min(8 - off, kind.bits - got);
          value2 += (((b[byte] ?? 0) >> off) & ((1 << take) - 1)) * 2 ** got;
          got += take;
          bit += take;
        }
        column[i] = (value2 + kind.low) * kind.scale + kind.shift;
      }
    });
    const pose = kid(scan, 'pose');
    const q = ['w', 'x', 'y', 'z'].map((n, i) => value(kid(pose, 'rotation', n), i ? 0 : 1)) as [number, number, number, number];
    const t = ['x', 'y', 'z'].map((n) => value(kid(pose, 'translation', n)));
    const [w, a, b, c] = q;
    const m: Matrix = [
      1 - 2 * (b * b + c * c),
      2 * (a * b - w * c),
      2 * (a * c + w * b),
      t[0] as number,
      2 * (a * b + w * c),
      1 - 2 * (a * a + c * c),
      2 * (b * c - w * a),
      t[1] as number,
      2 * (a * c - w * b),
      2 * (b * c + w * a),
      1 - 2 * (a * a + b * b),
      t[2] as number,
      0,
      0,
      0,
      1,
    ];
    const bad = columns.get('cartesianInvalidState') ?? columns.get('sphericalInvalidState');
    const list: number[] = [];
    const [px, py, pz] = ['cartesianX', 'cartesianY', 'cartesianZ'].map((n) => columns.get(n));
    const [r, az, el] = ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'].map((n) => columns.get(n));
    const rgb = ['colorRed', 'colorGreen', 'colorBlue'].map((n) => columns.get(n));
    const limit = (n: string): number => Number(kid(kid(scan, 'colorLimits'), n)?.text) || 255;
    const most = ['colorRedMaximum', 'colorGreenMaximum', 'colorBlueMaximum'].map(limit);
    const colours: number[] = [];
    for (let i = 0; i < count; i++) {
      if (bad?.[i]) continue;
      const p: Vec3 | null =
        px && py && pz
          ? [px[i] as number, py[i] as number, pz[i] as number]
          : r && az && el
            ? [
                (r[i] as number) * Math.cos(el[i] as number) * Math.cos(az[i] as number),
                (r[i] as number) * Math.cos(el[i] as number) * Math.sin(az[i] as number),
                (r[i] as number) * Math.sin(el[i] as number),
              ]
            : null;
      if (!p) continue;
      list.push(...applyMatrix(m, p));
      if (rgb.every(Boolean)) for (let c = 0; c < 3; c++) colours.push(Math.min(1, Math.max(0, (rgb[c]?.[i] as number) / (most[c] as number))));
    }
    if (list.length) out.clouds.push({ name: kid(scan, 'name')?.text.trim() || `scan ${k + 1}`, points: list, ...(colours.length === list.length ? { colours } : {}) });
    else none++;
  }
  if (none) out.left.push(`${none} scan${none === 1 ? '' : 's'} without points`);
  if (!out.clouds.length) throw new Error('This E57 file holds no points.');
  return out;
}

/** Files out of NURBS Studio written here by hand: OBJ (meshes, and curves as lines) and binary STL. */
import type { NurbsCurve } from './core';
import { curvePolyline } from './core';

/* ------------------------------------------------------------------ OBJ -- */

export interface MeshItem {
  readonly name: string;
  /** Corners (x, y, z after x, y, z), triangles by corner number, and a normal for each corner if there are any. */
  readonly mesh: {
    readonly positions: ArrayLike<number>;
    readonly indices: ArrayLike<number>;
    readonly normals?: ArrayLike<number>;
    /** Faces of more than three corners, when it has any: rings of corner numbers that cover the same triangles. */
    readonly faces?: readonly (readonly number[])[];
  };
}

export function writeObj(meshes: readonly MeshItem[], curves: readonly { readonly name: string; readonly curve: NurbsCurve }[] = []): string {
  const out: string[] = ['# NURBS Studio'];
  let base = 1;
  for (const m of meshes) {
    out.push(`o ${m.name.replace(/\s+/g, '_') || 'object'}`);
    const pos = m.mesh.positions;
    const nor = m.mesh.normals && m.mesh.normals.length === pos.length ? m.mesh.normals : null;
    for (let i = 0; i < pos.length; i += 3) out.push(`v ${fmt(pos[i] as number)} ${fmt(pos[i + 1] as number)} ${fmt(pos[i + 2] as number)}`);
    if (nor) for (let i = 0; i < nor.length; i += 3) out.push(`vn ${fmt(nor[i] as number)} ${fmt(nor[i + 1] as number)} ${fmt(nor[i + 2] as number)}`);
    const idx = m.mesh.indices;
    const face = (ring: readonly number[]) => out.push(`f ${ring.map((v) => (nor ? `${v + base}//${v + base}` : v + base)).join(' ')}`);
    if (m.mesh.faces?.length) for (const f of m.mesh.faces) face(f);
    else for (let i = 0; i < idx.length; i += 3) face([idx[i] as number, idx[i + 1] as number, idx[i + 2] as number]);
    base += pos.length / 3;
  }
  for (const c of curves) {
    out.push(`o ${c.name.replace(/\s+/g, '_') || 'curve'}`);
    const pts = curvePolyline(c.curve);
    for (const p of pts) out.push(`v ${fmt(p[0])} ${fmt(p[1])} ${fmt(p[2])}`);
    out.push(`l ${pts.map((_, i) => base + i).join(' ')}`);
    base += pts.length;
  }
  return `${out.join('\n')}\n`;
}

const fmt = (x: number) => Number(x.toFixed(6)).toString();

/* ------------------------------------------------------------------ STL -- */

export function writeStl(meshes: readonly MeshItem[]): Uint8Array {
  const count = meshes.reduce((n, m) => n + m.mesh.indices.length / 3, 0);
  const buf = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buf);
  const header = 'NURBS Studio binary STL';
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i));
  view.setUint32(80, count, true);
  let o = 84;
  for (const m of meshes) {
    const p = m.mesh.positions;
    const idx = m.mesh.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const a = (idx[t] as number) * 3;
      const b = (idx[t + 1] as number) * 3;
      const c = (idx[t + 2] as number) * 3;
      const ux = (p[b] as number) - (p[a] as number);
      const uy = (p[b + 1] as number) - (p[a + 1] as number);
      const uz = (p[b + 2] as number) - (p[a + 2] as number);
      const vx = (p[c] as number) - (p[a] as number);
      const vy = (p[c + 1] as number) - (p[a + 1] as number);
      const vz = (p[c + 2] as number) - (p[a + 2] as number);
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      for (const v of [nx, ny, nz]) {
        view.setFloat32(o, v, true);
        o += 4;
      }
      for (const k of [a, b, c])
        for (let d = 0; d < 3; d++) {
          view.setFloat32(o, p[k + d] as number, true);
          o += 4;
        }
      view.setUint16(o, 0, true);
      o += 2;
    }
  }
  return new Uint8Array(buf);
}

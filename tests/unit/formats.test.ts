/** Files of other programs: each format is written and read back, and read from samples written by hand. */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { curveLength } from '../../src/lib/nurbs/core';
import { writeStl } from '../../src/lib/nurbs/export';
import {
  movedMesh,
  read3mf,
  readByName,
  readGltf,
  readObj,
  readOff,
  readPly,
  readPointList,
  readStl,
  triangulate,
  write3mf,
  writeGlb,
  writePly,
  writePointList,
  writeStlText,
} from '../../src/lib/nurbs/formats';
import { isClosedMesh, meshArea, meshVolume, type TriMesh } from '../../src/lib/nurbs/mesh';

/** A box from the origin, as twelve triangles facing outwards. */
const box = (x: number, y: number, z: number): TriMesh => ({
  positions: [0, 0, 0, x, 0, 0, x, y, 0, 0, y, 0, 0, 0, z, x, 0, z, x, y, z, 0, y, z],
  indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
});
const volume = (m: TriMesh): number => meshVolume(m).volume;

describe('mesh files', () => {
  it('writes STL, binary and text, and reads both back as the same closed solid', () => {
    const b = box(10, 20, 30);
    const binary = readStl(writeStl([{ name: 'box', mesh: b }]), 'box');
    expect(binary.meshes).toHaveLength(1);
    expect(binary.meshes[0]?.mesh.positions).toHaveLength(24);
    expect(isClosedMesh(binary.meshes[0]?.mesh as TriMesh)).toBe(true);
    expect(volume(binary.meshes[0]?.mesh as TriMesh)).toBeCloseTo(6000, 6);
    const text = writeStlText([
      { name: 'first box', mesh: b },
      { name: 'second', mesh: movedMesh(b, [1, 0, 0, 50, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) },
    ]);
    const two = readStl(strToU8(text));
    expect(two.meshes.map((m) => m.name)).toEqual(['first_box', 'second']);
    expect(volume(two.meshes[1]?.mesh as TriMesh)).toBeCloseTo(6000, 6);
    expect(Math.min(...((two.meshes[1]?.mesh.positions ?? []).filter((_, i) => i % 3 === 0) as number[]))).toBe(50);
    expect(() => readStl(strToU8('not a mesh at all'))).toThrow(/not an STL/);
  });

  it('writes 3MF with shared corners, names, colours and units, and reads it back', () => {
    const bytes = write3mf(
      [
        { name: 'box <1>', mesh: box(10, 20, 30), colour: '#ff8800' },
        { name: 'slab', mesh: box(5, 5, 1) },
      ],
      'millimeter',
      'Two boxes',
    );
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels']);
    const xml = strFromU8(files['3D/3dmodel.model'] as Uint8Array);
    expect(xml).toContain('name="box &lt;1&gt;"');
    expect(xml.match(/<vertex /g)).toHaveLength(16);
    expect(xml.match(/<triangle /g)).toHaveLength(24);
    const back = read3mf(bytes);
    expect(back.unit).toBe(1);
    expect(back.meshes.map((m) => [m.name, m.colour])).toEqual([
      ['box <1>', '#ff8800'],
      ['slab', undefined],
    ]);
    expect(volume(back.meshes[0]?.mesh as TriMesh)).toBeCloseTo(6000, 6);
    expect(isClosedMesh(back.meshes[0]?.mesh as TriMesh)).toBe(true);
  });

  it('reads a 3MF whose parts are placed by components and build items, in inches', () => {
    const model = `<?xml version="1.0"?><model unit="inch" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>
      <object id="1" type="model" name="tetra"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/><vertex x="0" y="0" z="1"/></vertices>
      <triangles><triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="1" v2="2" v3="3"/><triangle v1="2" v2="0" v3="3"/></triangles></mesh></object>
      <object id="2" type="model"><components><component objectid="1" transform="1 0 0 0 1 0 0 0 1 10 0 0"/><component objectid="1"/></components></object>
      </resources><build><item objectid="2" transform="2 0 0 0 2 0 0 0 2 0 0 5"/></build></model>`;
    const r = read3mf(zipSync({ '3D/3dmodel.model': strToU8(model) }));
    expect(r.unit).toBe(25.4);
    expect(r.meshes).toHaveLength(2);
    // Moved 10 along x inside its parent, then the whole doubled and raised 5.
    expect(r.meshes[0]?.mesh.positions.slice(0, 6)).toEqual([20, 0, 5, 22, 0, 5]);
    expect(r.meshes[1]?.mesh.positions.slice(0, 6)).toEqual([0, 0, 5, 2, 0, 5]);
    expect(volume(r.meshes[0]?.mesh as TriMesh)).toBeCloseTo(8 / 6, 9);
    expect(() => read3mf(strToU8('plain text'))).toThrow(/not a 3MF/);
  });

  it('reads OBJ: quads, corners counted back from the end, groups, lines and points', () => {
    const r = readObj(`# a box and a line
o box
v 0 0 0
v 1 0 0
v 1 1 0
v 0 1 0
v 0 0 1
v 1 0 1
v 1 1 1
v 0 1 1
f 1 4 3 2
f 5/1/1 6/2/1 7/3/1 8/4/1
f 1 2 6 5
f 2 3 7 6
f 3 4 8 7
f -5 -8 -4 -1
g wire
v 5 5 5
v 6 5 5
l 9 10
p 9
`);
    expect(r.meshes).toHaveLength(1);
    expect(r.meshes[0]?.name).toBe('box');
    expect(isClosedMesh(r.meshes[0]?.mesh as TriMesh)).toBe(true);
    expect(volume(r.meshes[0]?.mesh as TriMesh)).toBeCloseTo(1, 9);
    expect(r.curves).toHaveLength(1);
    expect(curveLength(r.curves[0]?.curve as never)).toBeCloseTo(1, 9);
    expect(r.points).toEqual([[5, 5, 5]]);
    expect(readObj('v 1 2 3\nv 4 5 6\n').clouds[0]?.points).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('writes PLY and reads it back; reads text PLY with a quad, and a cloud of points', () => {
    const back = readPly(
      writePly([
        { name: 'a', mesh: box(1, 2, 3) },
        { name: 'b', mesh: movedMesh(box(1, 1, 1), [1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) },
      ]),
    );
    expect(back.meshes).toHaveLength(1);
    expect(volume(back.meshes[0]?.mesh as TriMesh)).toBeCloseTo(7, 5);
    const quad = readPly(
      strToU8(
        'ply\nformat ascii 1.0\ncomment hand made\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nelement face 1\nproperty list uchar int vertex_index\nend_header\n0 0 0 255\n2 0 0 255\n2 3 0 255\n0 3 0 255\n4 0 1 2 3\n',
      ),
    );
    expect(meshArea(quad.meshes[0]?.mesh as TriMesh)).toBeCloseTo(6, 9);
    const big = new Uint8Array([...strToU8('ply\nformat binary_big_endian 1.0\nelement vertex 2\nproperty double x\nproperty double y\nproperty double z\nend_header\n'), ...new Uint8Array(48)]);
    new DataView(big.buffer).setFloat64(big.length - 48, 1.5, false);
    new DataView(big.buffer).setFloat64(big.length - 8, -2, false);
    expect(readPly(big).clouds[0]?.points).toEqual([1.5, 0, 0, 0, 0, -2]);
    expect(() => readPly(strToU8('plyy'))).toThrow(/not a PLY/);
  });

  it('writes GLB upright and in metres for other programs, and reads its own files back unchanged', () => {
    const bytes = writeGlb([{ name: 'box', mesh: box(10, 20, 30), colour: '#3366cc' }], 1);
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(8, true)).toBe(bytes.length);
    const json = JSON.parse(strFromU8(bytes.subarray(20, 20 + view.getUint32(12, true))));
    // The model's z (up) becomes glTF's y, and millimetres become metres.
    expect(json.nodes[0].matrix).toEqual([0.001, 0, 0, 0, 0, 0, -0.001, 0, 0, 0.001, 0, 0, 0, 0, 0, 1]);
    expect(json.accessors[0].max).toEqual([10, 20, 30]);
    const back = readGltf(bytes, 1);
    expect(back.meshes[0]?.name).toBe('box');
    expect(back.meshes[0]?.colour).toBe('#3366cc');
    const p = back.meshes[0]?.mesh.positions as number[];
    expect(Math.max(...p.filter((_, i) => i % 3 === 2))).toBeCloseTo(30, 4);
    expect(Math.max(...p.filter((_, i) => i % 3 === 1))).toBeCloseTo(20, 4);
    expect(volume(back.meshes[0]?.mesh as TriMesh)).toBeCloseTo(6000, 2);
    // Into a model kept in metres the same file comes in a thousand times smaller.
    expect(volume(readGltf(bytes, 1000).meshes[0]?.mesh as TriMesh)).toBeCloseTo(6e-6, 12);
    // A text glTF with its data inside, a triangle without an index list, moved by its node.
    const tri = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const uri = `data:application/octet-stream;base64,${btoa(String.fromCharCode(...new Uint8Array(tri.buffer)))}`;
    const gltf = {
      asset: { version: '2.0' },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, translation: [0, 2, 0], scale: [2, 2, 2] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      buffers: [{ uri, byteLength: 36 }],
    };
    const t = readGltf(strToU8(JSON.stringify(gltf)), 1000);
    // glTF's y is up: two metres up, doubled.
    expect(t.meshes[0]?.mesh.positions.map((v) => Number(v.toFixed(6)))).toEqual([0, 0, 2, 2, 0, 2, 0, 0, 4]);
    expect(() => readGltf(strToU8('{"nothing":1}'))).toThrow(/not a glTF/);
  });

  it('reads OFF and lists of points, and writes points', () => {
    const off = readOff('OFF\n# a square\n4 1 0\n0 0 0\n1 0 0\n1 1 0\n0 1 0\n4 0 1 2 3\n');
    expect(meshArea(off.meshes[0]?.mesh as TriMesh)).toBeCloseTo(1, 12);
    const pts = readPointList('x,y,z\n1,2,3\n4;5;6\n7 8 9 255 0 0\nrubbish\n');
    expect(pts.clouds[0]?.points).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(writePointList([1, 2, 3, 4.5, 0, -1], ',')).toBe('1,2,3\n4.5,0,-1\n');
    expect(() => readPointList('nothing here')).toThrow(/No points/);
  });

  it('cuts polygons with dents into triangles without covering the dent', () => {
    // An L: a 2 by 2 square with one quarter missing.
    const l: [number, number, number][] = [
      [0, 0, 0],
      [2, 0, 0],
      [2, 1, 0],
      [1, 1, 0],
      [1, 2, 0],
      [0, 2, 0],
    ];
    const t = triangulate(l);
    expect(t).toHaveLength(12);
    expect(meshArea({ positions: l.flat(), indices: t })).toBeCloseTo(3, 12);
    // The same polygon the other way round, and standing upright.
    const up = [...l].reverse().map(([x, y]) => [0, x, y] as [number, number, number]);
    expect(meshArea({ positions: up.flat(), indices: triangulate(up) })).toBeCloseTo(3, 12);
  });

  it('chooses the reader by the file name', () => {
    expect(readByName('part.STL', writeStl([{ name: 'b', mesh: box(1, 1, 1) }])).meshes[0]?.name).toBe('part');
    expect(readByName('scan.xyz', strToU8('1 2 3\n')).clouds[0]?.name).toBe('scan');
    expect(() => readByName('a.xyzzy', new Uint8Array())).toThrow(/cannot be read/);
  });
});

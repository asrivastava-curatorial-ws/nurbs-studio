/** Where the pointer aims: Ortho at any angle, guides, SmartTrack, drags by hand, the gumball's frame, picking on meshes and their parts. */
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/lib/nurbs/core';
import { boxCage } from '../../src/lib/nurbs/subd';
import {
  dragAlongPolygon,
  dragNormal,
  dragPoint,
  dragStrength,
  guidesCross,
  gumballFrame,
  onGuide,
  orthoStep,
  partNear,
  pickOnMesh,
  rayLine,
  rayMesh,
  rayPlane,
  squared,
  trackPoint,
  WORLD_FRAME,
} from '../../src/studio/aim';

const XY = { o: [0, 0, 0] as Vec3, x: [1, 0, 0] as Vec3, y: [0, 1, 0] as Vec3, z: [0, 0, 1] as Vec3 };
const near = (a: readonly number[] | null | undefined, b: readonly number[]) => expect(a?.map((v) => Number(v.toFixed(9)))).toEqual(b.map((v) => Number(v.toFixed(9))));

describe('rays', () => {
  it('meet planes and come nearest lines where the eye expects', () => {
    near(rayPlane({ origin: [1, 2, 10], direction: [0, 0, -1] }, [0, 0, 3], [0, 0, 1]), [1, 2, 3]);
    expect(rayPlane({ origin: [0, 0, 1], direction: [1, 0, 0] }, [0, 0, 0], [0, 0, 1])).toBeNull();
    // Looking straight down at 4,7: the nearest point of the x axis is below 4.
    near(rayLine({ origin: [4, 7, 10], direction: [0, 0, -1] }, [0, 0, 0], [1, 0, 0]), [4, 0, 0]);
  });

  it('pick the first face of a mesh they pass through, and lift the point off it towards the eye', () => {
    // Two sheets of two triangles each, at z = 0 and z = 5.
    const positions = [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 5, 10, 0, 5, 10, 10, 5, 0, 10, 5];
    const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
    const down = { origin: [3, 4, 20] as Vec3, direction: [0, 0, -1] as Vec3 };
    near(rayMesh(down, positions, indices)?.point, [3, 4, 5]);
    near(rayMesh(down, positions, indices)?.normal, [0, 0, 1]);
    near(pickOnMesh(down, positions, indices, 0.5), [3, 4, 5.5]);
    // From below, the lower sheet is met first, and "off the face" is downwards.
    near(pickOnMesh({ origin: [3, 4, -20], direction: [0, 0, 1] }, positions, indices, 0.5), [3, 4, -0.5]);
    expect(rayMesh({ origin: [30, 4, 20], direction: [0, 0, -1] }, positions, indices)).toBeNull();
  });
});

describe('Ortho', () => {
  it('holds the pointer to the axes at 90 degrees', () => {
    near(orthoStep([7, 2, 0], [0, 0, 0]), [7, 0, 0]);
    near(orthoStep([-1, 6, 0], [0, 0, 0]), [0, 6, 0]);
    near(orthoStep([3, -9, 0], [1, 1, 4]), [1, -9, 4]);
  });

  it('holds it to directions any angle apart', () => {
    // 45 degrees: a pointer at 10, 9 is nearest the diagonal, and as far along it as it reaches.
    near(orthoStep([10, 9, 0], [0, 0, 0], 45), [9.5, 9.5, 0]);
    // 30 degrees: 10, 5 lies nearest the direction at 30 degrees.
    const p = orthoStep([10, 5, 0], [0, 0, 0], 30);
    expect(Math.atan2(p[1], p[0]) * (180 / Math.PI)).toBeCloseTo(30, 9);
    near(orthoStep([0, 0, 0], [0, 0, 0], 30), [0, 0, 0]);
  });
});

describe('guides and SmartTrack', () => {
  it('bring a point on to a guide, and find where two guides cross', () => {
    near(onGuide({ origin: [0, 5, 0], direction: [2, 0, 0] }, [7, 9, 0]), [7, 5, 0]);
    near(guidesCross({ origin: [0, 5, 0], direction: [1, 0, 0] }, { origin: [3, 0, 0], direction: [0, 1, 0] }), [3, 5, 0]);
    expect(guidesCross({ origin: [0, 5, 0], direction: [1, 0, 0] }, { origin: [0, 0, 0], direction: [1, 0, 0] })).toBeNull();
    // Lines that pass one another without meeting do not cross.
    expect(guidesCross({ origin: [0, 5, 0], direction: [1, 0, 0] }, { origin: [3, 0, 4], direction: [0, 1, 0] })).toBeNull();
  });

  it('lines a point up with points picked before', () => {
    // Near the height of the first point: brought level with it.
    const level = trackPoint([8, 4.9, 0], [[2, 5, 0]], XY, 0.3);
    near(level?.point, [8, 5, 0]);
    expect(level?.lines).toHaveLength(1);
    // Level with one point and upright over another: their crossing.
    const both = trackPoint(
      [6.1, 4.9, 0],
      [
        [2, 5, 0],
        [6, 1, 0],
      ],
      XY,
      0.3,
    );
    near(both?.point, [6, 5, 0]);
    expect(both?.lines).toHaveLength(2);
    expect(trackPoint([8, 3, 0], [[2, 5, 0]], XY, 0.3)).toBeNull();
    // On the point itself there is nothing to line up with.
    expect(trackPoint([2.1, 5, 0], [[2, 5, 0]], XY, 0.3)).toBeNull();
  });
});

describe('drags by hand', () => {
  const down = { origin: [4, 6, 50] as Vec3, direction: [0, 0, -1] as Vec3 };
  it('stay in the plane the drag mode names', () => {
    near(dragNormal('CPlane', XY, [0, 0, 1]), [0, 0, 1]);
    near(dragNormal('World', { ...XY, z: [0, 1, 0] }, [0.3, 0.3, 0.9]), [0, 0, 1]);
    near(dragNormal('View', XY, [0, 3, 4]), [0, 0.6, 0.8]);
    // A control point of a surface is dragged in the plane the surface lies in there.
    near(dragNormal('UVN', XY, [0, 1, 1], [0, 2, 0]), [0, 1, 0]);
    // A plane seen edge on gives way to the view's own.
    near(dragNormal('World', XY, [1, 0, 0]), [1, 0, 0]);
  });

  it('move as the pointer does, or less at a lower strength', () => {
    near(dragPoint(down, [0, 0, 2], [0, 0, 1]), [4, 6, 2]);
    near(dragPoint(down, [0, 0, 2], [0, 0, 1], 0.5), [2, 3, 2]);
    expect(dragStrength(50)).toBe(0.5);
    expect(dragStrength(0)).toBe(1);
    expect(dragStrength(500)).toBe(1);
  });

  it('follow the control polygon when asked to', () => {
    // The polygon runs along x and along the diagonal: the pointer went mostly along x.
    near(
      dragAlongPolygon(
        { origin: [5, 1, 50], direction: [0, 0, -1] },
        [0, 0, 0],
        [
          [2, 0, 0],
          [1, 1, 0],
        ],
        [0, 0, 1],
      ),
      [5, 0, 0],
    );
    near(
      dragAlongPolygon(
        { origin: [5, 5, 50], direction: [0, 0, -1] },
        [0, 0, 0],
        [
          [2, 0, 0],
          [1, 1, 0],
        ],
        [0, 0, 1],
      ),
      [5, 5, 0],
    );
  });
});

describe('the gumball', () => {
  it('stands as its alignment says', () => {
    const front = { o: [0, 0, 0] as Vec3, x: [1, 0, 0] as Vec3, y: [0, 0, 1] as Vec3, z: [0, -1, 0] as Vec3 };
    const view = { right: [0, 1, 0] as Vec3, up: [0, 0, 1] as Vec3, towards: [1, 0, 0] as Vec3 };
    expect(gumballFrame('World', front, view, null)).toBe(WORLD_FRAME);
    expect(gumballFrame('CPlane', front, view, null).map((v) => v.join())).toEqual(['1,0,0', '0,0,1', '0,-1,0']);
    expect(gumballFrame('View', front, view, null).map((v) => v.join())).toEqual(['0,1,0', '0,0,1', '1,0,0']);
    const own = squared([1, 1, 0], [0, 1, 0]);
    expect(gumballFrame('Object', front, view, own)).toBe(own);
    expect(gumballFrame('Object', front, view, null)).toBe(WORLD_FRAME);
    near(own?.[1], [-Math.SQRT1_2, Math.SQRT1_2, 0]);
    expect(squared([1, 0, 0], [2, 0, 0])).toBeNull();
  });
});

describe('the part of a mesh under a click', () => {
  // A box cage 10 a side: 8 corners, 6 faces.
  const cage = boxCage([0, 0, 0], [10, 10, 10], 1);
  const poly = { vertices: cage.vertices.map((v) => [...v] as Vec3), faces: cage.faces.map((f) => [...f]) };
  const all = { faces: true, edges: true, vertices: true };
  const top = (f: number) => (poly.faces[f] as number[]).every((v) => (poly.vertices[v] as Vec3)[2] === 10);

  it('is the corner, the edge or the face, whichever the click is closest to', () => {
    const corner = partNear(poly, [9.8, 9.9, 10], 0.5, all);
    expect(corner?.vertex !== undefined && (poly.vertices[corner.vertex] as Vec3).join()).toBe('10,10,10');
    const edge = partNear(poly, [5, 9.8, 10], 0.5, all);
    expect(edge?.edge?.map((v) => (poly.vertices[v] as Vec3)[1])).toEqual([10, 10]);
    const face = partNear(poly, [5, 5, 10], 0.5, all);
    expect(face?.face !== undefined && top(face.face)).toBe(true);
  });

  it('leaves out the kinds that may not be picked', () => {
    // At a corner with corners and edges barred, the face is taken.
    const face = partNear(poly, [9.8, 9.9, 10], 0.5, { faces: true, edges: false, vertices: false });
    expect(face?.face !== undefined && top(face.face)).toBe(true);
    expect(partNear(poly, [5, 5, 10], 0.5, { faces: false, edges: true, vertices: true })).toBeNull();
    expect(partNear(poly, [9.8, 9.9, 10], 0.5, { faces: false, edges: true, vertices: false })?.edge).toBeDefined();
  });
});

describe('viewports and cameras', () => {
  it('tiles panes evenly, and leaves floating ones where they are', async () => {
    const { redocked, tiled } = await import('../../src/studio/aim');
    expect(tiled(1)).toEqual([{ x: 0, y: 0, w: 1, h: 1 }]);
    expect(tiled(4).map((p) => `${p.x} ${p.y} ${p.w} ${p.h}`)).toEqual(['0 0 0.5 0.5', '0.5 0 0.5 0.5', '0 0.5 0.5 0.5', '0.5 0.5 0.5 0.5']);
    // Three: two above, and the third the whole width below.
    expect(tiled(3).map((p) => `${p.x} ${p.y} ${p.w} ${p.h}`)).toEqual(['0 0 0.5 0.5', '0.5 0 0.5 0.5', '0 0.5 1 0.5']);
    for (const n of [1, 2, 3, 5, 7, 9]) expect(tiled(n).reduce((s, p) => s + p.w * p.h, 0)).toBeCloseTo(1, 12);
    const float = { x: 0.6, y: 0.1, w: 0.3, h: 0.3, floating: true, z: 2 };
    const out = redocked([{ x: 0, y: 0, w: 0.2, h: 0.2 }, float, { x: 0, y: 0, w: 0.2, h: 0.2 }]);
    expect(out[1]).toBe(float);
    expect(out[0]).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
    expect(out[2]).toEqual({ x: 0.5, y: 0, w: 0.5, h: 1 });
  });

  it('knows which standard plane faces the eye', async () => {
    const { planeFacing } = await import('../../src/studio/aim');
    expect(planeFacing([0, 0, 1])).toBe('Top');
    expect(planeFacing([0.3, -0.4, 0.8])).toBe('Top');
    expect(planeFacing([0, 0, -1])).toBe('Bottom');
    expect(planeFacing([0.1, -1, 0.2])).toBe('Front');
    expect(planeFacing([0.1, 1, 0.2])).toBe('Back');
    expect(planeFacing([1, 0.2, 0.3])).toBe('Right');
    expect(planeFacing([-1, 0.2, 0.3])).toBe('Left');
  });

  it('finds the camera that shows points of the model where they were seen', async () => {
    const { matchCamera } = await import('../../src/studio/aim');
    const position: Vec3 = [35, -60, 28];
    const unitOf = (v: Vec3): Vec3 => {
      const l = Math.hypot(v[0], v[1], v[2]);
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    const along = unitOf([-35, 60, -20]);
    const right = unitOf([along[1], -along[0], 0]);
    const up: Vec3 = [right[1] * along[2] - right[2] * along[1], right[2] * along[0] - right[0] * along[2], right[0] * along[1] - right[1] * along[0]];
    const f = 35 / 12;
    const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const points: Vec3[] = [
      [0, 0, 0],
      [12, 0, 0],
      [12, 9, 0],
      [0, 9, 4],
      [3, 2, 11],
      [9, 7, 6],
      [-4, 5, 2],
    ];
    const pairs = points.map((model) => {
      const d: Vec3 = [model[0] - position[0], model[1] - position[1], model[2] - position[2]];
      return { model, seen: [(f * dot(d, right)) / dot(d, along), (f * dot(d, up)) / dot(d, along)] as [number, number] };
    });
    const found = matchCamera(pairs);
    expect(found).not.toBeNull();
    near(found?.position, position);
    expect(found?.lens).toBeCloseTo(35, 6);
    near(found?.up, up);
    expect(found?.error ?? 1).toBeLessThan(1e-8);
    // Too few pairs, or points all in one plane, pin nothing down.
    expect(matchCamera(pairs.slice(0, 5))).toBeNull();
    const flat = matchCamera(pairs.map((p) => ({ ...p, model: [p.model[0], p.model[1], 0] as Vec3 })));
    expect(flat === null || flat.error > 1e-3 || !Number.isFinite(flat.lens)).toBe(true);
  });
});

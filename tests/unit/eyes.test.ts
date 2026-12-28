/** The views of a session with no window: they look where the same lines would have the window's look. */
import { beforeAll, describe, expect, it } from 'vitest';
import { Driver, unseenHost } from '../../src/automation/driver';
import { cross, dist, dot, length, sub, unit, type Vec3 } from '../../src/lib/nurbs/core';
import { occt } from '../../src/lib/nurbs/occt';
import { COMMAND_BY_NAME, findCommands } from '../../src/studio/commands';
import { Session } from '../../src/studio/session';
import { loadOcct } from './helpers';

beforeAll(async () => {
  await loadOcct();
}, 120_000);

function unseen() {
  let session: Session | null = null;
  session = new Session(
    COMMAND_BY_NAME,
    unseenHost(() => session),
    (op, args) => occt(op, args),
    findCommands,
  );
  const driver = new Driver(session);
  return {
    session,
    driver,
    view: session.host.view,
    async type(...lines: string[]) {
      const done = await driver.run(lines);
      expect(done.error ?? '', lines.join(' | ')).toBe('');
      return done;
    },
  };
}
const back = (c: { position: Vec3; target: Vec3 }): Vec3 => sub(c.position, c.target);
const near = (a: Vec3, b: Vec3, digits = 6) => {
  a.forEach((x, i) => {
    expect(x).toBeCloseTo(b[i] as number, digits);
  });
};
/** How much of the picture a box takes up, and whether all of it is in the picture. */
function framing(d: ReturnType<typeof unseen>, min: Vec3, max: Vec3, v?: number) {
  const [w, h] = d.view.size(v);
  const at = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => d.view.screenOf([k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]], v) as [number, number]);
  const [xs, ys] = [at.map((p) => p[0]), at.map((p) => p[1])];
  return {
    whole: Math.min(...xs) >= 0 && Math.max(...xs) <= w && Math.min(...ys) >= 0 && Math.max(...ys) <= h,
    part: Math.max((Math.max(...xs) - Math.min(...xs)) / w, (Math.max(...ys) - Math.min(...ys)) / h),
  };
}

describe('views without a window', () => {
  it('look at the whole model until they are told where to look', async () => {
    const d = unseen();
    await d.type('Box 100,0,0 140,10,0 5');
    for (const v of [0, 1, 2, 3]) {
      const f = framing(d, [100, 0, 0], [140, 10, 5], v);
      expect(f.whole).toBe(true);
      expect(f.part).toBeGreaterThan(0.8);
    }
    // What comes later is taken in as well; from another side too.
    await d.type('Box 0,0,0 10,10,0 80', 'SetView Front');
    expect(d.view.name()).toBe('Front');
    near(unit(back(d.view.camera())), [0, -1, 0]);
    expect(framing(d, [0, 0, 0], [140, 10, 80])).toMatchObject({ whole: true });
    // Told where to look, they stay there.
    await d.type('SelLast', 'ZoomSelected', 'Box 500,0,0 510,10,0 5');
    expect(framing(d, [0, 0, 0], [10, 10, 80]).part).toBeGreaterThan(0.8);
  });

  it('zoom, slide and turn as the window’s do, and go back', async () => {
    const d = unseen();
    await d.type('Box 0,0,0 10,10,0 10');
    const a = d.view.camera();
    const far = dist(a.position, a.target);
    await d.type('Zoom In');
    expect(dist(d.view.camera().position, a.target)).toBeCloseTo(far / 2, 9);
    await d.type('Zoom Factor 0.25', 'UndoView');
    expect(dist(d.view.camera().position, a.target)).toBeCloseTo(far / 2, 9);
    await d.type('UndoView');
    near(d.view.camera().position, a.position);
    await d.type('RedoView', 'UndoView', 'Pan Right 0.25');
    const slid = d.view.camera();
    near(back(slid), back(a));
    expect(dot(sub(slid.target, a.target), back(a))).toBeCloseTo(0, 6);
    // A quarter of the width of what is seen.
    expect(length(sub(slid.target, a.target))).toBeCloseTo((0.25 * 2 * far * 12 * (1280 / 720)) / a.lens, 6);
    await d.type('Pan Left 0.25', 'RotateView Left 90');
    const turned = back(d.view.camera());
    expect(turned[2]).toBeCloseTo(back(a)[2], 6);
    expect(length(cross([turned[0], turned[1], 0], [-back(a)[1], back(a)[0], 0]))).toBeCloseTo(0, 6);
    await d.type('SetView Top', 'Zoom Extents');
    expect(d.view.isParallel()).toBe(true);
    const half = d.view.camera().half;
    await d.type('Zoom In');
    expect(d.view.camera().half).toBeCloseTo(half / 2, 9);
  });

  it('measure and select as they see', async () => {
    const d = unseen();
    await d.type('Point 1,1,0', 'Point 5,5,0', 'Point 20,20,0', 'SetView Top', 'SelWindow 0,0,0 10,10,0');
    expect(d.session.selected.size).toBe(2);
    // A point of the screen and the point of the model under it.
    const p = d.view.screenOf([5, 5, 0]) as [number, number];
    near(d.view.worldAt(p[0], p[1]), [5, 5, 0]);
    await d.type('SelNone', 'SetView Perspective');
    const q = d.view.screenOf([20, 20, 0]) as [number, number];
    const w = d.view.worldAt(q[0], q[1]);
    const c = d.view.camera();
    // On the line of sight through it.
    near(unit(sub(w, c.position)), unit(sub([20, 20, 0], c.position)));
  });

  it('cut with curves along the line of sight in a parallel view, and square to a flat curve in perspective', async () => {
    const d = unseen();
    // A ring in front of a box: seen from the front it cuts a tube through it, although it lies before it.
    await d.type('Box 0,0,0 20,20,0 20', 'SetView Front', 'Circle w10,-5,10 4', 'BooleanSplit #1 Enter #2 Enter');
    const volumes = d.session.doc.objects.flatMap((o) => (o.brep ? [o.brep.volume] : [])).sort((x, y) => x - y);
    expect(volumes).toHaveLength(2);
    expect(volumes[0]).toBeCloseTo(Math.PI * 16 * 20, 3);
    const e = unseen();
    await e.type('Box 0,0,0 20,20,0 20', 'Circle 10,10,-5 4', 'BooleanSplit #1 Enter #2 Enter');
    const cut = e.session.doc.objects.flatMap((o) => (o.brep ? [o.brep.volume] : [])).sort((x, y) => x - y);
    expect(cut).toHaveLength(2);
    expect(cut[0]).toBeCloseTo(Math.PI * 16 * 20, 3);
  });
});

/** RenderBlowup: the script Blender runs renders only a window of the frame, enlarged so the window is as wide as the picture was to be. */
import { describe, expect, it } from 'vitest';
import { blenderScript, DEFAULT_RENDER, rendered } from '../../src/studio/render';

const CAMERA: Parameters<typeof blenderScript>[0] = { position: [0, -10, 5], target: [0, 0, 0], up: [0, 0, 1], half: 5, parallel: false, lens: 35 };

describe('rendering a window of the view', () => {
  it('hands Blender the window and lets it crop to it', () => {
    const script = blenderScript(CAMERA, { ...DEFAULT_RENDER, region: [0.25, 0.5, 0.75, 1] }, 1, null);
    expect(script).toContain('"region":[0.25,0.5,0.75,1]');
    expect(script).toMatch(/scene\.render\.use_border = True/);
    expect(script).toMatch(/scene\.render\.use_crop_to_border = True/);
    expect(script).toMatch(/grow = 1\.0 \/ max\(1e-6, REGION\[2\] - REGION\[0\]\)/);
  });

  it('renders the whole frame when no window is given', () => {
    const script = blenderScript(CAMERA, DEFAULT_RENDER, 1, null);
    // The window is written as none, and the lines that crop run only when there is one.
    expect(script).toMatch(/"region": ?null/);
    expect(script).toMatch(/REGION = CFG\.get\('region'\)\nif REGION:/);
  });
});

describe('what is in a render', () => {
  const at = (kind: string, more: object) => ({ id: kind, kind, layer: 'Default', ...more }) as never;
  const model = [at('surface', { surface: {} }), at('curve', { curve: {} }), at('note', { note: {} }), at('point', { point: [0, 0, 0] }), at('mesh', { mesh: {}, hidden: true })];
  it('takes shapes only, and curves and annotations where the settings ask for them', () => {
    const kinds = (s: Partial<typeof DEFAULT_RENDER>) =>
      rendered(model, { ...DEFAULT_RENDER, ...s })
        .map((o) => o.kind)
        .join();
    expect(kinds({})).toBe('surface');
    expect(kinds({ curves: true })).toBe('surface,curve');
    expect(kinds({ curves: true, notes: true })).toBe('surface,curve,note');
  });
});

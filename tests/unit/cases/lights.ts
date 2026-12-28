import type { ModelObject } from '../../../src/lib/nurbs/model';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const lamp = (d: D, i = -1) => (i < 0 ? d.objects('light').at(i) : d.objects('light')[i])?.light as NonNullable<ModelObject['light']>;
const near = (a: readonly number[] | undefined, b: readonly number[], eps = 1e-6): boolean => a !== undefined && a.length === b.length && a.every((v, i) => Math.abs(v - (b[i] as number)) < eps);

const BOX = ['Box -5,-5,0 5,5,0 10'];
const POINT = [...BOX, 'PointLight 0,0,55 2'];
const SPOT = [...BOX, 'Spotlight 0,0,10 10 0,0,60 2'];
const PANEL = [...BOX, 'RectangularLight -10,-5,50 10,-5,50 10,5,50 2'];

export const LIGHT_CASES: readonly Case[] = [
  // The box's middle is at 0,0,5: a lamp at 0,0,55 stands 50 from it, and its strength holds there.
  c(
    'PointLight',
    'PointLight 0,0,55 2',
    both(
      said(/A point light of strength 2 at 50 away\. Lamps light the Rendered view and renders/),
      count('light', 1),
      where((d) => lamp(d).type === 'point' && near(lamp(d).position, [0, 0, 55]) && lamp(d).power === 2 && lamp(d).far === 50 && lamp(d).colour === '#ffffff'),
    ),
    BOX,
  ),
  // With nothing to light yet, the strength holds at the lamp's distance from the origin.
  c(
    'PointLight',
    'PointLight 30,40,0 1',
    where((d) => lamp(d).far === 50),
  ),
  // A patch of radius 10 seen from 50 away: a cone of 2 atan(10/50), 22.62 degrees across.
  c(
    'Spotlight',
    'Spotlight 0,0,10 10 0,0,60 2',
    both(
      said(/A spotlight of strength 2 with a cone 22\.6° across\./),
      where((d) => lamp(d).type === 'spot' && near(lamp(d).target, [0, 0, 10]) && near(lamp(d).position, [0, 0, 60]) && Math.abs((lamp(d).angle ?? 0) - 22.6198649) < 1e-6 && lamp(d).far === 50),
    ),
    BOX,
  ),
  c(
    'Spotlight',
    'SpotLight 0,0,0 5 0,0,5 1',
    where((d) => Math.abs((lamp(d).angle ?? 0) - 90) < 1e-9),
  ),
  refused('Spotlight', 'Spotlight 0,0,0 10 0,0,0 2', /must stand away from what it lights/),
  c(
    'DirectionalLight',
    'DirectionalLight 0,0,100 10,0,0 3',
    both(
      said(/A directional light of strength 3\./),
      where((d) => lamp(d).type === 'sun' && lamp(d).power === 3 && lamp(d).far === undefined),
    ),
  ),
  refused('DirectionalLight', 'DirectionalLight 0,0,0 0,0,0 1', /must be apart/),
  // Corners run anticlockwise seen from above: the panel shines upwards; its width runs along its first edge.
  c(
    'RectangularLight',
    'RectangularLight -10,-5,50 10,-5,50 10,5,50 2',
    both(
      said(/A rectangular light 20 by 10, of strength 2\./),
      where((d) => {
        const l = lamp(d);
        return l.type === 'area' && near(l.position, [0, 0, 50]) && near(l.size, [20, 10]) && near(l.across, [1, 0, 0]) && near(l.target, [0, 0, 70]) && l.far === 45;
      }),
    ),
    BOX,
  ),
  // Given the other way round it shines down.
  c(
    'RectangularLight',
    'RectangularLight -10,5,50 10,5,50 10,-5,50 2',
    where((d) => near(lamp(d).target, [0, 0, 30])),
    BOX,
  ),
  refused('RectangularLight', 'RectangularLight 0,0,0 10,0,0 20,0,0 1', /must lie off the first edge/),
  c(
    'LinearLight',
    'LinearLight -30,0,35 30,0,35 2',
    both(
      said(/A linear light 60 long, of strength 2\./),
      where((d) => lamp(d).type === 'tube' && near(lamp(d).target, [30, 0, 35]) && near(lamp(d).size, [1, 1]) && lamp(d).far === 30),
    ),
    BOX,
  ),
  refused('LinearLight', 'LinearLight 0,0,0 0,0,0 1', /needs some length/),

  c('Lights', 'Lights List', said(/Point light 1: on, strength 2 at 50 away, #ffffff, at 0,0,55\./), POINT),
  c('Lights', 'Lights List', said(/Spotlight 1: on, strength 2 at 50 away, #ffffff, at 0,0,60, cone 22\.6° across\./), SPOT),
  c('Lights', 'Lights List', said(/The model has no lamps\./)),
  c(
    'Lights',
    ['Lights Off all Enter'],
    both(
      said(/1 lamp off\./),
      where((d) => lamp(d).on === false),
    ),
    POINT,
  ),
  c(
    'Lights',
    ['Lights Off all Enter', 'Lights On all Enter'],
    where((d) => lamp(d).on === true),
    POINT,
  ),
  c(
    'Lights',
    'Lights Strength all Enter 5',
    where((d) => lamp(d).power === 5 && lamp(d).far === 50),
    POINT,
  ),
  c(
    'Lights',
    'Lights Reach all Enter 20',
    where((d) => lamp(d).far === 20 && lamp(d).power === 2),
    POINT,
  ),
  refused('Lights', 'Lights Reach all Enter 20', /lights everything alike, however far away/, ['DirectionalLight 0,0,100 0,0,0 2']),
  c(
    'Lights',
    'Lights Colour all Enter #FFCC88',
    where((d) => lamp(d).colour === '#ffcc88'),
    POINT,
  ),
  refused('Lights', 'Lights Colour all Enter orange', /as # and six hexadecimal digits/, POINT),
  c(
    'Lights',
    'Lights Angle all Enter 60',
    where((d) => lamp(d).angle === 60),
    SPOT,
  ),
  refused('Lights', 'Lights Angle all Enter 60', /Only spotlights have a cone/, POINT),
  c(
    'Lights',
    'Lights Size all Enter 2',
    where((d) => near(lamp(d).size, [2, 2])),
    POINT,
  ),
  c(
    'Lights',
    'Lights Size all Enter 30 15',
    where((d) => near(lamp(d).size, [30, 15])),
    PANEL,
  ),
  refused('Lights', 'Lights Size all Enter 2', /have no size to set/, SPOT),
  c('SelLight', 'SelLight', selected(2), [...POINT, 'Spotlight 0,0,10 10 0,0,60 2', 'SelNone']),

  // The test view's eye is at -20,-28,20 and looks at the origin.
  c(
    'SetSpotlightToView',
    'SetSpotlightToView last',
    where((d) => near(lamp(d).position, [-20, -28, 20]) && near(lamp(d).target, [0, 0, 0])),
    SPOT,
  ),
  refused('SetSpotlightToView', 'SetSpotlightToView last', /That is a point light; this works on spotlights and directional lights\./, POINT),
  // A cone 22.62 degrees across fills a 35 mm frame through a lens of 12 / tan(11.31°) = 60 mm.
  c(
    'SetViewToSpotlight',
    'SetViewToSpotlight last',
    where((d) => {
      const cam = d.host.view.camera();
      return near(cam.position, [0, 0, 60]) && near(cam.target, [0, 0, 10]) && Math.abs(cam.lens - 60) < 1e-6 && !cam.parallel && near(cam.up, [0, 1, 0]);
    }),
    SPOT,
  ),
  c(
    'SetViewToSpotlight',
    'SetViewToSpotlight last',
    where((d) => d.host.view.camera().parallel && d.host.view.camera().half === 20),
    PANEL,
  ),
  // The view does not move in a test: the lamp ends where it was, and the view goes back to where it was.
  c(
    'EditLightByLooking',
    'EditLightByLooking last Done',
    both(
      said(/Spotlight 1 stands at 0,0,60, 50 from what it looks at\./),
      where((d) => near(lamp(d).position, [0, 0, 60]) && near(lamp(d).target, [0, 0, 10]) && near(d.host.view.camera().position, [-20, -28, 20])),
    ),
    SPOT,
  ),
  c(
    'EditLightByLooking',
    'EditLightByLooking last Cancel',
    where((d) => near(lamp(d).position, [0, 0, 60]) && near(d.host.view.camera().position, [-20, -28, 20])),
    SPOT,
  ),
  // The eye sees the spot 5,5,0 from -20,-28,20; mirrored in the flat floor the light must come from 25,33,20 past the spot, 30 away.
  c(
    'EditLightByHighlight',
    'EditLightByHighlight last #1;5,5,0',
    where((d) => near(lamp(d).position, [5 + (30 * 25) / Math.sqrt(2114), 5 + (30 * 33) / Math.sqrt(2114), (30 * 20) / Math.sqrt(2114)], 1e-6)),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'PointLight 5,5,30 2'],
  ),
  // A spotlight is also turned to the spot.
  c(
    'EditLightByHighlight',
    'EditLightByHighlight last #1;5,5,0',
    where((d) => near(lamp(d).target, [5, 5, 0]) && Math.abs(Math.hypot(...lamp(d).position.map((v, i) => v - ([5, 5, 0][i] as number))) - 30) < 1e-6),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Spotlight 5,5,0 3 5,5,30 2'],
  ),

  // Lamps are objects like any other: moved, and made larger with what they light.
  c(
    'PointLight',
    ['PointLight 0,0,55 2', 'Move last Enter 0,0,0 10,0,0'],
    where((d) => near(lamp(d).position, [10, 0, 55]) && lamp(d).far === 50),
    BOX,
  ),
  c(
    'RectangularLight',
    ['RectangularLight -10,-5,50 10,-5,50 10,5,50 2', 'Scale last Enter 0,0,0 2'],
    where((d) => near(lamp(d).size, [40, 20]) && near(lamp(d).position, [0, 0, 100]) && lamp(d).far === 90 && near(lamp(d).across, [2, 0, 0])),
    BOX,
  ),
  c(
    'Spotlight',
    ['Spotlight 0,0,10 10 0,0,60 2', 'Rotate last Enter 0,0,0 90'],
    where((d) => near(lamp(d).position, [0, 0, 60]) && lamp(d).angle !== undefined),
    BOX,
  ),
];

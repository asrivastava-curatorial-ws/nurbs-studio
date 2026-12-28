import { both, type Case, c, count, refused, said, where } from './kit';

const BOX = ['Box 0,0,0 10,10,0 5'];
const PLATE = ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0'];
const OPEN_BOX = [...BOX, 'DeleteFaces last 0'];

export const ANALYSIS_CASES: readonly Case[] = [
  c('Area', 'Area all Enter', said(/Area 678\.5398\d* square mm \(4 objects\)/), [...BOX, ...PLATE, 'Circle 0,0,0 5', 'SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Mesh last Enter 0.05', 'Delete #4 Enter']),
  refused('Area', 'Area last Enter', /closed flat curves/, ['Line 0,0,0 10,0,0']),
  c('AreaCentroid', 'AreaCentroid last Enter', both(count('point', 1), said(/Area centroid 5, 5, 0; area 100 square mm/)), PLATE),
  c('Volume', 'Volume all Enter', said(/Volume 613\.097\d* cubic mm \(2 objects\)/), [...BOX, 'Sphere 30,0,0 3']),
  refused('Volume', 'Volume last Enter', /not closed/, OPEN_BOX),
  c('VolumeCentroid', 'VolumeCentroid last Enter', both(count('point', 1), said(/Volume centroid 5, 5, 2\.5; volume 500 cubic mm/)), BOX),
  c('VolumeMoments', 'VolumeMoments last', said(/Volume 500; centroid 5, 5, 2\.5; moments about the centroid Ixx 5208\.3333, Iyy 5208\.3333, Izz 8333\.3333/), BOX),
  c('AreaMoments', 'AreaMoments last', said(/Area 100; centroid 5, 5, 0; moments about the centroid Ixx 833\.3333, Iyy 833\.3333, Izz 1666\.6667/), PLATE),
  c('BoundingBox', 'BoundingBox all Enter World Curves', both(count('curve', 6), said(/Bounding box 10 × 10 × 5 mm; from 0, 0, 0 to 10, 10, 5\./)), BOX),
  c(
    'BoundingBox',
    'BoundingBox all Enter CPlane Solid',
    where((d) => Math.abs((d.last().brep?.volume ?? 0) - 500) < 1e-6),
    ['SetView Front', ...BOX],
  ),
  c('BoundingBox', 'BoundingBox all Enter World None', both(count('curve', 1), said(/Bounding box 10 × 10 × 0 mm/)), ['Circle 5,5,0 5']),
  c('Check', 'Check all Enter', both(said(/Closed polysurface: valid; 6 faces, 12 edges, 0 naked, 0 non-manifold/), said(/All 3 are sound/)), [
    ...BOX,
    'Line 0,0,0 1,0,0',
    ...PLATE,
    'Mesh last Enter 0.05',
    'Delete #3 Enter',
  ]),
  c('What', 'What all Enter', both(said(/Closed polysurface on layer [^:]+: 6 faces, 12 edges, area 400, volume 500/), said(/Curve on layer [^:]+: degree 1, 2 control points, length 10/)), [
    ...BOX,
    'Line 0,0,0 10,0,0',
  ]),
  c('List', 'List all Enter', both(said(/Curve, degree 1; knots 0 0 1 1/), said(/CV\[1\] 10, 0, 0/), said(/Surface, degree 1 × 1/)), ['Line 0,0,0 10,0,0', ...PLATE]),
  c('PolygonCount', 'PolygonCount last Enter', said(/12 triangles in 1 object/), BOX),
  c('PointDeviation', 'PointDeviation #2 #3 Enter #1 1', said(/2 points: greatest distance 3, average 1\.75; 1 further than 1\./), [...PLATE, 'Points w5,5,3 w2,2,0.5 Enter']),
  c(
    'ShowEdges',
    'ShowEdges all Enter',
    both(
      said(/4 naked edges, 0 non-manifold/),
      where((d) => d.session.overlays.has('edges')),
    ),
    OPEN_BOX,
  ),
  c(
    'ShowEdgesOff',
    ['ShowEdges all Enter', 'ShowEdgesOff'],
    where((d) => d.session.overlays.size === 0),
    OPEN_BOX,
  ),
  c('ThicknessAnalysis', 'ThicknessAnalysis last 2', said(/Thinnest wall (0\.9\d*|1(\.0\d*)?) mm/), ['Tube 0,0,0 5 10 4']),
  c(
    'ThicknessAnalysisOff',
    ['ThicknessAnalysis last 2', 'ThicknessAnalysisOff'],
    where((d) => d.session.overlays.size === 0),
    ['Tube 0,0,0 5 10 4'],
  ),
];

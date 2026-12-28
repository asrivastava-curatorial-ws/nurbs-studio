/** The graph a new model starts with: a polygon whose sides, size and height are on sliders. */
import type { NodeData } from '../lib/nurbs/graph';
import type { GNode, GraphDoc } from '../ui/nodes';

export function exampleGraph(): GraphDoc<NodeData> {
  const node = (id: string, type: string, x: number, y: number, extra: Partial<NodeData> = {}): GNode<NodeData> => ({ id, type, x, y, data: { type, ...extra } });
  return {
    nodes: [
      node('n1', 'slider', 12, 16, { value: 6, min: 3, max: 24, step: 1 }),
      node('n2', 'slider', 12, 130, { value: 4, min: 1, max: 20, step: 0.5 }),
      node('n3', 'polygon', 222, 40),
      node('n4', 'slider', 12, 244, { value: 8, min: 1, max: 40, step: 0.5 }),
      node('n5', 'unitz', 222, 230),
      node('n6', 'extrude', 412, 130),
    ],
    edges: [
      { id: 'e1', from: { node: 'n1', port: 'N' }, to: { node: 'n3', port: 'S' } },
      { id: 'e2', from: { node: 'n2', port: 'N' }, to: { node: 'n3', port: 'R' } },
      { id: 'e3', from: { node: 'n4', port: 'N' }, to: { node: 'n5', port: 'F' } },
      { id: 'e4', from: { node: 'n3', port: 'P' }, to: { node: 'n6', port: 'B' } },
      { id: 'e5', from: { node: 'n5', port: 'V' }, to: { node: 'n6', port: 'D' } },
    ],
  };
}

"""A larger piece of work: a spur gear, a spiral stair and a branching tree, by functions and a class."""
import math
import random
import rhinoscriptsyntax as rs


class Gear(object):
    def __init__(self, teeth, module, thick):
        self.teeth, self.module, self.thick = teeth, module, thick

    @property
    def radius(self):
        return self.teeth * self.module / 2.0

    def outline(self):
        inner, outer = self.radius - 1.25 * self.module, self.radius + self.module
        points = []
        for i in range(self.teeth * 4):
            turn = 2 * math.pi * i / (self.teeth * 4)
            r = outer if i % 4 in (1, 2) else inner
            points.append((r * math.cos(turn), r * math.sin(turn), 0))
        points.append(points[0])
        return rs.AddPolyline(points)

    def make(self):
        edge = self.outline()
        body = rs.ExtrudeCurveStraight(edge, (0, 0, 0), (0, 0, self.thick))
        rs.CapPlanarHoles(body)
        bore = rs.AddCylinder(rs.WorldXYPlane(), self.thick, self.radius / 4.0)
        result = rs.BooleanDifference([body], [bore])
        rs.DeleteObject(edge)
        return result[0]


def stair(steps, rise, turn):
    made = []
    for i in range(steps):
        tread = rs.AddBox(rs.BoundingBox(rs.AddLine((20, 0, 0), (30, 4, 1)))) if i == 0 else rs.CopyObject(made[0])
        if i:
            tread = rs.RotateObject(tread, (0, 0, 0), turn * i)
            tread = rs.MoveObject(tread, (0, 0, rise * i))
        made.append(tread)
    return made


def branch(start, way, length, depth, made):
    if depth == 0:
        return made
    end = rs.PointAdd(start, rs.VectorScale(rs.VectorUnitize(way), length))
    made.append(rs.AddLine(start, end))
    for side in (-25, 25):
        branch(end, rs.VectorRotate(way, side + random.uniform(-3, 3), (0, 1, 0)), length * 0.7, depth - 1, made)
    return made


gear = Gear(12, 2.0, 5.0).make()
print(rs.IsObjectSolid(gear), round(rs.SurfaceVolume(gear)[0], 2))
treads = stair(6, 2.0, 15)
print(len(treads), round(rs.BoundingBox(treads[-1])[0].Z, 6), round(sum(rs.SurfaceVolume(t)[0] for t in treads), 4))
twigs = branch(rs.CreatePoint(60, 0, 0), rs.CreateVector(0, 0, 1), 10.0, 5, [])
print(len(twigs), round(rs.CurveLength(twigs[1]), 6), len(set(twigs)))
rs.EnableRedraw(True)

"""Rhino's own geometry and the open model, beside rhinoscriptsyntax."""
import math
import System
import Rhino
import Rhino.Geometry as rg
import scriptcontext as sc
import rhinoscriptsyntax as rs

doc = sc.doc
print(doc.ModelAbsoluteTolerance, doc.ModelUnitSystem, doc.ModelAngleToleranceDegrees, Rhino.RhinoDoc.ActiveDoc is doc)
ring = rg.Circle(rg.Plane.WorldXY, 5.0)
i = doc.Objects.AddCircle(ring)
print(isinstance(i, System.Guid), round(rs.CurveLength(i), 6), i != System.Guid.Empty)
curve = rs.coercecurve(i)
print(type(curve).__name__, curve.IsClosed, round(curve.GetLength(), 6), round(rs.CurveLength(curve), 6))
solid = rg.Extrusion.Create(curve, 10.0, True).ToBrep() if hasattr(rg, "Extrusion") else rg.Cylinder(ring, 10).ToBrep(True, True)
j = doc.Objects.AddBrep(solid)
print(round(rs.SurfaceVolume(j)[0], 3), rs.IsObjectSolid(j))
attributes = Rhino.DocObjects.ObjectAttributes()
attributes.Name = "Axis"
attributes.LayerIndex = doc.Layers.Add("Axes", System.Drawing.Color.FromArgb(10, 20, 30))
attributes.SetUserString("kind", "guide")
k = doc.Objects.AddLine(rg.Point3d(0, 0, 0), rg.Point3d(0, 0, 20), attributes)
found = doc.Objects.Find(k)
print(found.Name, rs.ObjectLayer(k), rs.LayerColor("Axes"), rs.GetUserText(k, "kind"), found.Geometry.GetLength())
found.Attributes.Name = "Spindle"
print(rs.ObjectName(k), len([o for o in doc.Objects]), doc.Objects.Count)
longer = rg.Line(rg.Point3d(0, 0, 0), rg.Point3d(0, 0, 40))
print(doc.Objects.Replace(k, longer.ToNurbsCurve()), rs.CurveLength(k), rs.ObjectName(k))
turn = rg.Transform.Rotation(math.pi / 2, rg.Vector3d(1, 0, 0), rg.Point3d.Origin)
m = doc.Objects.Transform(k, turn, True)
print(m == k, rs.CurveEndPoint(k).DistanceTo(rg.Point3d(0, -40, 0)) < 1e-9)
mesh = rg.Mesh()
for x, y in ((0, 0), (4, 0), (4, 4), (0, 4)):
    mesh.Vertices.Add(x, y, 0)
mesh.Faces.AddFace(0, 1, 2, 3)
n = doc.Objects.AddMesh(mesh)
print(rs.MeshFaceCount(n), rs.MeshArea([n])[1], doc.Objects.Delete(n, True), doc.Objects.Find(n))
print(rs.coerce3dpoint("1,2,3"), rs.coerce3dvector((0, 0, 1)), rs.coerceguid("x") is not None, rs.coercecolor((1, 2, 3)), rs.coerceplane([(0, 0, 0), (1, 0, 0), (0, 1, 0)]).ZAxis)
try:
    rs.coercecurve("nothing here", True)
except ValueError as e:
    print("ValueError:", e)
sc.sticky["runs"] = sc.sticky.get("runs", 0) + 1
print(sc.sticky["runs"] > 0, sc.escape_test(False), Rhino.RhinoApp.RunScript("_-Circle 0,0,0 3", False), doc.Objects.Count)
doc.Views.Redraw()

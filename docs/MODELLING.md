# Modelling

The [Quick start](QUICK_START.md) builds one thing from beginning to end. This chapter goes through the kinds of shape there are, what makes each, and what turns one into another. For what a single command asks, type it, or look it up in [Commands](COMMANDS.md).

## Curves

![Curves: free, round, straight, on a helix](images/curves.png)

Nearly every shape begins with curves.

| To draw | Use |
|---|---|
| straight lines | `Line`, `Polyline`, `Rectangle`, `Polygon` (with **Star**) |
| round ones | `Circle`, `Arc`, `Ellipse`; their options draw them by three points, touching other curves, and so on |
| free ones | `InterpCrv` goes through the points you give, `Curve` is drawn towards them, `Sketch` follows the pointer |
| by a rule | `Helix`, `Spiral`, `Catenary`, `Parabola`, `Gear`, `TextObject`, and a formula in the [graph](GRAPH.md) |

To change them: `Trim`, `Split`, `Extend`, `Fillet` and `Chamfer` between two curves, `FilletCorners` for all corners of one, `Offset`, `Join` and `Explode`. `Rebuild` gives a curve fewer or more control points, `SimplifyCrv` makes straight runs straight again. `Match` makes one curve run smoothly into another. `CurvatureGraph` shows bumps that the eye misses; `CurveBoolean` takes regions between overlapping curves.

**Closed or open?** Solids and flat surfaces need closed curves. `SelOpenCrv` shows those that are not; `CloseCrv` closes them. A gap too small to see is the usual reason why a command says a curve is open.

## Surfaces

![Surfaces: lofted, turned, swept](images/surfaces.png)

| From | Use |
|---|---|
| one flat closed curve | `PlanarSrf` |
| one curve, pulled | `ExtrudeCrv` (straight), `ExtrudeCrvAlongCrv`, `ExtrudeCrvToPoint`, `ExtrudeCrvTapered`, `Ribbon`, `Fin` |
| one curve, turned | `Revolve`, `RailRevolve` |
| cross-sections in a row | `Loft` |
| cross-sections along rails | `Sweep1`, `Sweep2` |
| two to four edges | `EdgeSrf` |
| curves both ways | `NetworkSrf` |
| anything untidy | `Patch` |
| two surfaces | `BlendSrf`, `FilletSrf`, `ChamferSrf`, `MatchSrf`, `MergeSrf` |
| a sheet draped over things | `Drape`, `Heightfield` |

`Trim` and `Split` cut surfaces, with curves or with each other (in Top, Front and the other parallel views a curve cuts the way you look, in Perspective a flat curve cuts square to its plane); `Untrim` brings back what was cut. `OffsetSrf` moves a surface off, and gives it thickness. `UnrollSrf` lays bent sheets flat, for cutting out of cardboard or metal; `Squish` does it with those that bend both ways, and says how far the stuff must stretch.

## Solids

![Solids: a rounded block with a bore, a ball, a ring, a cone, a hollow box](images/solids.png)

A solid is surfaces joined without a gap. Ready-made ones are `Box`, `Sphere`, `Cylinder`, `Cone`, `Torus`, `Pyramid`, `Tube`, `Pipe`, `Slab` and more; or any closed surface: `Cap` closes flat openings, and `CreateSolid` makes one solid of surfaces that close in a volume.

- **Put together**: `BooleanUnion`, `BooleanDifference`, `BooleanIntersection`, `BooleanSplit`. First the solids to work on, Enter, then those to work with, Enter.
- **Round and bevel**: `FilletEdge`, `ChamferEdge`, `BlendEdge`. Click edges, or `all`. A radius can vary along an edge. **Edit** takes a fillet up again.
- **Hollow**: `Shell`, with the faces to leave open.
- **Holes**: `MakeHole`, `PlaceHole`, `RoundHole`, `RevolvedHole`; then `MoveHole`, `CopyHole`, `ArrayHole`, `UntrimHoles`.
- **Pull at faces**: with Ctrl+Shift and the gumball ([The window](THE_WINDOW.md)), or `PushPull`, `MoveFace`, `ExtrudeSrf`, `Boss`, `Rib`.
- **Cut**: `WireCut` with a curve, `Trim` with a plane or a surface.

**When a fillet will not go**: the radius is larger than the room there is. Fillet the largest radii first, then the small ones; fillet edges that meet in one go; or make one by hand with `FilletSrf`, `Trim` and `Join`.

## SubD

![SubD: soft shapes from a cage](images/subd.png)

A SubD is smooth everywhere and is shaped by a coarse cage, as one kneads clay. Start with `SubDBox`, `SubDSphere`, `SubDCylinder`, `SubDPlane` or `SubDLoft`; take faces, edges and corners with Ctrl+Shift; move them with the gumball, and pull new faces out with Ctrl. `Crease` keeps edges sharp, `InsertEdge`, `Bevel` and `Inset` give more to hold on to, `Bridge` joins two openings.

`ToNURBS` turns a SubD into a solid that fillets and booleans work on. `QuadRemesh` goes the other way: from any shape to an even net of four-sided faces, and from there to a SubD.

![The same shape as triangles, and as an even net](images/quadremesh.png)

## Meshes

Scans, files for printing and terrain are meshes: many small flat faces. `Mesh` makes one of any shape.

- Mend: `Check`, `MeshRepair`, `FillMeshHoles`, `Weld`, `UnifyMeshNormals`, `ShrinkWrap` for what is past mending.
- Change: `ReduceMesh`, `Smooth`, `QuadRemesh`, `MeshBooleanUnion` and its kin, `MeshTrim`, `OffsetMesh`.
- To solids: `MeshToNURB` makes a face of every triangle, which is right for flat-sided things. For a scan, draw curves on it (`MeshOutline`, `Section`) and model along them, or `QuadRemesh` it into a SubD.

## Move, turn, repeat

`Move`, `Copy`, `Rotate`, `Rotate3D`, `Scale`, `Mirror`, `Orient`, `Array`, `ArrayPolar`, `ArrayCrv`, `ArraySrf`, `Align`, `Distribute` and `SetPt` place things. `Bend`, `Twist`, `Taper`, `Shear`, `Flow`, `FlowAlongSrf`, `Splop`, `Maelstrom` and `CageEdit` change their shape, and work on solids as on anything else.

![A cylinder in a cage of points](images/cage-before.png)

- **Groups** (Ctrl+G) are picked together. **Blocks** (`Block`, `Insert`) are one shape shown in many places: change it with `BlockEdit`, and all of them follow. A model with two hundred screws should have one screw.
- **History**: with the **History** switch on in the status bar, a loft follows its curves, a dimension its points, an array its original. Turn it on before the command.
- **Undo** has a hundred steps. `IncrementalSave` keeps a numbered copy of the file.

## Measure and check

| Ask | Use |
|---|---|
| how long, how large, how heavy | `Length`, `Distance`, `Angle`, `Area`, `Volume`, `Weight`, `Hydrostatics` |
| where the middle is | `VolumeCentroid`, `AreaCentroid` |
| whether it is closed and sound | `Check`, `ShowEdges`, `SelBadObjects` |
| whether parts are in each other’s way | `Clash`, `Intersect` |
| whether it can be moulded or printed | `DraftAngleAnalysis`, `ThicknessAnalysis` |
| whether surfaces run smoothly on | `Zebra`, `EMap`, `CurvatureAnalysis`, `EdgeContinuity` |
| what an object is | `What`, `List` |

![Stripes show how smooth a surface is](images/analysis-zebra.png)

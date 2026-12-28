# Command reference

NURBS Studio has **1059 commands**. They answer to 1046 of the 1075 command names of Rhino 8, and 50 are its own (marked \*). A command is run by typing its name at the command line, from its tab on the ribbon, or from the menus; a name that Rhino also uses is typed the same way here.

Every name in this list does what it says: there are no names that only pretend. Where a command does less than Rhino's of the same name, its description says what it does.

## Curve (110)

| Command | What it does |
|---|---|
| `ApplyCrv` <br><small>also `ApplyCurves`</small> | Wraps flat curves drawn in a surface’s parameter rectangle (see CreateUVCrv) onto the surface. |
| `Arc` | An arc by start, end and a point on it, or the direction it sets out in (Direction); by centre, start and end, an angle or a length (Center); touching two or three curves (Tangent); or on from the end of a curve (Extension). |
| `ArcBlend` | Two arcs that join the ends of two curves, tangent to both and to each other. |
| `BlendCrv` <br><small>also `Blend`</small> | A curve joining the ends of two curves, keeping position, tangency or curvature with each; EachEnd asks for the two ends one by one, with a bulge for each. |
| `Bounce` | The path of a ray that starts at a point and bounces off surfaces a number of times, as a polyline. |
| `Catenary` | A hanging chain between two points, of a given length. |
| `Chamfer` | Cuts the corner between two curves, or a corner of one, with a straight line, a distance back along each. Join makes one curve of the three; with Trim=No the curves are left as they are. |
| `ChangeDegree` | Changes the degree of curves and surfaces: raising it keeps the shape exactly, lowering it refits. |
| `Circle` | A circle on the construction plane by its middle and radius (or Diameter, Circumference, Area); or across two points (2Point), through three (3Point), upright (Vertical), touching curves (Tangent), square to a curve (AroundCurve) or nearest to points (FitPoints). Deformable draws it as a smooth curve of as many control points as you like, that keeps smooth when they are moved. |
| `CloseCrv` | Closes open curves with a straight piece from end to start. |
| `Conic` | A conic section by start, end, apex and rho: under 0.5 an ellipse, 0.5 a parabola, over 0.5 a hyperbola. |
| `Connect` | Lengthens or cuts back two curves so they meet in a corner. |
| `ContinueCurve` | Carries a curve on from the end clicked with more control points, leaving it smooth there. |
| `ContinueInterpCrv` | Carries a curve on from the end clicked through more points, leaving it smooth there. |
| `Convert` | Converts curves into polylines, or into chains of arcs, within a tolerance. |
| `ConvertToBeziers` | Cuts curves at every knot into Bézier pieces. |
| `CreateUVCrv` | Draws a surface’s parameter rectangle on the construction plane, with curves that lie on the surface mapped into it. |
| `Crv2View` | The curve in space that looks like one flat curve from one side and another flat curve from another. |
| `CrvEnd` | Marks the end of curves with points. |
| `CrvSeam` | Moves the seam of a closed curve: where it starts and ends. |
| `CrvStart` | Marks the start of curves with points. |
| `CSec` | Cross-section curves through profile curves, where section lines drawn on the construction plane cut them. |
| `Curve` | A smooth curve with its control points where you click. Degree says how far each point reaches (3 unless told); Close ends it by joining its ends smoothly. |
| `CurveBoolean` | Union, difference or intersection of the flat regions inside closed curves. |
| `CurveThroughPolyline` | A smooth curve through the corners of polylines, or with them as control points. |
| `CurveThroughPt` | A curve through point objects, in the order they were picked. |
| `CurveThroughSrfControlPt` | A curve through a row of a surface’s control points: along u or along v, at the row you number (0 is the first). |
| `DeleteSubCrv` | Removes the part of a curve between two points on it. |
| `Divide` | Marks points along curves: a number of equal lengths, or every so far along (Length). |
| `DrapePt` | Drapes a grid of points over the model: over a rectangle on the construction plane, points are let fall square to it (from far in front of it) onto whatever they meet first. They are added as one point cloud. |
| `DupFaceBorder` | Copies the border of faces as curves: the outside loop and any holes. |
| `Ellipse` | An ellipse by its middle and the ends of its two axes; inside a rectangle (Corner), across its first axis (Diameter), upright (Vertical), square to a curve (AroundCurve), or from its two foci and a point on it (FromFoci). |
| `EndBulge` | Reshapes the end of a curve, or of an untrimmed surface along one of its edges, without changing how it leaves that end: Tangency keeps the direction there, Curvature the curvature too. The factor pushes the bulge out (more than 1) or draws it in. |
| `Extend` | Lengthens a curve from the end clicked, by a length, as near to a point as it comes (ToPoint), or as far as curves, surfaces or solids that stand in its way (ToBoundary): straight (Line), as an arc, or smoothly. |
| `ExtendCrvOnSrf` | Carries a curve that lies on an untrimmed surface on along the surface, from the end clicked (or both) to the surface’s edge. |
| `ExtendDynamic` | Lengthens a curve from the end clicked, as far as a point. |
| `ExtractControlPolygon` | Makes polylines of the control polygons of curves and surfaces. |
| `ExtractIsocurve` | Makes the curves of constant u or v through points on a surface. |
| `ExtractLineTypeSegments` | Makes real curves of the dashes a dashed curve is drawn with: a curve for every dash and a point for every dash that has no length. The dashed curves stay as they are. |
| `ExtractPt` | Makes point objects at the control points of curves and surfaces, the vertices of meshes and the points of clouds. |
| `ExtractSubCrv` | Takes one piece out of a polyline or a curve with kinks: the piece clicked. Copy leaves the curve whole. |
| `ExtractWireframe` | Makes curves of the wireframe of surfaces: their edges and a number of isocurves each way. |
| `Fair` | Evens out the bumps in curves, moving no control point further than a tolerance. |
| `Fillet` | Rounds the corner between two curves, or a corner of one, with an arc, cutting them back (or lengthening lines) to meet it; a radius of 0 brings them to a sharp corner. Join makes one curve of the three; with Trim=No the curves are left as they are. |
| `FilletCorners` | Rounds every corner of polylines with arcs of one radius. |
| `FitCrv` | Refits curves with as few control points as a tolerance allows. Corners that turn by more than an angle (Angle, in degrees) stay corners; 0 smooths them all. |
| `FitCurveToSurface` | Lays a curve onto an untrimmed surface: the nearest points of the surface are fitted with a curve of the same degree and knots as the one given. |
| `FixedLengthCrvEdit` | Drags a point of a curve to a new place while the curve keeps its length: the rest follows like a chain. The ends named stay where they are (Start, End, Both or None). |
| `Gear` \* | The outline of an involute spur gear on the construction plane: number of teeth, module (pitch diameter ÷ teeth), pressure angle, backlash and a centre bore. |
| `HandleCurve` | A curve drawn as Bézier pieces: each point is followed by the handle that gives its direction. |
| `HBar` <br><small>also `HandleBar`</small> | Edits a curve or an untrimmed surface with a handlebar at a point of it: Point moves that point and keeps the direction there; Handle turns the direction (and sets how strongly the curve leaves) and keeps the point. On a surface, HandleU and HandleV do the same along each way. Nothing else changes at that place, and control points far from it stay. |
| `Helix` | A helix about an axis given by two points: radius and turns, or how far apart they lie (Pitch). Vertical takes an axis straight up, AroundCurve winds it round a curve, and ReverseTwist the other way. |
| `Hyperbola` | One branch of a hyperbola by centre, vertex and its other half-axis. |
| `InfinitePlane` | Cuts objects with a plane that has no edges: where it meets curves there are points, where it meets surfaces, polysurfaces and meshes there are curves. The plane is given by three points, as an upright one through two, or as the construction plane through a point. |
| `InsertKink` | Adds a kink to a curve where you click: a point where it may turn a corner. |
| `InsertKnot` <br><small>also `InsertControlPoint`, `InsertEditPoint`</small> | Adds knots to a curve or surface where you click, which adds control points without changing its shape. |
| `InsertLineIntoCrv` | Flattens the part of a curve between two points into a straight line. |
| `InterpCrv` <br><small>also `Interpolate`</small> | A smooth curve through the points you click. Degree, and how its knots are spaced (Knots), can be set; StartTangent and EndTangent give the way it sets out and goes on; Close ends it by going on to the first point with no kink. |
| `InterpCrvOnSrf` | A curve through points that lies on a surface. |
| `IntersectSelf` | Marks where curves cross themselves. |
| `IntersectTwoSets` | The curves and points where objects of one set meet objects of another; not where objects of one set meet each other. |
| `Line` | A straight line between two points; or both ways from its middle (BothSides), square to a surface (Normal), at an angle from another line (Angled), upright (Vertical), along a direction (FourPoint), halving an angle (Bisector), square to a curve or touching it (Perpendicular, Tangent), or on from the end of one (Extension). |
| `Lines` | Lines joined end to start, each an object of its own; Enter stops. |
| `LineThroughPt` | The straight line that fits points best. |
| `MakeNonPeriodic` | Gives periodic curves a start and end again, so their end control points lie on the curve. |
| `MakePeriodic` | Makes curves and surfaces smooth all the way round, with no kink at the seam. Open ones are closed by it. |
| `MakeSubDFriendly` | Rebuilds curves as plain degree 3 curves with even knots and ends free of curvature, the kind SubD edges are, so they fit SubDs made from them. The second control point from each end is then held where the end stays so (SubDUnfriend frees it). |
| `MakeUniform` | Gives curves evenly spaced knots, keeping their control points. |
| `MarkFoci` | Marks the foci of ellipses (and the centres of circles) with points. |
| `Match` | Changes the end of one curve to meet another, in position, tangency or curvature. Average changes both, so that they meet half way. |
| `MatchCrvDir` | Turns curves round so they run the same way as a curve picked first. |
| `MergeCrv` | Joins curves that meet end to end into one curve, and takes out the joints between pieces that run on smoothly into each other, so that the result is one smooth curve wherever it can be. |
| `ModifyRadius` | Gives arcs and circles a new radius about the same centre. |
| `MoveCrv` | Moves one segment of a polyline, or of a curve with corners: the corners at its two ends move with it, and the segments next to it stretch to follow. |
| `MoveExtractedIsocurve` | Slides an isocurve along the surface it was taken from (ExtractIsocurve) to another place on it. With History on, the curve knows its surface; otherwise the surface is asked for. |
| `Offset` | A copy of a flat curve a distance to one side, on the curve’s own plane: click the side, or press Enter for the right of the way the curve runs (minus for the left). ThroughPoint takes the distance from a point; Corner makes outer corners sharp, round, smooth or cut across; BothSides offsets both ways; Cap joins the ends, flat or round, into a closed curve; InCPlane works in the construction plane instead of the curve’s own. |
| `OffsetCrvOnSrf` | A copy of a curve on a surface, a distance to one side, measured along the surface. |
| `OffsetMultiple` | Several copies of a flat curve, each a distance further to one side. |
| `OffsetNormal` | A copy of a curve on a surface, lifted off it along the surface normals. |
| `Parabola` | A parabola by vertex, focus and how far it reaches along its axis. |
| `Parabola3Pt` | A parabola from its two ends and the point furthest from the line between them. |
| `PlanarDifference` | The outline of what is left of the flat regions inside closed curves when the regions inside others are cut away. |
| `PlanarIntersection` | The outline of where the flat regions inside two sets of closed curves lie over one another. |
| `PlanarUnion` | The outline of the flat regions inside two sets of closed curves, taken together. |
| `Point` | A point. |
| `PointCloud` | Gathers points into one point cloud object, or adds points to a cloud. |
| `PointGrid` | A grid of points on the construction plane. |
| `Points` | Points, one after another; Enter stops. |
| `Polygon` | A regular polygon on the construction plane by its middle and a corner; Circumscribed measures to the middle of a side, Edge draws it on a side, Vertical stands it upright, AroundCurve square to a curve, and Star makes a star. |
| `Polyline` <br><small>also `PLine`</small> | Straight pieces through points; Enter finishes, Close joins the end to the start, Undo takes the last piece back. Arc goes on with arcs that leave the piece before with no corner, Line with straight pieces again, and Length gives the length of the next piece, along the way to the point clicked. |
| `PolylineOnMesh` | A polyline whose corners lie on a mesh. |
| `Pull` | Pulls curves onto a surface: each point goes to the nearest point of the surface. |
| `Rebuild` | Rebuilds curves or surfaces with a set number of control points and a degree; EachWay gives surfaces numbers of their own along u and v. With DeleteInput=No the originals stay. |
| `RebuildCrvNonUniform` | Rebuilds curves piece by piece between their kinks, so corners stay sharp. |
| `Rectangle` <br><small>also `Rect`</small> | A rectangle on the construction plane by two corners; from its middle (Center), by three points (3Point), upright on an edge (Vertical), square to a curve (AroundCurve), or with round corners (Rounded). |
| `ReducePolyline` | Drops polyline corners that lie within a tolerance of the line between their neighbours. |
| `RemoveControlPoint` | Takes out the control point nearest where you click and refits the curve. |
| `RemoveKnot` | Takes out the knot nearest where you click and refits the curve; its shape changes a little. |
| `RemoveMultiKnot` | Takes repeated knots down to single ones, smoothing kinks; the curve is refitted. |
| `Reparameterize` | Sets the parameter range of curves and surfaces to run from 0 to 1. |
| `RevCloud` | A revision cloud: a closed run of arcs round the points you give. |
| `ShortPath` | The shortest curve on a surface between two points on it. |
| `SimplifyCrv` | Takes curves for the lines and arcs they really are: a curve is parted where it was joined, straight and circular pieces become true lines and arcs, those that go on in one line or round one circle become one, corners of a polyline that change nothing go, and it is put together again. |
| `Sketch` | A freehand curve: click along it (or type points) and Enter; the points are fitted smoothly. |
| `Spiral` | A spiral about an axis: two radii, turns (or how far apart they lie, Pitch), and its height along the axis (the axis length; a flat spiral with Flat). Vertical takes an axis straight up, AroundCurve winds it round a curve, and ReverseTwist the other way. |
| `SubCrv` | Shortens a curve to the part between two points on it; Copy keeps the whole curve too. |
| `SubDUnfriend` | Frees the held control points of SubD-friendly curves: the second point from each end, which MakeSubDFriendly holds where the end stays free of curvature, can then be moved like any other. The curves do not change shape. |
| `Symmetry` | Mirrors a curve across a line on the construction plane and joins the two halves. |
| `TweenCurves` | Curves in between two curves, going from control point to control point. With Sample they go instead through points between as many places evenly along the two curves; with Refit the curves between are fitted again with as few control points as the tolerance allows. |
| `Weight` | Sets the weight of the control point nearest where you click: heavier points pull the curve closer. |

## Surface (62)

| Command | What it does |
|---|---|
| `BlendSrf` | A surface joining an edge of one surface to an edge of another, leaving both smoothly: in their direction (Tangency), with their bend too (Curvature), or only from where they end (Position). EachEdge asks for the two edges one by one, with a bulge for each. |
| `ChamferSrf` | A flat chamfer between two surfaces that cross or meet: so far back from the edge on the first, and so far on the second. The surfaces are cut back to it and joined with it. |
| `ConnectSrf` | Brings two untrimmed surfaces together at a corner: each is carried on from the edge clicked until it meets the other, and both are cut off where they meet and joined. |
| `ConvertToSingleSpans` | Cuts untrimmed surfaces at every knot inside them, into pieces of one span each. |
| `CreaseSplitting` | Chooses what becomes of a surface a command makes with a crease in it (Loft or ExtrudeCrv from a curve with a corner, say): it stays one folded surface, or is cut along the crease into smooth ones that are joined. |
| `CutPlane` | A flat surface through objects along a line drawn on the construction plane, standing upright and large enough to cut them through: to trim or split with. |
| `DevLoft` | A strip between two curves that can be unrolled flat, as nearly as the curves allow: its straight rulings are placed where the strip does not twist. |
| `DivideAlongCreases` | Cuts surfaces apart along their creases (where full knots let them fold). |
| `Drape` | A surface dropped like a cloth over everything inside a rectangle on the construction plane. |
| `EdgeSrf` | A surface from two, three or four edge curves. |
| `ExtendSrf` | Lengthens an untrimmed surface from the edge clicked, carrying on smoothly. |
| `ExtrudeCrv` <br><small>also `Extrude`</small> | Curves pulled straight out of the construction plane by a distance, or along a Direction given by two points. BothSides pulls both ways; Solid caps flat closed curves into solids; DeleteInput takes the curves away. |
| `ExtrudeCrvAlongCrv` | Curves carried along a path curve without turning. |
| `ExtrudeCrvTapered` | Curves pulled out of the construction plane with a draft angle, narrowing (or with a minus angle, widening) as they go. Closed curves become solids. |
| `ExtrudeCrvToPoint` | Curves drawn in to a point, like a cone. |
| `FilletSrf` | A rolling-ball fillet between two surfaces, which are cut back to it. |
| `FilletSrfCrv` | A fillet of one radius between a surface and a curve: everywhere along the curve, the arc that passes through the curve and touches the surface, on the side of the surface clicked. |
| `FilletSrfToRail` | A fillet from a rail curve on one surface to another surface: everywhere along the rail, the arc of the ball that touches the first surface there and touches the second too. Its radius changes along the rail as it must. |
| `Fin` | A surface standing on a surface along a curve: the curve pulled out along the surface normals. |
| `FitSrf` | Refits surfaces with as few control points as a tolerance allows. |
| `Flip` <br><small>also `Dir`, `Reverse`</small> | Turns surfaces, polysurfaces and meshes inside out (their normals point the other way), and curves round. |
| `Heightfield` | A surface whose height follows the brightness of a picture. |
| `Loft` | A surface through curves, in the order picked: Normal, Tight (closer to the curves between them), Loose (the curves become its control points) or Straight sections. Rebuild first gives every curve so many control points, and Refit as few as keep it within a tolerance; StartPoint and EndPoint bring it to a point. Closed goes on from the last to the first with no kink. |
| `MakeUniformUV` | Makes a surface’s knots evenly spaced along u, along v or both, keeping its control points: its shape changes a little, and its lines then run at an even pace. |
| `MatchSrf` | Moves an edge of an untrimmed surface onto an edge of another, as closely as its control points allow; with Tangency it leaves in the other’s direction, with Curvature it bends like it too. PreserveOpposite keeps its far edge as it was, by giving it more control points first when it has too few. |
| `MergeSrf` | Makes one surface of two untrimmed surfaces that share an edge. |
| `NetworkSrf` | A surface through a net of curves: every curve one way crosses every curve the other way. |
| `OffsetSrf` | A copy of surfaces and polysurfaces a distance off along their normals; BothSides makes one on either side, Solid fills the gap between into a solid, and DeleteInput takes the original away. |
| `Patch` | A surface fitted through curves, points, clouds and the points of meshes: a closed run of curves becomes its edge, the rest pull it into shape. Trim=No leaves the surface whole instead of cutting it off at that edge, and StartingSurface takes a surface of about the right shape to set out from. |
| `PlanarSrf` | Fills flat closed curves with flat surfaces; curves inside others become holes. |
| `Plane` | A flat rectangular surface on the construction plane by two corners; from its middle (Center), through three points (3Point), standing upright on an edge (Vertical), or square to a curve (AroundCurve). |
| `PlaneThroughPt` | A flat surface fitted through points and the ends of curves: the plane that lies nearest all of them, as large as they reach. |
| `RailRevolve` | A profile curve turned about an axis while it follows a rail curve round it, so the shape need not be round. |
| `RebuildUV` | Rebuilds surfaces along one way only (u or v), to cubic with a set number of control points; the other way is left as it is. |
| `RefitTrim` | Makes a trimmed edge of a surface an edge of the surface itself: the surface is made again between its opposite edge and the trim, so that it ends at the trim with no trimming there. The trim must cross the surface from one edge to the opposite one. |
| `ReplaceEdge` | Takes a trimmed edge off a trimmed surface and closes the border again: Extend carries the edges on either side on until they meet; Line puts a straight edge between their ends. |
| `Revolve` | Curves turned about an axis given by two points. A closed flat curve (a half section that reaches the axis, say) becomes a solid; Solid=No keeps it a surface. |
| `Ribbon` | A flat strip between a curve and its offset. |
| `RibbonOffset` | Offsets a curve in the construction plane and makes the surface between the curve and its offset: a ribbon along it, towards the side clicked. |
| `SetSurfaceTangent` | Sets the direction in which an untrimmed surface leaves one of its edges: the row of control points next to the edge is put along a direction given by two points, each as far from the edge as it was. |
| `ShrinkTrimmedSrf` | Cuts the surface under each trimmed face down to what the face uses, with a little to spare round it. The shape does not change; its control points then lie near it. |
| `ShrinkTrimmedSrfToEdge` | Cuts the surface under each trimmed face down as far as it will go: to the face’s own reach, with nothing to spare. The shape does not change. |
| `SplitRefitSurface` | Splits an untrimmed surface with a curve that crosses it from one edge to the opposite one, and makes both parts again as untrimmed surfaces that end at the curve. |
| `Squish` | Lays a curved surface, polysurface or mesh out flat on the construction plane as a pattern, even one that cannot truly be unrolled: its stretching and squeezing are spread as evenly as can be. The pattern’s outline is drawn too. SquishInfo tells how far from true it is; SquishBack carries marks drawn on it back onto the shape. |
| `SquishBack` | Carries points and curves drawn on a pattern made by Squish back onto the shape it was made from. Curves come back as polylines that follow the shape. |
| `SquishInfo` | Tells how far a pattern made by Squish is from true: its area against the shape’s, and how much its edges are stretched and squeezed. |
| `SrfControlPtGrid` | A surface with a grid of points as its control points, given row by row. |
| `SrfPt` | A surface from three or four corner points. |
| `SrfPtGrid` | A surface through a grid of points: the number of rows and of points in each, then the points row by row. |
| `SrfSeam` | Moves the seam of a surface that closes on itself (a tube, a revolved shape) to the place clicked. |
| `Sweep1` | Cross-section curves carried along one rail, turning with it. Each counts where it stands on the rail, and the surface goes smoothly from one to the next; round a closed rail it closes. RoadlikeTop keeps the sections level however the rail climbs and bends; RoadlikeFront and RoadlikeRight do so as seen from the front and the right. |
| `Sweep2` | Cross-section curves carried along two rails, stretched to span them. Their height is stretched with them, or kept as it was drawn (Height=Kept). |
| `TweenSurfaces` | Surfaces in between two surfaces. |
| `UnrollSrf` <br><small>also `Smash`, `FlattenSrf`</small> | Lays surfaces and polysurfaces out flat on the construction plane, to cut out and fold: the faces stay joined along edges that can be folds (Explode parts them all), Labels numbers the edges that were parted on the shape and on the flat, and Follow brings along curves and points that lie on it. Exact for faces that bend one way only; others are flattened as nearly as they can be, and it says how much they had to give. |
| `UnrollSrfUV` | Lays a surface out flat by its own u and v: lengths along u and along v are kept on average, as cloth laid out by its threads. For surfaces that curve both ways it is rougher than Squish, and quicker. |
| `Untrim` <br><small>also `UntrimAll`</small> | Takes the trims off trimmed surfaces, leaving the whole surface underneath: all of it that the model keeps (ShrinkTrimmedSrf makes that less). Under a flat or a round face, which has no edges of its own, it is the part the face reaches over. |
| `UntrimBorder` | Takes the outer trims off trimmed surfaces and keeps their holes: each becomes the whole of the surface it lies on, with its holes in it. |
| `UntrimHoles` | Fills the holes of flat trimmed surfaces, keeping their outer edge. |
| `VariableBlendSrf` | A blend between two surfaces that meet: a surface that leaves each of them in its own direction and with its own curvature, so many units back from the edge at its start and so many at its end. The surfaces are cut back to it. |
| `VariableChamferSrf` | A chamfer between two surfaces whose width changes from one end of the edge they meet at to the other. The surfaces are cut back to it. |
| `VariableFilletSrf` | A fillet between two surfaces whose radius changes from one end to the other. |
| `VariableOffsetSrf` | A copy of a surface offset by a different distance at each corner, changing evenly between them. |

## Trim, split and join (12)

| Command | What it does |
|---|---|
| `BooleanSplit` <br><small>also `SplitSolid`</small> | Cuts solids into closed pieces with cutting surfaces, polysurfaces or curves. |
| `Cap` | Fills the flat openings of polysurfaces, closing them into solids where it can. |
| `DupBorder` | Copies the open edges of surfaces and polysurfaces as curves. |
| `DupEdge` | Copies edges of polysurfaces and solids as curves. |
| `Explode` | Breaks objects into their parts: polylines and joined curves into pieces, polysurfaces into surfaces, block instances into objects, meshes into their separate shells. |
| `ExtractSrf` | Takes faces out of a polysurface as surfaces of their own. |
| `Intersect` | Curves where surfaces and polysurfaces meet, and points where curves cross them or each other. |
| `Join` | Joins curves end to end into one curve, surfaces and polysurfaces edge to edge (closed ones become solids), and meshes into one mesh. |
| `JoinCopy` | Joins copies of curves, surfaces, polysurfaces or meshes, and leaves the originals as they are. |
| `Project` | Projects curves and points onto surfaces and polysurfaces: straight along the view you pick in (View), square to the construction plane (CPlaneZ), or along a direction given by two points (Custom). DeleteInput takes the originals away. |
| `Split` | Cuts objects into pieces with cutting curves, surfaces or polysurfaces and keeps every piece. Point splits curves at points instead (as Enter does), and Isocurve cuts untrimmed surfaces along their own u or v lines, through points clicked on them. |
| `Trim` | Cuts away the parts of objects you click, along cutting curves, surfaces or polysurfaces. In a parallel view curves cut as seen; in Perspective a flat curve cuts square to its plane, any other along the construction plane’s z. |

## Solid (62)

| Command | What it does |
|---|---|
| `ArrayHole` | Copies a hole in rows and columns along the flat face it is in. |
| `ArrayHolePolar` | Copies a hole round a centre on the flat face it is in. |
| `BlendEdge` | Rounds an edge of a polysurface with a blend rather than an arc: a surface that runs on from the two faces with their own curvature, so far back from the edge at its start and so far at its end. The faces are cut back and all is joined again. |
| `Boolean2Objects` | Combines two solids in the way you choose: joined, their overlap, or one with the other cut out. |
| `BooleanDifference` | Cuts solids out of others: first those to cut from, then those to cut away. What falls apart comes as so many solids. With DeleteInput=No the solids used stay as well. |
| `BooleanIntersection` | Keeps where solids of a first set and solids of a second overlap. With DeleteInput=No the solids used stay as well. |
| `BooleanUnion` | Joins solids into one. Those that do not touch the rest stay by themselves. With DeleteInput=No the solids joined stay as well. |
| `Boss` | Raises a flat closed curve lying on a solid into a boss of a height, joined to the solid. |
| `Box` | A box by two corners of its base on the construction plane and a height; Diagonal takes two opposite corners in space, 3Point the base by an edge and a width, Vertical a base that stands upright, Center its middle. |
| `ChamferEdge` | Bevels edges of a solid or polysurface: click them, or type all. |
| `Cone` | A cone by the middle of its base, radius and height; its base may be given in any of the ways of Circle, and a height less than nought points it down. |
| `ConvertExtrusion` | Makes plain surfaces and polysurfaces of extrusions: they look the same, are no longer picked by SelExtrusion, and go to Rhino files as polysurfaces. |
| `CopyHole` | Copies a hole along the flat face it is in: click the hole’s rim, then a point to copy from and points to copy to. |
| `CreateRegions` | Makes a solid of every closed region that surfaces and polysurfaces divide space into (or that a polysurface with edges shared by several faces holds), in place of them. |
| `CreateSolid` | Makes a solid from surfaces and polysurfaces that close in a volume between them: what sticks out beyond the volume is cut away. |
| `Cylinder` | A cylinder by the middle of its base, radius and height, standing on the construction plane; its base may be given in any of the ways of Circle (2Point, 3Point, Vertical, Tangent, AroundCurve, FitPoints), and BothSides makes it go both ways from there. |
| `DeleteFaces` | Removes faces from a polysurface, leaving it open there. |
| `Ellipsoid` | An ellipsoid by centre and its three half-axes, along the construction plane’s x, y and z. |
| `ExtractBadSrf` | Takes the faulty faces out of polysurfaces, as surfaces of their own (selected), and leaves the rest joined. |
| `ExtrudeSrf` | Surfaces pulled out by a distance into solids, along the construction plane’s z or a Direction given by two points. BothSides pulls both ways; with Solid=No the sides alone are made; DeleteInput takes the surfaces away. |
| `ExtrudeSrfAlongCrv` | Flat surfaces carried along a path curve into solids. |
| `ExtrudeSrfTapered` | Flat surfaces pulled out with a draft angle into solids. |
| `ExtrudeSrfToPoint` | Surfaces drawn in to a point into solids, like a pyramid. |
| `FilletEdge` | Rounds edges of a solid or polysurface: click them, or type all. Variable gives each fillet one radius at its start and another at its end. |
| `FoldFace` | Folds a flat face of a polysurface whose edges are all straight along a line across it: the part to the left of the line is turned up by one angle and the part to the right by another, and the faces round it follow. |
| `JoinEdge` | Joins two open edges that lie too far apart for Join: the surfaces are sewn together across the gap. The edge then lies a little off one of the surfaces; RebuildEdges puts edges back on their surfaces. |
| `MakeHole` | Cuts holes the shape of flat closed curves into a solid, straight along each curve’s normal; a depth of 0 goes right through. |
| `MakeSolid` <br><small>also `Join`, `Cap`</small> | Joins surfaces into one polysurface, closed into a solid when they enclose a volume. |
| `MergeAllCoplanarFaces` <br><small>also `MergeAllFaces`</small> | Makes one face of every run of faces that lie on the same plane or surface. |
| `MergeAllEdges` | Makes one edge of every run of edges of surfaces and polysurfaces that run on into one another along the same line or curve. |
| `MergeCoplanarFace` | Makes one face of two faces of a polysurface that share an edge and lie on the same plane or surface. (MergeAllCoplanarFaces does every such pair; MergeFaces is for meshes and SubD.) |
| `MergeEdge` | Merges an edge of a surface or polysurface with the edges it runs on into at its ends, along the same line or curve. |
| `MirrorHole` | Makes mirror copies of a hole across a line on the flat face it is in. |
| `MoveEdge` | Moves an edge of a polysurface whose edges are all straight; the faces round it are made again through its new place: flat where they can be, and as flat triangles where they cannot. |
| `MoveHole` | Moves a hole along the flat face it is in: click the hole’s rim, then a point to move from and a point to move to. |
| `MoveUntrimmedEdge` | Moves an edge shared by untrimmed (four-sided) faces of a polysurface; the faces stretch to follow. |
| `MoveUntrimmedFace` | Moves an untrimmed (four-sided) face of a polysurface whose edges are all straight; the faces round it stretch to follow. |
| `NonmanifoldMerge` | Makes one polysurface of surfaces and polysurfaces that cross: each is cut where the others cross it, and all the pieces are kept, joined along edges that more than two faces may share. CreateRegions makes solids of the regions it holds. |
| `Paraboloid` | A paraboloid (a dish) by its vertex, focal length and height, opening along the construction plane’s z; Cap closes it into a solid. |
| `Pipe` | A round pipe along curves. A different radius at the end makes it taper, and Between gives it more radii at points on the way (one curve): it goes evenly from one to the next, or with Local holds near each and changes in the middle. Cap closes its ends, RoundCaps with half balls; ThickWall leaves it hollow, with a second radius inside. |
| `PlaceHole` | Places a hole the shape of a flat closed curve on a solid or surface where you click: the curve is laid on the face there, turned by an angle, and cut in to a depth (0 goes right through). |
| `PushPull` <br><small>also `MoveFace`</small> | Pulls flat faces of a solid out by a distance, or pushes them in with a minus distance. |
| `Pyramid` | A pyramid on a regular polygon: sides, centre, a corner of the base, and height. |
| `RebuildEdges` | Puts the edges of faces back on their surfaces, where joining across a gap (JoinEdge) or a loose tolerance pulled them off. Faces whose edges already lie on them are left alone. Edges that then no longer meet come apart. |
| `RemoveAllNakedMicroEdges` | Removes open edges shorter than the tolerance from surfaces and polysurfaces: the edges on either side are brought together where the tiny edge was. |
| `RevolvedHole` | Cuts a hole whose side has the shape of a profile curve turned about an axis: a countersink, a taper, a rounded pit. The profile is drawn as half the hole seen from the side; its base point is the middle of the hole at the surface, and a second point shows the axis, into the material. |
| `Rib` | Raises a rib from a flat curve to a solid: the curve is given a thickness (half to each side, in its own plane), pushed square to that plane until it meets the solid, and joined to it. |
| `RotateHole` | Turns a hole about a point on the flat face it is in. |
| `RoundHole` | Drills a round hole into a solid where you click, square to the face there; a depth of 0 goes right through. |
| `Shell` | Hollows a solid, leaving walls of a thickness; the faces you click (or type by number) are left open. |
| `Slab` | A solid wall from a curve: offset to a thickness and raised to a height. |
| `SolidPtOn` | Shows the corners of solids and polysurfaces, to be picked and moved like control points; the faces that meet there follow. PointsOff hides them again. |
| `Sphere` | A sphere by its middle and radius; or across two points (2Point), round the circle through three (3Point) or one that touches curves (Tangent), about a point of a curve (AroundCurve), through four points (4Point), or nearest to points (FitPoints). |
| `SphereTangentToThreeSurfaces` | A sphere of a given radius that touches three surfaces: it sits in the corner they make, on the side of each that the other two are clicked on. |
| `SplitEdge` | Divides an edge of a surface or polysurface in two at a point. The shape does not change: the edge has a corner more. |
| `SplitFace` | Divides faces of a surface or polysurface along curves (which cut as Trim’s do) and joins the pieces again so it stays one object. |
| `Torus` | A torus by its middle, the radius to the middle of its tube, and the tube’s radius, lying on the construction plane; that circle may be given in any of the ways of Circle. FixInnerDimension takes it for the inside of the ring instead. |
| `TruncatedCone` <br><small>also `TCone`</small> | A cone with its top cut off: base centre, base radius, height and top radius. |
| `TruncatedPyramid` <br><small>also `TPyramid`</small> | A pyramid with its top cut off: sides, centre, a corner of the base, height and the size of the top. |
| `Tube` | A tube: a cylinder with a round hole along it, by base centre, outer and inner radius, and height. |
| `UnjoinEdge` | Unjoins an edge two faces of a polysurface share: each face keeps an edge of its own there, and the polysurface is open along it. |
| `WireCut` | Cuts solids along a curve pushed straight through them, as a hot wire would, and keeps every piece. |

## SubD (34)

| Command | What it does |
|---|---|
| `Bridge` | Joins two cage faces that stand apart with a tunnel of faces between their edges; the two faces go. Within one SubD, or between two (which become one). |
| `Crease` <br><small>also `SubDCrease`</small> | Makes cage edges sharp: click near the middle of each edge. |
| `ExtrudeSubD` | Pulls a cage face out along its normal (or in, with a minus distance), growing new faces round it. |
| `MoveCagePoint` \* <br><small>also `EditPt`</small> | Moves one point of a SubD cage (the nearest to where you click). |
| `MultiPipe` | Builds a SubD frame of pipes round curves: the curves are cut where they meet, each piece becomes a pipe, and where pieces meet the pipes run into one another in a smooth joint. |
| `OffsetSubD` | A copy of a SubD moved out along its normals; Solid joins the two into a closed shell with a wall thickness. |
| `PackSubDFaces` | Packs the faces of SubDs into grids again: quads that join into rows and columns, bounded by creases, open edges and the lines of edges from every corner where other than four faces meet. SetPerFaceColorByFacePack colours the faces by pack. |
| `Radiate` | Makes a SubD the same all round an axis: what of it lies in the first wedge is kept and copied round, so many times. Its points then move together: move one, and its images round the axis follow (RemoveSymmetry frees them). |
| `RadiateFind` | Finds how many times round an axis a SubD is already the same, and holds it to that: its points then move together, as after Radiate. |
| `Reflect` | Mirrors a SubD across a line on the construction plane and joins the two halves where they touch the mirror. Its points then move together with their images in the mirror (RemoveSymmetry frees them). |
| `RemoveCrease` | Makes creased cage edges smooth again: click near each, or type All. |
| `RemoveSymmetry` | Frees SubDs of the symmetry Reflect, Radiate or RadiateFind hold them to: their shape stays, and their points move on their own again. |
| `RepairSubD` | Mends SubD cages: points in the same place are made one, faces left with fewer than three corners go, and so do points no face uses. |
| `SetPerFaceColorByFacePack` | Colours the faces of SubDs by the packs they are in, each pack in a colour of its own, so the grids the faces fall into can be seen. A SubD that has not been packed yet is packed first (PackSubDFaces). |
| `Stitch` | Makes two cage points one: the second moves onto the first, closing the gap between them. |
| `SubDBox` | A SubD box: a cage of quads on the construction plane, smoothed into a rounded shape. |
| `SubDCone` | A SubD cone by base centre, radius and height. |
| `SubDCylinder` | A SubD cylinder by base centre, radius and height; Cap closes its ends flat, with sharp rims. |
| `SubDDisplayToggle` | Shows SubDs as their flat cages, or smooth again. |
| `SubDEllipsoid` | A SubD ellipsoid by centre and its three half-axes, along the construction plane’s x, y and z. |
| `SubDExpandEdges` | Expands edges of a SubD cage into faces: each edge becomes a face, so wide to each side, and the faces beside it draw back. |
| `SubDFaceEdgeVertexToggle` | Sets which parts of a SubD’s cage Ctrl+Shift+click picks: Faces, Edges, Vertices or All. Next goes on to the next of these in turn, which is handy on a key. |
| `SubDivide` | Divides every face of SubD cages (and meshes) into smaller ones, for finer control; the smooth shape of a SubD stays the same. |
| `SubDLoft` | A SubD through curves, in the order picked: each curve gives a row of cage points. |
| `SubDPlane` | A flat SubD sheet on the construction plane, to pull into shape with its points on. |
| `SubDSmooth` \* | Sets how smooth SubDs are drawn and saved (levels of subdivision). |
| `SubDSphere` | A SubD ball by centre and radius. |
| `SubDSpinEdge` | Spins an edge between two faces of a SubD cage or a mesh: each of its ends steps on to the next corner round the two faces, so the two faces are divided another way. |
| `SubDSweep1` | A SubD from cross-section curves carried along a rail. |
| `SubDSweep2` | A SubD from cross-section curves carried along two rails. |
| `SubDTorus` | A SubD torus by centre, the radius to the middle of its tube, and the tube’s radius. |
| `SubDTruncatedCone` <br><small>also `SubDTCone`</small> | A SubD cone with its top cut off. |
| `ToNURBS` | Makes a NURBS polysurface of a SubD’s smooth surface: one patch for each cage quad. Exact where the cage is a regular grid; a close fit round points where three, five or more faces meet. Closed SubDs become solids. |
| `ToSubD` | Makes SubDs of other objects: a surface’s control points become the cage (so the SubD lies close to it); a mesh gives one cage face for each of its faces. |

## Mesh (87)

| Command | What it does |
|---|---|
| `3DFace` | A single mesh face through three or four points. |
| `AddNgonsToMesh` | Joins the faces of a mesh that lie in one plane and touch into single faces of many sides (n-gons). |
| `AlignVertices` | Moves vertices of meshes that lie within a distance of each other to one place, closing hairline gaps (the vertices are not joined: Weld does that). |
| `Bevel` | Bevels edges of a mesh or a SubD cage: each edge becomes a strip of faces, so far back on either side, flat with one segment and rounded with more. Edges that meet are bevelled one after another. |
| `ClearAllMeshes` | Throws away the triangles every surface and solid is shaded with, to make the model lighter. They are drawn by their edges until RefreshShade shades them again; a model saved so is shaded again when it is opened. |
| `CollapseMeshEdge` | Closes up edges of a mesh you click: the two ends of each become one vertex at its middle. |
| `CollapseMeshFace` | Closes up faces of a mesh you click: the corners of each become one vertex at its middle. |
| `CollapseMeshFacesByArea` | Closes up every face of a mesh smaller than an area you give, or larger than another. |
| `CollapseMeshFacesByAspectRatio` | Closes up every sliver of a mesh: faces whose longest side is more than so many times their shortest. |
| `CollapseMeshFacesByEdgeLength` | Closes up every edge of a mesh shorter than a length you give, shortest first. |
| `CollapseMeshVertex` | Moves vertices of a mesh you click onto the nearest vertex each shares an edge with. |
| `ComputeVertexColors` | Gives every vertex of a mesh the colour its texture has there. The mesh then shows those colours in shaded views without the picture, and carries them into colour-printing files. |
| `CullDegenerateMeshFaces` | Removes mesh faces that have no area. |
| `DeleteMeshFaces` \* | Removes the faces of a mesh you click. |
| `DeleteMeshNgons` | Divides the faces of more than four sides (n-gons) of a mesh back into triangles. |
| `DupMeshEdge` | Draws lines along edges of a mesh you click. |
| `DupMeshHoleBoundary` | Copies the open edges of meshes as polylines. |
| `ExtractAnalysisMesh` | Makes meshes of the triangles surfaces, polysurfaces and SubDs are drawn with, as they are. |
| `ExtractConnectedMeshFaces` <br><small>also `ExtractMeshPart`</small> | Takes out the faces joined to the one you click, as far as edges sharper than an angle. |
| `ExtractDuplicateMeshFaces` | Takes faces that lie exactly on an earlier face of the same mesh out into a mesh of their own. |
| `ExtractMeshEdges` | Copies every edge of a mesh as a line (for meshes of a few thousand edges). |
| `ExtractMeshFaces` | Takes the faces of a mesh you click out of it, as a mesh of their own. |
| `ExtractMeshFacesByArea` | Takes the faces of a mesh whose area lies between two sizes out of it. |
| `ExtractMeshFacesByAspectRatio` | Takes the slivers of a mesh out into a mesh of their own: faces whose longest side is more than so many times their shortest. |
| `ExtractMeshFacesByDraftAngle` | Takes out into a mesh of their own the faces of a mesh that lean from the pull direction (the construction plane’s z) by an angle between two you give: 0° faces straight up it, 90° stands along it, 180° faces down. |
| `ExtractMeshFacesByEdgeLength` | Takes out into a mesh of their own the faces of a mesh with an edge longer than one length, or shorter than another. |
| `ExtractNonManifoldMeshEdges` | Takes out into a mesh of their own the faces of a mesh on edges where more than two faces meet. |
| `ExtractPipedCurve` | Makes meshes of the pipes drawn about curves (ApplyCurvePiping). The curves keep their pipes. |
| `ExtrudeMesh` | Pulls an open mesh straight out of the construction plane into a closed slab. |
| `Fill` | Fills a hole in a mesh or a SubD cage: click one of the open edges round it. Face makes one face of the whole ring; Fan makes triangles about its middle. |
| `FillMeshHoles` <br><small>also `FillMeshHole`</small> | Closes the holes of meshes with new faces. |
| `HideRenderMesh` | Hides what ShowRenderMesh shows. |
| `InsertEdge` | Puts a loop of edges into a mesh of quads or a SubD cage. Ring: across the ring of the edge you click, dividing every quad of the ring in two. Loop: beside the loop the edge you click belongs to, on the side you show. |
| `InsertPoint` | Adds corners to the edges of a mesh or a SubD cage where you click, and an edge between each corner and the next when both lie on one face (the face is divided). |
| `Inset` | Insets faces of a mesh, a SubD cage or a polysurface: each face is made smaller inside itself, its edges moved a distance towards its middle, with a ring of faces between. On a polysurface the face must be flat, with no holes. |
| `MatchMeshEdge` | Closes small gaps between the open edges of meshes by moving points that are within a distance of each other together. |
| `Merge2MeshFaces` | Makes two triangles of a mesh that share an edge into one quad: click the edge between them. |
| `MergeFaces` | Makes one face of several faces of a mesh or a SubD cage that join into one patch. |
| `Mesh` <br><small>also `ExtractRenderMesh`</small> | Makes meshes of surfaces, polysurfaces and SubDs: triangles within a distance of the true surface. |
| `MeshBooleanDifference` | Cuts closed meshes out of others. |
| `MeshBooleanIntersection` | Keeps where closed meshes overlap. |
| `MeshBooleanSplit` <br><small>also `MeshSplit`</small> | Cuts closed meshes by others and keeps both the part outside and the part inside. |
| `MeshBooleanUnion` | Joins closed meshes into one. |
| `MeshBox` | A mesh box by two corners of its base on the construction plane, a height, and how many faces along each side. |
| `MeshCone` | A mesh cone by base centre, radius and height. |
| `MeshCylinder` | A mesh cylinder by base centre, radius and height. |
| `MeshEllipsoid` | A mesh ellipsoid by centre and its three half-axes, along the construction plane’s x, y and z. |
| `MeshFromLines` | Makes a mesh from a net of lines: a face for every ring of three or four lines with no line across it. |
| `MeshFromPoints` <br><small>also `MeshPatch`</small> | A mesh through points, point clouds and points along curves, as they lie over the construction plane (a Delaunay mesh). |
| `MeshIntersect` | The polylines along which meshes cut through each other. |
| `MeshOutline` | The outline of meshes (or anything with faces) as the active view sees them, laid on the construction plane: the edges between a face that is seen and one that is not, and open edges, as curves. |
| `MeshPlane` | A flat mesh on the construction plane by two corners, with a number of faces each way. |
| `MeshRepair` | Mends meshes in one go: welds points that coincide, drops faces with no area and points no face uses, turns faces to agree, and fills holes if asked. |
| `MeshSelfIntersect` | The polylines along which meshes cut through themselves. |
| `MeshSphere` | A mesh sphere by centre and radius: with rings like a globe (UV), or of even triangles (Ico). |
| `MeshToNURB` | Turns a mesh into a polysurface with one flat face for each triangle; closed meshes become solids. For meshes of a few thousand faces at most. |
| `MeshTorus` | A mesh torus by centre, the radius to the middle of its tube, and the tube’s radius. |
| `MeshTrim` | Trims a mesh with other meshes that pass through it: the mesh is cut where they cross, and the part you click is taken away. |
| `MeshTruncatedCone` <br><small>also `MeshTCone`</small> | A mesh cone with its top cut off. |
| `OffsetMesh` | A copy of a mesh moved out along its normals; Solid joins the two into a closed shell with a wall thickness. |
| `PatchSingleFace` | Closes each hole of a mesh with one face: the hole’s rim becomes a face of as many sides as the rim has edges. |
| `PlanarMesh` <br><small>also `MeshPolyline`</small> | Fills closed flat curves with a flat mesh; curves inside others are holes. |
| `PointCloudContour` | Curves through the points of a cloud that lie near each of a row of parallel planes, a set distance apart: contours through a scan. The planes stand square to a line given by two points. |
| `PointCloudSection` | A curve through the points of a cloud that lie near an upright plane, drawn as a line on the construction plane: a section through a scan. |
| `QuadrangulateMesh` | Pairs the triangles of a mesh into quads where two lie nearly flat together and make a convex quad. |
| `QuadRemesh` | Makes a mesh of four-sided faces of a size you give from surfaces, polysurfaces, meshes and SubDs; the objects themselves stay. A single surface is cut along its own lines. A closed shape is cut by a grid: its sharp edges and corners are kept, and its faces run along x, y and z. Anything else has each of its faces cut from its middle. |
| `RebuildMesh` | Makes a mesh again from its triangles alone: vertices no face uses, faces that have closed up, quads and n-gons, and the places of a texture on it are all taken away. |
| `ReduceMesh` | Makes a mesh of fewer triangles that keeps the shape. |
| `ReducePointCloud` | Thins a point cloud out to a number of points, spread evenly through it. |
| `RefreshShade` | Makes anew the triangles that surfaces and solids are shaded, rendered and exported with. Standard is as they are made to begin with; Fine follows curved faces four times closer; or type how far the triangles may stand off the true face. |
| `ShowRenderMesh` | Shows the triangles surfaces, polysurfaces and SubDs are drawn with: the mesh a render and a printing file are made from. |
| `ShrinkWrap` | Wraps one closed mesh round everything picked: surfaces, polysurfaces, meshes (open, broken or in pieces), SubDs, point clouds and points. Its faces are four-sided, of a size you give; it stands a distance you give outside the shapes, or is drawn tight onto them (0). Gaps and holes narrower than a face are closed over: a broken scan becomes something that can be printed. |
| `Slide` | Slides a corner of a mesh or a SubD cage along one of its edges, or an edge along the edges at its ends: so far towards the neighbours on the side you show, as a share of the way. |
| `SplitDisjointMesh` | Makes separate meshes of the parts of a mesh that do not touch. |
| `SplitMeshEdge` | Divides edges of a mesh where you click on them; the faces on each edge are divided with it. |
| `SplitMeshWithCurve` | Divides a mesh along a curve drawn on it or near it: the mesh is cut where the curve, pushed through it square to the mesh, passes, and comes apart there. A curve that does not reach right across (or close on itself) leaves the mesh whole. |
| `SwapMeshEdge` | Turns edges of a mesh you click: the edge two triangles share is swapped to run between their other two corners. |
| `ToggleRenderMesh` | Shows the triangles objects are drawn with if they are hidden, and hides them if they show. |
| `TriangulateMesh` | Divides every quad and n-gon of a mesh into triangles. |
| `TriangulateNonPlanarQuads` | Divides into triangles the quads of a mesh that are not flat. |
| `UnifyMeshNormals` | Turns faces so neighbours agree which way is out; for a closed mesh, so that out is out. |
| `Unweld` | Gives every face of a mesh points of its own, so faces can be taken apart and are shaded flat. |
| `UnweldEdge` | Parts a mesh along edges you click: the faces on either side of each get vertices of their own, so the edge shades sharp and the mesh can come apart there. |
| `UnweldVertex` | Gives every face round the vertices you click a vertex of its own there. |
| `Weld` | Makes one point of mesh points that lie in the same place, so the faces there are joined. |
| `WeldEdge` | Joins a mesh along edges you click: vertices lying in one place at the ends of each become one, so the edge shades smooth. |
| `WeldVertices` | Makes the vertices of a mesh you click into one vertex, at their middle. |

## Transform (57)

| Command | What it does |
|---|---|
| `Align` | Lines objects up by their boxes on the construction plane: left, right, top, bottom, or by their middles. |
| `AlignProfiles` | Lines one curve up to another: the second is moved, turned and made larger or smaller (the same every way) so that its ends lie on the ends of the first. Closed curves, which have no ends, are brought middle to middle. |
| `ApplyMesh` <br><small>also `ApplyMeshUVN`</small> | Lays meshes, points and curves that lie on the construction plane onto a surface: the rectangle that holds them becomes the whole surface, and what stands above the plane stands off the surface by as much. |
| `Array` | Copies objects into rows, columns and levels along the construction plane’s x, y and z. |
| `ArrayCrv` | Copies objects along a curve, evenly spaced and turning with it. |
| `ArrayCrvOnSrf` | Copies objects along a curve that lies on an untrimmed surface, evenly spaced, each turned to stand on the surface: the construction plane at the base point is laid on the surface at each place, its x along the curve. |
| `ArrayLinear` | Copies in a row: a number of them, each the distance between two points from the last. |
| `ArrayPolar` | Copies round a centre, about the construction plane’s z; each copy may also step up along it. |
| `ArraySrf` | Copies objects in a grid over a surface, each standing upright on it. |
| `Bend` | Bends objects: a straight spine between two points is curved into an arc through a third. |
| `BoxEdit` | Sets the size of objects’ bounding box along the construction plane’s x, y and z (0 leaves a size as it is), about its middle. |
| `Cage` | Makes a cage: a box of control points, round objects you pick or between two corners and a height, with so many control points each way. CageEdit puts objects in it. |
| `CageEdit` | Puts objects in a cage, so that they bend as its control points are moved: in a cage you pick, or in a new one made round them (BoundingBox). The cage’s points are shown, ready to move; the objects follow at once. |
| `Copy` <br><small>also `Co`</small> | Copies objects from one point to others (Enter stops); InPlace leaves a copy exactly where the original is. |
| `Distribute` | Spaces objects evenly between the first and the last, along the construction plane’s x, y or z. |
| `ExtractOriginalCaptives` | Adds copies of objects held in a cage as they were before the cage bent them. |
| `Flow` | Makes objects that lie along one curve lie along another; Stretch fits them to the new curve’s length. |
| `FlowAlongSrf` | Makes objects that lie on one surface lie on another: each point keeps its place across the surface and its height off it. |
| `GumballAlignment` | Sets which way the gumball’s arrows point: along the World’s axes, along the construction plane of the view worked in (CPlane), along the selected object’s own directions (Object: a block instance’s, a flat curve’s plane, a surface’s u, v and normal), or across, up and towards you in the view (View). A gumball that was moved by hand goes back to its place. |
| `GumballAutoReset` | Sets whether the gumball stands as its alignment says again after every drag (On), or stays turned as the drag left it (Off), so that the next drag goes on along the turned arrows. |
| `GumballDynamicRelocate` | Lets the next drag of the gumball’s arrows or arcs move and turn the gumball itself, leaving the objects where they are: a way of putting it by eye. After that one drag the gumball works as before, from its new place. |
| `GumballRelocate` | Puts the gumball somewhere else on what is selected, and turns it: its new origin, then a point its first arrow points to and one its second points towards (Enter keeps the directions). The selection then turns about that point and moves along those arrows. GumballReset puts it back. |
| `GumballReset` | Puts the gumball back in the middle of what is selected, turned as its alignment says, after it was moved or turned by hand. |
| `GumballScaleMode` | Sets where the gumball’s scale handles stand. Relative: just beyond the arrows, the same on the screen for any object. Absolute: at the edges of what is selected, so that dragging a handle is dragging the object’s own end. The arrows and arcs are not changed. |
| `GumballSettings` | Changes how the gumball looks: its Size on the screen in pixels, and whether its Arcs for turning and its Handles for scaling are shown. |
| `Maelstrom` | Swirls objects about a point on the construction plane: the full angle inside the first radius, fading to nothing at the second. |
| `Mirror` <br><small>also `Mi`</small> | Mirrors objects across a line on the construction plane, leaving the original (Copy=No removes it); XAxis and YAxis take a line along the plane’s x or y through a point, and 3Point a plane through three points. |
| `Move` <br><small>also `M`</small> | Moves objects from one point to another; Vertical moves them straight up or down from the construction plane by a distance. |
| `MoveUVN` | Moves the control points you have picked on surfaces along the surface there: so far along its u, so far along its v, and so far off it along its normal. |
| `Orient` | Moves and turns objects so two reference points land on two target points; Scale also sizes them to fit, Copy leaves the original. |
| `Orient3Pt` | Moves and turns objects so three reference points land on three target points. |
| `OrientCrvToEdge` | Copies a flat curve onto an edge of an untrimmed surface, standing square to the edge: the curve’s own plane is put across the edge at the point clicked, its x along the surface’s normal there. Enter ends it; each point clicked places another copy. |
| `OrientOnCrv` | Places copies of objects on a curve: a base point goes to points on the curve, square to it there. |
| `OrientOnSrf` | Stands objects on a surface: a base point on the construction plane goes to points on the surface, upright along its normal there. |
| `ProjectToCPlane` | Flattens curves, points, surfaces and meshes onto the construction plane. |
| `ReleaseFromCage` | Lets objects go from the cage that holds them: they stay as it has bent them, and no longer follow it. |
| `RemapCPlane` | Puts objects on another view’s construction plane, as they lie on this one. |
| `RememberCopyOptions` | Sets whether the commands that ask “Copy?” (Rotate, Scale, Mirror, Orient…) offer the answer you gave last time, so Enter repeats it. Off, they offer No each time. |
| `Rotate` <br><small>also `Ro`</small> | Turns objects about a point, round the construction plane’s z: by an angle, or from one point to another (Reference). Copy leaves the original. |
| `Rotate3D` | Turns objects about an axis given by two points: by an angle, or from one point to another (Reference). Copy leaves the original. |
| `Scale` <br><small>also `Sc`</small> | Scales objects evenly about a point: by a factor, or so that one point comes as far as another (Reference). Copy leaves the original. |
| `Scale1D` | Stretches objects one way only: along the line from an origin to a second point, by a factor or so that one point comes as far along as another (Reference). Copy leaves the original. |
| `Scale2D` | Scales objects along the construction plane’s x and y, leaving their height as it is: by a factor, or so that one point comes as far as another (Reference). Copy leaves the original. |
| `ScaleByPlane` | Stretches objects away from a plane: square to it only, by a factor. The plane is the construction plane, moved to a point you give. |
| `ScaleNU` | Scales objects by a different factor along each of the construction plane’s x, y and z. |
| `ScalePositions` | Moves objects apart or together about a point, without changing their sizes: each goes to where its middle would be if everything were scaled. |
| `SetPt` | Lines objects’ points up: sets their x, y or z on the construction plane to that of a point. |
| `Shear` | Slants objects: points move sideways in proportion to their distance along a reference direction from an origin. |
| `Smooth` | Evens out curves, surfaces, meshes and SubDs by pulling each control point towards the middle of its neighbours. |
| `SoftEditCrv` | Pulls a point of a curve to another place: the curve follows over a distance along it to either side, less and less the further from the point. |
| `SoftEditSrf` | Pulls a point of a surface to another place: the surface follows out to a distance round the point, less and less the further away. |
| `SoftMove` | Moves the part of objects near a point, less and less the further away, out to a radius. |
| `SoftTransform` | Moves, turns or scales the part of objects near a point, less and less the further away, out to a radius: what lies at the point is changed in full, what lies beyond the radius not at all. |
| `Splop` | Copies objects onto a surface and wraps them to its shape: a base point on the construction plane goes to the point you click on the surface, what lies round it is laid along the surface and what stands above it stands off the surface. Each click places another copy; Enter ends. |
| `Stretch` | Stretches the part of objects between two points along the line through them; what lies beyond moves along unchanged. |
| `Taper` | Narrows or widens objects along an axis: by one factor at its start and another at its end. |
| `Twist` | Twists objects about an axis: nothing at its start, the full angle at its end. |

## Edit (74)

| Command | What it does |
|---|---|
| `AddMissingBlockAttributeKeys` | Gives block instances the attribute keys their block has and they lack, each with what the block’s text says. Instances placed before an attribute was added to their block are brought up to date so. |
| `AddObjectsToBlock` | Adds objects to a block where one of its instances stands: they leave the model and appear in every instance of the block. |
| `AddToGroup` | Adds objects to the group of another object. |
| `Block` | Makes a block of objects: a definition kept once, shown wherever an instance of it is placed. The objects are replaced by the first instance. Giving the name of a block that exists redefines it, and every instance follows. |
| `BlockEdit` | Opens a block for editing where one of its instances stands: its objects are put in the model as ordinary objects, to change with any command. Run it again to finish: Done writes them back into the block (every instance follows), Cancel throws the changes away, Add and Remove put other objects into the block or take some out of it. |
| `BlockManager` | Lists the blocks and how often each is used; renames or deletes one; Update reads a linked block again from its file. |
| `BlockResetScale` | Sets block instances back to the size of their block, keeping where they are and how they are turned. |
| `BringForward` | Draws objects one step further forward among flat things that lie on one another. |
| `BringToFront` | Draws flat things that lie on others (curves, hatches, pictures, text) in front of all the rest. |
| `ChangeLayer` | Moves objects to a layer, by name; a name that is not there yet makes the layer. |
| `ChangeToCurrentLayer` | Moves objects to the current layer. |
| `ClearDrawOrder` | Forgets what was brought forward or sent back: everything is drawn where it lies. |
| `ClearUndo` | Forgets every step of Undo and Redo, to free memory in a long session. The model stays as it is. |
| `ConvertTextToBlockAttribute` | Turns texts into block attributes: each gets a key and a question. Put in a block, such a text is written anew by every instance from the instance’s own text under that key (SetUserText); what the text says now is what instances without it read. |
| `CopyLinkedBlockDefinition` | Makes a copy of a linked block under a new name, kept in this model alone: it no longer follows its file, so it can be changed without touching the instances of the linked one. |
| `CopyToClipboard` | Keeps a copy of objects to paste later, here or after opening another model. |
| `CopyToLayer` | Copies objects onto another layer, where they are. |
| `CreateUniqueBlock` | Gives an instance a copy of its block under a new name, so it can be changed without the others following. |
| `Cut` | Removes objects and keeps them to paste later. |
| `Delete` <br><small>also `Del`, `Erase`</small> | Removes objects. With control points picked it removes those; with faces of solids, meshes or SubDs picked it removes those. |
| `DupLayer` | Makes a copy of a layer, with copies of everything on it. |
| `ExplodeBlock` | Turns block instances into ordinary objects where they stand. |
| `GetDocumentUserText` | Tells the text kept with the model. |
| `GetUserText` | Tells the text kept with objects under a key, or under every key. |
| `Group` | Makes a group of objects, so that picking one picks them all. |
| `Hide` | Hides objects; Show brings them back. |
| `HideSwap` <br><small>also `SwapHidden`</small> | Hides what is shown and shows what was hidden. |
| `History` | Turns History on or off: with Record on, lofts, sweeps, offsets and the like remember what they were made from and follow when it changes. |
| `HistoryPurge` | Cuts objects loose from what they were made from: they no longer follow changes. |
| `HistoryUpdate` | Makes everything that follows other objects again now, from those objects as they stand. |
| `Hyperlink` | Keeps a web address on objects (Set), opens the one an object has (Open), or takes them away (Clear). |
| `Insert` | Places an instance of a block at a point, scaled and turned about the construction plane’s z. File places a model file as a linked block instead: the block remembers its file, and BlockManager Update reads it again. An instance starts with what the block’s attribute texts say. |
| `Isolate` | Hides everything but the objects picked; Unisolate brings the rest back. |
| `IsolateLock` | Locks everything but the objects picked; UnisolateLock unlocks the rest again. |
| `Layer` | Works on layers by name: New, Current, Rename, Colour, On, Off, Lock, Unlock, Move, Delete or List. A layer may lie in another: Walls::Outer is the layer Outer in the layer Walls, and is off or locked when Walls is. Move puts a layer, with all in it, into another. The Layers panel does the same with clicks. |
| `LayerStateManager` | Keeps which layers are on, locked and what colour under a name, sets a kept state again, or forgets one. |
| `Linetypes` | Lists the linetypes there are, with their dashes and gaps. |
| `Lock` | Locks objects: they are seen and snapped to, but cannot be picked or changed. |
| `LockSwap` | Locks what is unlocked and unlocks what was locked. |
| `MatchLayer` | Moves objects to the layer of another object. |
| `MatchProperties` | Gives objects the layer, colour, linetype and material of another object. |
| `NamedPosition` | Keeps where objects stand under a name, and puts them back there later: Save keeps the objects picked as they are now; Restore puts every one of them that still exists back as it was; Delete and List do as they say. |
| `OneLayerOff` | Turns off the layer of an object you pick. |
| `OneLayerOn` | Turns every layer off but one, which becomes current. |
| `Paste` | Puts the copied objects into the model, where they were, and selects them. |
| `PointsOff` <br><small>also `F11`</small> | Hides control points and edit points, and lets go of any that were picked. |
| `PointsOn` <br><small>also `F10`</small> | Shows the control points of the selection, to be picked and moved one by one; they stay shown when the selection changes. |
| `Properties` | Opens the Properties panel for the selection. |
| `Purge` | Removes what the model no longer uses: empty layers (but the current one) and blocks that are placed nowhere. |
| `Redo` | Does the undone change again. |
| `RedoMultiple` | Does several undone changes again. |
| `RemoveFromGroup` | Takes objects out of their group, leaving the rest grouped. |
| `ReplaceBlock` | Makes instances show another block instead. |
| `RescueBlockOrphans` | Mends what blocks can leave behind. Blocks that no instance shows are put in the model as ordinary objects on the layer "Rescued", at their base points, so their geometry can be seen and used again; instances whose block is gone, which draw nothing and cannot be clicked, are taken out. |
| `SendBackward` | Draws objects one step further back among flat things that lie on one another. |
| `SendToBack` | Draws flat things that lie on others behind all the rest. |
| `SetDocumentUserText` | Keeps a piece of text with the model under a key; an empty value removes the key. |
| `SetGroupName` | Gives the group of an object a name of your own. |
| `SetLayerLinetype` | Sets how the lines of everything on a layer are drawn. |
| `SetLayerToObject` | Makes the layer of an object you pick the current layer. |
| `SetLinetype` | Sets how the lines of objects are drawn: continuous, dashed, dotted and so on, or as their layer says. |
| `SetLinetypeScale` | Sets how long dashes and gaps are drawn, for the whole model. |
| `SetObjectName` | Names objects, so they can be picked by name. |
| `SetUserText` | Keeps a piece of text with objects under a key of your choosing; an empty value removes the key. |
| `Show` | Shows every hidden object. |
| `ShowSelected` | Shows some of the hidden objects again: give their names or numbers (#3 is the third object in the model), or All. |
| `Undo` | Undoes the last change. |
| `UndoMultiple` | Undoes several changes at once. |
| `UndoSelected` | Takes back the last change made to the selected objects only: each goes back to how it was before the newest step of Undo that changed it, and everything else stays as it is. The going back is itself one step of Undo. |
| `Ungroup` <br><small>also `UngroupAll`</small> | Takes groups apart: the objects are single again. |
| `Unisolate` | Shows again what Isolate hid. |
| `UnisolateLock` | Unlocks again what IsolateLock locked. |
| `Unlock` | Unlocks every locked object. |
| `UnlockSelected` | Unlocks some of the locked objects: give their names or numbers (#3 is the third object in the model), or All. |

## Select (133)

| Command | What it does |
|---|---|
| `AddNextU` | Adds to the pick the control point next along u after each picked one. |
| `AddNextV` | Adds to the pick the control point next along v after each picked one. |
| `AddPrevU` | Adds to the pick the control point before each picked one along u. |
| `AddPrevV` | Adds to the pick the control point before each picked one along v. |
| `EditPtOn` | Shows edit points on curves: points that lie on the curve, which it follows when they are moved. PointsOn goes back to control points. |
| `HidePt` | Hides the picked control points, so that they are neither seen nor picked (ShowPt brings them back). |
| `Invert` | Selects what is not selected, and the other way round. |
| `InvertPt` | Picks the control points that are shown and not picked, and lets go of those that are. |
| `Lasso` | Picks the objects that lie wholly inside a loop you draw point by point in the view, and the shown control points inside it. |
| `NamedSelections` | Keeps the selection under a name, selects a kept one again, or forgets one. |
| `NextU` | Moves the pick from each picked control point to the next one along u. |
| `NextV` | Moves the pick from each picked control point to the next one along v. |
| `PrevU` | Moves the pick from each picked control point to the one before it along u. |
| `PrevV` | Moves the pick from each picked control point to the one before it along v. |
| `PtOffSelected` | Hides the control points of the objects you pick, leaving those of other objects shown. |
| `SelAll` | Selects everything that can be picked. |
| `SelAnnotation` \* | Selects every dimension, leader, text, dot and hatch. |
| `SelAnnotationStyle` | Selects the text, leaders and dimensions drawn by one annotation style. |
| `SelBadObjects` | Selects surfaces and polysurfaces that OpenCascade finds unsound. |
| `SelBlockInstance` | Selects every block instance. |
| `SelBlockInstanceNamed` | Selects every instance of one block. |
| `SelBoundary` | Selects objects that lie inside a closed curve, as seen square on to its plane. |
| `SelBox` <br><small>also `SelVolumeObject`</small> | Selects objects whose bounding boxes lie inside the bounding box of a picked object (or of two corners). |
| `SelBrush` | Picks every object a stroke you draw point by point passes over, as the view sees it. The width of the brush is in pixels. |
| `SelBrushPoints` | Picks every shown control point a stroke you draw point by point passes over. The width of the brush is in pixels. |
| `SelCaptives` | Selects every object that is held in a cage. |
| `SelChain` <br><small>also `SelConnected`</small> | Selects curves that touch end to end, starting from one. |
| `SelChildren` | Selects the objects made from the selected ones (their History children). |
| `SelCircular` | Selects circles and arcs. |
| `SelClippingPlane` | Selects every clipping plane. |
| `SelClippingPlaneInViewport` | Selects the clipping planes that are hiding things in the views: those that are not disabled. |
| `SelClosedCrv` | Selects every closed curve. |
| `SelClosedMesh` | Selects every closed mesh. |
| `SelClosedPolysrf` | Selects every closed polysurface (solid). |
| `SelClosedSrf` | Selects every surface that closes on itself. |
| `SelClosedSubD` | Selects SubDs that are closed all round. |
| `SelColor` <br><small>also `SelColour`</small> | Selects everything drawn in the colour of an object picked (or typed as #rrggbb). |
| `SelConnectedMeshFaces` | Picks the faces of a mesh joined to one you click, going on from face to face while they bend from one another by less than an angle. |
| `SelControlPoint` | Picks control points of an object by their numbers (0 is the first; All is every one). Its control points are shown. |
| `SelControlPointRegion` | Picks the control points of a surface in a block of its rows: from one row and column to another. |
| `SelControls` | Selects every cage that holds objects. |
| `SelCrossing` | Selects what a window given by two corners touches. |
| `SelCrv` | Selects every curve. |
| `SelDetail` | Picks every detail of a layout. The layouts window marks them, and commands that ask which detail take the one picked. |
| `SelDim` | Selects every dimension. |
| `SelDimAngular` | Selects every angle dimension. |
| `SelDimCentermark` | Selects every centre mark. |
| `SelDimLinear` | Selects every linear dimension. |
| `SelDimOrdinate` | Selects every ordinate dimension. |
| `SelDimOverride` | Selects the text, leaders and dimensions that do not look as their style says: a height of their own, a font of their own, or bold, italic or underlined. |
| `SelDimRadial` | Selects every radius and diameter dimension. |
| `SelDimTextOverride` | Selects the dimensions whose text was written by hand instead of being what they measure. |
| `SelDot` | Selects every dot. |
| `SelDup` | Selects objects that lie exactly on another like them, leaving the first of each set. |
| `SelDupAll` | Selects every object that lies exactly on another like it, the first of each set included. |
| `SelectionFilter` | Lets only some kinds of object be picked, until it is switched off again with None (or SelectionFilterNone): curves, surfaces, polysurfaces, meshes, SubDs, points, annotations or blocks. |
| `SelectionFilterEdges` | Sets whether Ctrl+Shift+click may pick edges of meshes and SubDs. Setting it turns the filter for parts on. |
| `SelectionFilterEnable` | Turns the selection filter on or off as a whole, without forgetting how it was set: the kinds of object SelectionFilter lets be picked, and the kinds of part (faces, edges, corners) Ctrl+Shift+click may pick. |
| `SelectionFilterFaces` | Sets whether Ctrl+Shift+click may pick faces of meshes and SubDs. Setting it turns the filter for parts on. |
| `SelectionFilterNone` | Switches the selection filter off: every kind of object can be picked again. |
| `SelectionFilterToggle` | Turns the selection filter off if it is on, and on again as it was set if it is off. |
| `SelectionFilterVertices` | Sets whether Ctrl+Shift+click may pick corners of meshes and SubDs. Setting it turns the filter for parts on. |
| `SelEdgeLoop` | Picks a loop of edges on a mesh of quads or a SubD: from the edge you click on through every vertex where four faces meet. |
| `SelEdgeRing` | Picks a ring of edges on a mesh of quads or a SubD: the edges that face one another across quads, starting from the edge you click. |
| `SelExtrusion` | Selects every surface and solid that is a flat outline pushed straight: boxes, prisms, cylinders, and what ExtrudeCrv makes. |
| `SelFaceLoop` | Picks a loop of faces on a mesh of quads or a SubD: the quads strung along the ring of the edge you click. |
| `SelFacesToBoundary` | Picks the faces of a mesh or a SubD that lie inside a boundary of edges: the edges already picked on it, with any you click now, and its open edges. Click a face inside. |
| `SelFence` | Selects curves that a fence line crosses, as seen on the construction plane. |
| `SelFontUse` | Selects the text, leaders and dimensions written in one font. |
| `SelGroup` | Selects the members of a group. |
| `SelHatch` | Selects every hatch. |
| `SelID` | Selects an object by its id (What shows it). |
| `SelKey` | Selects objects that carry user text under a key. |
| `SelKeyValue` | Selects objects whose user text has a value under a key. |
| `SelLast` | Selects what the last command made or changed. |
| `SelLayer` | Selects everything on a layer. |
| `SelLayerNumber` | Selects everything on a layer, by its number in the layer list (from 0). |
| `SelLeader` | Selects every leader. |
| `SelLight` | Selects every lamp. |
| `SelLine` | Selects every straight line. |
| `SelLinetype` | Selects curves drawn in a linetype. |
| `SelMappingWidget` | Selects the widgets of texture mappings that are shown (MappingWidget). |
| `SelMaterialName` | Selects every object that wears the material of a name, by itself or through its layer. |
| `SelMesh` | Selects every mesh. |
| `SelMeshEdges` | Picks the edges of meshes where the faces on either side turn from one another by an angle or more; open edges are picked too if asked. |
| `SelMeshFacesByArea` | Picks the faces of meshes with an area between two you give. |
| `SelMeshFacesByAspectRatio` | Picks the slivers of meshes: faces whose longest side is more than so many times their shortest. |
| `SelMeshFacesByDraftAngle` | Picks the faces of meshes that lean from the pull direction (the construction plane’s z) by an angle between two you give: 0° faces straight up it, 90° stands along it. |
| `SelMeshFacesByEdgeLength` | Picks the faces of meshes with an edge longer than one length, or shorter than another. |
| `SelMeshPart` | Picks the part of a mesh you click: the faces that share vertices with one another, up to edges where the mesh has been parted (unwelded). |
| `SelMirroredBlocks` | Selects block instances that have been mirrored. |
| `SelNakedMeshEdgePt` | Picks the vertices of meshes that lie on naked edges (edges with a face on one side only), as control points to move or weld. |
| `SelName` | Selects objects by name; * stands for any letters. |
| `SelNamedViewWidget` | Selects the cameras of named views that are shown (NamedViewWidget). |
| `SelNone` | Selects nothing. |
| `SelNonManifold` | Selects polysurfaces with an edge shared by more than two faces. |
| `SelObjectsWithHistory` | Selects every object that follows the objects it was made from. |
| `SelOpenCrv` | Selects every open curve. |
| `SelOpenMesh` | Selects every open mesh. |
| `SelOpenPolysrf` | Selects every open polysurface. |
| `SelOpenSrf` | Selects every surface that does not close on itself. |
| `SelOpenSubD` | Selects SubDs that have open edges. |
| `SelParents` | Selects the objects the selected ones were made from (their History parents). |
| `SelPicture` | Selects every picture standing in the model. |
| `SelPlanarCrv` | Selects every curve that lies in a plane. |
| `SelPlanarSrf` | Selects untrimmed surfaces that are flat. |
| `SelPolyline` | Selects every polyline. |
| `SelPolysrf` <br><small>also `SelPolysurface`</small> | Selects every polysurface. |
| `SelPrev` | Selects what was selected before. |
| `SelPt` | Selects every point. |
| `SelPtCloud` | Selects every point cloud. |
| `SelRectangular` | Selects closed polylines with four square corners. |
| `SelRefObject` \* | Selects every object that is lent from another model. |
| `SelRenderColor` | Selects everything with a render colour. |
| `SelSelfIntersectingCrv` | Selects curves that cross themselves. |
| `SelShortCrv` | Selects curves shorter than a length. |
| `SelSmall` | Selects objects whose bounding box is smaller across than a size. |
| `SelSrf` | Selects every surface: untrimmed ones and trimmed single faces. |
| `SelSubD` | Selects every SubD. |
| `SelSubDEdges` | Picks edges of SubDs by kind: creased, smooth, open (on a border), or shared by more than two faces. |
| `SelSubDFriendlyCrv` | Selects curves of the kind SubD edges are: degree 3, not rational, with even knots, and ends free of curvature (MakeSubDFriendly makes them). |
| `SelText` | Selects every text. |
| `SelTrimmedSrf` | Selects every trimmed surface. |
| `SelU` | Picks every control point in the same row along u as those picked. |
| `SelUntrimmedSrf` | Selects every untrimmed surface. |
| `SelUV` | Picks every control point in the same rows, along u and along v, as those picked. |
| `SelV` | Picks every control point in the same row along v as those picked. |
| `SelValue` | Selects objects whose user text has a value, under any key. |
| `SelVisible` | Selects everything that is shown. |
| `SelVolumePipe` | Selects objects that lie within a distance of a curve. |
| `SelVolumeSphere` | Selects objects that lie wholly inside a sphere. |
| `SelWindow` | Selects what lies wholly inside a window given by two corners. |
| `ShowPt` | Brings back the control points that HidePt hid. |

## View (105)

| Command | What it does |
|---|---|
| `3View` | Shows three viewports: Top and Front one above the other at the left, and Perspective the whole height at the right. |
| `4View` | Shows the four viewports a new window has: Top, Front, Right and Perspective, each a quarter of the view area. Viewports that were added, closed, split or floated are put back so. Run while the four are there, it lets each look from its own side again. |
| `Arctic` <br><small>also `RenderArctic`</small> | Shades everything white with soft shadows. |
| `AutoAlignCPlane` | Sets whether the construction plane of a perspective view turns by itself to the standard plane that faces you most squarely, each time the view has been turned. |
| `Back` \* | Shows the Back view in the viewport worked in. |
| `BackgroundBitmap` | A picture laid on the construction plane to draw over: Place brings one in from a file, Move and Scale shift and size it, Hide and Show do as they say, Remove takes it out. It is locked, so that drawing over it does not pick it. |
| `Bottom` \* | Shows the Bottom view in the viewport worked in. |
| `BringViewportToTop` | Brings the floating viewport worked in in front of the other floating ones. |
| `Camera` | Tells where the camera of the viewport is and what it looks at. |
| `ClearAllObjectDisplayModes` | Takes away every display mode that SetObjectDisplayMode gave to single objects: all follow the views again. |
| `CloseViewport` | Closes the viewport worked in. The docked viewports that are left share the view area evenly. The last viewport cannot be closed. |
| `CopyCPlaneToAll` <br><small>also `CopyCPlaneSettingsToAll`, `SynchronizeCPlanes`</small> | Gives every viewport the construction plane of the one worked in. |
| `CPlane` | Sets the construction plane of the viewport worked in: a new origin, through three points, raised or lowered (Elevation), turned (Rotate), one of the world’s (World), facing the view (View), that of a flat curve (Object), or the one before (Previous). |
| `CullControlPolygon` | Sets whether control points and their nets are hidden where shaded faces stand in front of them, so that only the points on the near side show and can be picked. |
| `DisableOsnap` | Switches object snaps off for a while, or back on. |
| `DollyZoom` | Changes the lens of a perspective view while moving the eye so that what it looks at stays the same size in the picture: a long lens from far off flattens the scene, a short one from close by deepens it. |
| `FlatShade` | Shades every facet flat, without smoothing across edges, or goes back to smooth shading. |
| `Front` \* | Shows the Front view in the viewport worked in. |
| `Fullscreen` | Fills the whole screen with the viewports, or goes back. |
| `Ghosted` \* | Shades surfaces see-through. |
| `GradientView` | Gives the viewport worked in a background that runs from one colour at the top to another at the foot. Off gives it back its plain background. |
| `Grid` | Shows or hides the grid, or sets the spacing points snap to. |
| `Gumball` | Turns the gumball (the handles for moving, turning and scaling the selection) on or off, as asked: On, Off or Toggle. |
| `Isometric` | Looks at the model from a corner without perspective: from the north-east, north-west, south-east or south-west. |
| `Left` \* | Shows the Left view in the viewport worked in. |
| `LinetypeDisplay` | Sets how dashed linetypes are drawn in the views. Model measures the dashes in the model’s units, so they grow as you zoom in; Screen measures them on the glass (a unit of the pattern is a millimetre), so they stay the same whatever the zoom. Scale makes every pattern longer or shorter. |
| `LockViewport` | Keeps the viewport worked in as it is: the mouse neither turns, moves nor zooms it. Run it again to let it go. |
| `MaxViewport` <br><small>also `SetMaximizedViewport`</small> | Fills the window with the viewport worked in, or goes back to four. |
| `MoveTargetToObjects` | Makes the active view look at the middle of objects, without turning it: the eye moves along with what it looks at. The view then turns about them. |
| `MPlane` | Ties the construction plane to an object: where the object is moved or turned, the plane goes with it, in every viewport. Attach takes the plane as it is now in the viewport worked in; Detach lets it go. |
| `NamedCPlane` | Keeps the construction plane under a name, sets a kept one again, or forgets one. |
| `NamedView` | Keeps the view under a name, shows a kept one again, or forgets one. |
| `NamedViewWidget` \* | Shows the cameras of named views in the model, or hides them. Move or turn one and the view it stands for goes with it. |
| `NewFloatingViewport` | Adds a viewport that floats over the others, looking as the one worked in does. ToggleFloatingViewport docks it among them. |
| `NewViewport` | Adds a viewport that looks as the one worked in does. The docked viewports share the view area evenly; floating ones stay where they are. |
| `NextOrthoViewport` | Makes the next parallel view (Top, Front, Right…) the one worked in. |
| `NextPerspectiveViewport` | Makes the next perspective view the one worked in. |
| `NextViewport` | Makes the next viewport the one worked in. |
| `NextViewportToTop` | Brings the floating viewport that lies furthest back to the front and makes it the one worked in: run it again and again to leaf through them. |
| `Nudge` \* | Sets how far Alt and an arrow key move what is selected: along the construction plane, or up and down with Page Up and Page Down. With Shift it is ten times as far, with Ctrl a tenth. |
| `OneView` | Works in one large Perspective viewport, with the construction plane turning to face you as you orbit: looking from above you draw on the ground, from the front on the upright plane across, from the side on the upright plane along. AutoAlignCPlane Off stops the turning; 4View brings back the four viewports. |
| `OrientCameraToSrf` | Looks squarely at a point of a surface: the eye stands off it along its normal, as far away as it was from what it looked at. |
| `Ortho` | Turns ortho (points keep to the construction plane’s x and y directions from the point before) on or off. |
| `Osnap` | Turns object snaps (points land on ends, middles, centres and so on) on or off. |
| `Pan` | Slides the view left, right, up or down by part of its width. |
| `Pen` \* | Draws black outlines on white, like a pen sketch. |
| `Perspective` \* | Shows the Perspective view in the viewport worked in. |
| `PerspectiveAngle` | Sets how wide the perspective view sees, as an angle; the lens length follows (35 mm film). |
| `PerspectiveMatch` | Sets the camera of the viewport worked in so that the model lies over a picture behind it (BackgroundBitmap): for six points or more, pick the point on the model, then the place in the view where the picture shows it. The points must not all lie in one plane. Enter after the last pair. The camera’s place, direction and lens are found from them. |
| `Plan` | Looks straight down on the construction plane. |
| `Planar` | Turns planar mode (points stay at the height of the point before) on or off. |
| `PrevViewport` | Makes the viewport before the one worked in. |
| `PrintDisplay` | Shows the model in the views as drawings print it: on white paper, each line in the ink and thickness its object or layer is printed with, and faces hiding what is behind them. Thickness makes all lines so many times as thick on the screen, to tell fine ones apart. Off goes back to the display mode the views were in. |
| `ProjectOsnap` | Turns projecting object snaps onto the construction plane on or off. |
| `PushViewportToBack` | Puts the floating viewport worked in behind the other floating ones. |
| `ReadViewportsFromFile` | Reads the named views and named construction planes of another NURBS Studio model into this one. |
| `RedoView` | Goes forward again after UndoView. |
| `Rendered` \* | Shades surfaces with their materials and soft light, without edges. |
| `Right` \* | Shows the Right view in the viewport worked in. |
| `RotateCamera` | Turns the camera where it stands, to look left, right, up or down. |
| `RotateView` | Turns the view about what it looks at: left, right, up or down by an angle. |
| `SelectionMenu` \* | Turns on or off the list that asks which is meant when a click falls where lines of several objects lie on one another. Off, the nearest is taken. |
| `SetActiveViewport` | Makes a viewport the one worked in, by the name of its view. |
| `SetDisplayMode` | Sets how the active view, or every view, draws the model: Wireframe, Shaded, Rendered, Ghosted, XRay, Technical, Pen or Arctic. |
| `SetObjectDisplayMode` | Gives objects a display mode of their own, whatever mode the views are in: a ghosted housing over shaded works, say. UseView lets them follow the views again. |
| `SetOrtho` | Turns ortho on or off, as asked: On, Off or Toggle. |
| `SetPlanar` | Turns planar mode on or off, as asked: On, Off or Toggle. |
| `SetSnap` | Turns grid snap on or off, as asked: On, Off or Toggle. |
| `SetView` | Shows a standard view in the viewport worked in: Top, Bottom, Front, Back, Right, Left or Perspective. Its construction plane comes with it. |
| `SetZoomExtentsBorder` | Sets how much room ZoomExtents leaves round the model: 1 fills the view to its edge, 1.15 (as a new window has it) leaves a margin, 2 shows the model at half the size. |
| `Shaded` <br><small>also `Shade`</small> | Shades surfaces in their layer colour, with edges. |
| `ShadeSelected` | In wireframe views, draws what is selected shaded, so that the thing worked on stands out as a solid among wires. Run it again to turn it off. |
| `ShowZBuffer` | Shows the viewport worked in as a picture of depth: what is near is light, what is far is dark. Run it again for the usual picture. ViewCaptureToFile saves it. |
| `Snap` | Turns grid snap (points land on the grid) on or off. |
| `Snapshots` | Keeps how the model is seen under a name, and brings it back in one go: the view, the display mode, which layers are on and locked, which objects are hidden and locked and how they look, and the render settings (sun, floor, background, size). With Positions it also keeps every object as it stands, and puts each back so. |
| `SnapSize` | Sets the spacing that points snap to when grid snap is on. |
| `SplitViewportHorizontal` | Divides the viewport worked in into an upper and a lower one, both looking as it did. |
| `SplitViewportVertical` | Divides the viewport worked in into a left and a right one, both looking as it did. |
| `SwapView` | Makes two viewports change places: each shows what the other showed, from where it looked, with its construction plane. |
| `SynchronizeViews` | Makes the other parallel views show the same part of the model at the same size as the active one: they look at what it looks at, as closely. |
| `Technical` \* | Draws like a technical drawing: outlines, with hidden lines dashed. |
| `TiltView` | Tilts the view: turns it about the line it looks along. |
| `ToggleFloatingViewport` | Lets the viewport worked in float over the others, or docks a floating one among them. |
| `Top` \* | Shows the Top view in the viewport worked in. |
| `Turntable` | Turns the active view round what it looks at until Esc is pressed, at so many seconds to the turn; the view is left where it stops. Nothing is kept with the model. |
| `UndoView` \* | Goes back to how the viewport worked in looked before it was last turned, moved or zoomed. RedoView goes forward again. |
| `ViewCaptureToClipboard` <br><small>also `ScreenCaptureToClipboard`</small> | Copies a picture of the viewport worked in, to paste elsewhere. |
| `ViewCaptureToFile` <br><small>also `ScreenCaptureToFile`</small> | Saves a picture of the viewport worked in, at a size you give. |
| `ViewportProperties` | Tells of the active view, or sets it exactly: where its eye is, what it looks at, the length of its lens, whether it is drawn with perspective, its title, and what of its grid, axes and title shows. |
| `ViewportTabs` | Shows, hides or toggles a row of tabs, one for each viewport: a tab brings its viewport forward alone, and clicking it again brings them all back. |
| `WalkAbout` | Walks the camera through the model. On lets the arrow keys walk in the viewport worked in (up and down go forward and back, left and right turn; Page Up and Page Down rise and sink) until Off. Or take one step here: Forward, Back, Left, Right, Up or Down by a distance, TurnLeft or TurnRight by an angle in degrees. |
| `Wallpaper` \* | A picture behind everything in the viewport worked in, as large as fits, which stays where it is when the view moves: Place takes one of the model’s pictures or a file, Greyscale and Colour say how it is shown, Hide and Show do as they say, Remove takes it away. |
| `Wireframe` \* | Shows edges and isocurves only. |
| `XRay` \* | Shades surfaces and shows every edge through them. |
| `Zoom` | Zooms the view: to everything (Extents; All does every viewport), to the selection, to a window, in and out, or to true size on the screen (1To1; Zoom1To1Calibrate measures the screen for it). |
| `Zoom1To1Calibrate` | Makes Zoom 1To1 show things at their true size on this screen. A bar is drawn across the view; measure it on the glass with a ruler and type its length in millimetres. Enter alone keeps the size screens are assumed to have. |
| `ZoomEnds` | Zooms the views to the ends of the curves picked, so that both ends of each can be seen. |
| `ZoomExtents` \* <br><small>also `ZE`</small> | Fits everything in the viewport worked in. |
| `ZoomExtentsAll` \* <br><small>also `ZEA`</small> | Fits everything in every viewport. |
| `ZoomLens` | Zooms a perspective view by its lens, leaving the camera where it stands: a longer lens (in millimetres, as on a 35 mm camera) shows less and flattens the picture, a shorter one shows more. |
| `ZoomNaked` | Zooms to the polysurfaces and meshes that have open (naked) edges, and selects them. |
| `ZoomNonManifold` | Zooms to the polysurfaces that have an edge shared by more than two faces, and selects them. |
| `ZoomSelected` \* <br><small>also `ZS`</small> | Fits the selection in the viewport worked in. |
| `ZoomSelectedAll` \* <br><small>also `ZSA`</small> | Fits the selection in every viewport. |
| `ZoomWindow` \* <br><small>also `ZW`</small> | Fits a window given by two corners in the viewport. |

## Analyse (51)

| Command | What it does |
|---|---|
| `Angle` | The angle between two lines, each given by two points, or between two straight curves or flat surfaces (TwoObjects). |
| `Area` | The area of surfaces, polysurfaces, meshes and closed flat curves. |
| `AreaCentroid` | Marks the middle of the area of surfaces, polysurfaces, meshes and closed flat curves with a point. |
| `AreaMoments` | The area of a surface or polysurface, its centre, and its moments of inertia about the world axes through that centre. |
| `Audit` | Checks the model itself and mends what it can: objects on layers that are gone, instances of blocks that are gone, and History that points nowhere. |
| `Audit3dmFile` | Reads a Rhino .3dm file without opening it and says what it holds and what of it this app can read. |
| `BoundingBox` | The box that objects fit in, square to the world or to the construction plane: made as curves or as a solid, or just measured. |
| `Check` | Tells whether objects are sound: polysurfaces are tested by OpenCascade, meshes for open edges, curves and surfaces for broken data. |
| `CheckNewObjects` | Turns on or off the checking of every solid and polysurface as it is made: one that is not sound is said so at once. |
| `Clash` | Finds pairs of objects that come nearer each other than a clearance (0 finds those that touch or overlap), and selects them. |
| `ClosestPt` | Marks the point on an object nearest a point, or the two nearest points of two objects. |
| `CrvDeviation` | How far apart two curves run: the greatest and least distance between them. |
| `Curvature` | The radius of curvature of a curve where you click, drawn as its osculating circle. |
| `CurvatureAnalysis` | Colours surfaces by how they bend: Gaussian or mean curvature, or the smallest or largest radius. |
| `CurvatureAnalysisOff` | Goes back to the ordinary display. |
| `CurvatureGraph` | Shows how curves bend, as hairs along them; CurvatureGraphOff takes them away. |
| `CurvatureGraphOff` | Takes the curvature graph away. |
| `CutVolume` | Says how much of a solid lies inside a box: the volume of what the two have in common. Nothing is changed. |
| `Diameter` | The diameter of a curve where you click. |
| `Distance` | The distance between two points. |
| `Domain` | The parameter range of curves and surfaces. |
| `DraftAngleAnalysis` | Colours surfaces by their draft angle to the construction plane’s z: how well a part would leave a mould pulled that way. |
| `DraftAngleAnalysisOff` | Goes back to the ordinary display. |
| `DraftAnglePoint` | Marks the place on an untrimmed surface, nearest the point clicked, where its draft is a given angle: where it leans that many degrees from the pull direction (the construction plane’s z). At 0 the surface stands straight up there. |
| `EdgeContinuity` | Measures how two untrimmed surfaces meet along an edge of each: how far apart the edges are, the largest angle between the surfaces there, and how much their curvatures differ; and says what continuity that makes. |
| `EMap` | Shades surfaces as if they mirrored a room, which shows bumps and dents. |
| `EMapOff` | Goes back to the ordinary display. |
| `EvaluatePt` | The coordinates of points you click, in the world and on the construction plane. |
| `EvaluateUVPt` <br><small>also `PointsFromUV`</small> | The point of a surface at parameters u and v (each from 0 to 1 across the surface), made as a point object. |
| `ExtractCurvatureGraph` | Keeps a curve’s curvature graph as curves in the model. |
| `GCon` | How smoothly two curves meet at the ends clicked: in position (G0), direction (G1) and curvature (G2). |
| `Hydrostatics` | How a hull floats at a waterline: the volume of water it pushes aside and where the middle of that volume is, the area and size of the waterplane, and the wetted surface. The hull must close a space off below the water; z is up. |
| `Length` | The length of curves. |
| `List` | Lists the data inside curves and surfaces: degrees, knots, control points and weights. |
| `PointDeviation` | How far points and point clouds lie from a surface, polysurface or mesh: the greatest, the average, and how many are further than a limit. |
| `PolygonCount` | Counts the triangles that objects are drawn with (for meshes, the triangles they are). |
| `Radius` | The radius of a curve where you click. |
| `ShowDir` | Shows which way curves run, with arrows; ShowDirOff takes them away. |
| `ShowDirOff` | Takes the direction arrows away. |
| `ShowEdges` | Shows the open (naked) edges of polysurfaces and meshes in magenta, and edges shared by more than two faces in red; ShowEdgesOff takes them away. |
| `ShowEdgesOff` | Takes the edge colouring away. |
| `ShowEnds` | Marks the ends of curves; ShowEndsOff takes the marks away. |
| `ShowEndsOff` | Takes the end marks away. |
| `ThicknessAnalysis` | Measures how thick the walls of a closed solid or mesh are, tells the thinnest, and marks in red where they are thinner than a limit: useful before printing. |
| `ThicknessAnalysisOff` | Takes the thickness marks away. |
| `Volume` | The volume of closed solids and closed meshes. |
| `VolumeCentroid` | Marks the centre of volume of closed solids and closed meshes with a point: their centre of gravity, if they are of one material. |
| `VolumeMoments` | The volume of a solid, its centre, and its moments of inertia about the world axes through that centre. |
| `What` | Describes objects: what they are, their layer, size and the data they carry. |
| `Zebra` | Shades surfaces in stripes that show how smoothly they join: breaks and kinks in the stripes are breaks and kinks in the surface. |
| `ZebraOff` | Goes back to the ordinary display. |

## Dimension and drafting (75)

| Command | What it does |
|---|---|
| `AnnotationStyles` \* | The annotation styles of the model: lists them, makes a new one, changes one (the height of its text, its arrowheads and how long they are, the decimals dimensions are written to, its font, words before and after measures), renames or deletes one. Everything drawn by a style follows when it changes. |
| `Arrowhead` | Draws arrowheads at the start, the end or both ends of curves, of a length in model units; None takes them off. They are shown in the views and on drawings, and the curves stay curves. |
| `Centermark` | A cross at the centre of an arc or circle, reaching a little beyond it. |
| `ChangeSpace` | Moves objects between the model and a sheet, through a detail, so that they stay where they are seen on the drawing. ToLayout takes objects out of the model and draws them on the sheet itself, at the size the detail showed them; ToModel takes the things drawn on a sheet into the model, on the plane the detail looks at, at true size. |
| `ClearClippingSections` | Makes plain clipping planes of sections again: their letters and their drawings are taken away. |
| `ClippingDrawings` | Draws sections flat on the world’s XY plane: the outlines of what is cut, hatched; what is seen beyond the cut; and a title. A drawing belongs to its section: UpdateClippingDrawings draws it again when the model has changed, EditClippingDrawings changes what it shows. |
| `ClippingPlane` | A plane that hides everything on one side of it in the viewports: drawn as a rectangle on the construction plane, hiding what lies above it. |
| `ClippingPlaneProperties` | Changes a clipping plane: Flip turns it round, so that it hides the other side; Size sets how large its rectangle is drawn; Letter makes a section of it, or gives a section another letter; List tells of every clipping plane. |
| `ClippingSections` | Makes sections: upright clipping planes, each drawn as a line on the construction plane and named with a letter (A, B, C…). What lies to the left of the line, going from its start to its end, is hidden, so that the cut is seen from there. |
| `Contour` | Section curves at even steps through objects, square to a direction: like the height lines of a map. |
| `ConvertDots` | Turns dots into text or into point objects. |
| `CopyDetailToViewport` | Makes the viewport worked in look as a detail of a layout does: from the same side, at the same part of the model, showing as much of it. |
| `CopyLayout` | Makes a copy of a layout under a new name. |
| `CopyViewportToDetail` | Makes a detail of a layout look as the viewport worked in does: from the same side, at the same part of the model. A parallel view also gives the detail its scale, so that it shows as much. |
| `DeleteLayout` \* | Takes a layout away. The model is not touched. |
| `Detail` | Adds a view of the model to a layout: which way it looks, its scale (or Fit), and where on the sheet it sits, in millimetres from the top left corner. |
| `DetailScale` \* | Changes the scale of every detail on a layout, or fits them again to the model. |
| `Dim` | A dimension across or up and down the construction plane between two points: pull its line up or down to measure across, sideways to measure up and down. |
| `DimAligned` | A dimension straight from one point to another, whichever way they lie. |
| `DimAngle` | The angle between two directions from a corner point. |
| `DimArea` | Writes the area of a closed flat curve, a surface or a polysurface. |
| `DimCreaseAngle` | The angle between two flat faces that meet (or would meet) in a crease: click each face, then where the arc goes. It reads the angle inside the material when the faces belong to one solid. |
| `DimCurveLength` | Writes the length of a curve beside it. |
| `DimDiameter` | The diameter of an arc or circle. |
| `DimOrdinate` | The x or y of a point on the construction plane, written at the end of a leader. |
| `DimRadius` | The radius of an arc or circle. |
| `DimRecenterText` | Puts the text of dimensions back at the middle of their dimension line, after it was moved by its point. |
| `DimRotated` | A dimension measured along a direction at an angle to the construction plane’s x. |
| `DimVolume` | Writes the volume of a solid. |
| `DisableClippingPlane` | Stops clipping planes from hiding anything, without removing them. |
| `Dot` | A dot with a short label that stays the same size on screen however far you zoom. |
| `DupAnnotationStyle` | Makes a copy of an annotation style under a new name, to change without touching the first. |
| `EditClippingDrawings` | Changes what the drawings of sections show: what is seen beyond the cut, the hatch of the cut faces, and the title. |
| `EnableClippingPlane` | Lets every clipping plane that was disabled hide things again. |
| `ExportClippingDrawings` | Saves the drawings of sections as files, one to the drawing, in a zip: DXF for drawing programs, or SVG. |
| `ExportClippingSectionInfo` | Saves a table of the sections as a CSV file: each one’s letter, where it stands and faces, how many closed outlines it cuts, their area and the length of all its cut curves. |
| `ExtractClippingSections` | Adds the curves where sections cut the model, in place in space, as curves of their own. |
| `ExtractClippingSlices` | Cuts a slice out of every solid, between a section and a plane a thickness behind it (on the side the section leaves showing): the slices are added as solids of their own. |
| `FindText` | Selects the text, dots and leaders that contain some words. |
| `Hatch` | Fills closed flat curves with a pattern: all over, or with lines, crossed lines, dots, bricks and more (HatchPatterns lists them and reads others from files). Curves inside others are holes. |
| `HatchBase` | Moves the pattern of hatches so that one of its lines passes through a point: for lining a pattern up with an edge or with another hatch. |
| `HatchPatterns` \* | The hatch patterns there are. List names them; Current chooses the one Hatch offers first; Import reads others from a pattern file (.pat, as AutoCAD and Rhino use); Export writes them to one; Delete takes one of the model’s own away. |
| `HatchScale` | Makes the pattern of hatches coarser or finer, and can turn it. |
| `HideInDetail` | Leaves objects out of one detail of a layout. They stay in the model and in every other detail. |
| `HideLayersInDetail` | Leaves whole layers out of one detail of a layout: type their names with commas between them. The layers stay on in the model and in every other detail. |
| `ImportAnnotationStyles` | Brings the annotation styles of another model file into this one. Styles whose names are here already are left as they are. |
| `ImportLayout` | Reads the layouts of another NURBS Studio model into this one: their paper, title blocks and details. |
| `Layout` <br><small>also `NewLayout`</small> | Makes a sheet of paper for drawings of the model: its name, its paper, which way it is turned, and the views on it (four views, one view, or none yet), at a scale that fits. |
| `LayoutProperties` | Changes a layout: its name, paper, which way it is turned, its margin, and what the title block says. |
| `Layouts` | Opens the layouts window: every sheet with a picture of it, to change, print and save. |
| `LayoutText` \* | Writes a line of text on a layout: the words, where they start in millimetres from the top left corner, and their height. |
| `Leader` | An arrow from a point, through as many corners as you like, to a piece of text. |
| `LockDetail` \* | Keeps a detail of a layout looking as it does (its side, its scale and its part of the model), or lets it be changed again. |
| `Make2D` | Draws objects flat as the viewport sees them (in perspective when the viewport is), with hidden lines found: the lines you see go on the layer "Make2D visible", the hidden ones, dashed, on "Make2D hidden". Objects hide what lies behind them. The drawing is laid on the world’s XY plane. |
| `MatchAnnotation` | Gives text, leaders and dimensions the height of another’s text. |
| `NestedClippingDrawing` | Makes a block of a section’s drawing and puts one instance of it where the drawing lies: the drawing can then be placed many times (Insert), and is no longer drawn again with the section. |
| `Print` <br><small>also `PrintPdf`</small> | Saves layouts as a PDF to print, in true vector lines at true size (or one layout as SVG). Without a layout, the active view is drawn on a sheet that suits it. |
| `PrintPen` \* | Says what objects, or everything on a layer, are printed with: a colour of ink and how thick the lines are in millimetres (0 for the usual, −1 for not at all), whatever they are drawn with on the screen. |
| `RLeaderEdit` | Edits the text of a leader: its words, its font, whether it is bold, italic or underlined, and its height. |
| `RTextEdit` | Edits a text: its words, its font (Sans, Serif or Mono), whether it is bold, italic or underlined, and its height. The views, drawings and PDFs all show it so. |
| `SaveClippingSectionCPlanes` | Keeps a construction plane for every section, under the section’s name (NamedCPlane sets one): to draw on the cut. |
| `SaveClippingSectionViews` | Keeps a view for every section, under the section’s name (NamedView shows one): looking squarely at the cut, with no perspective. |
| `ScaleTextHeight` | Makes the text of annotations bigger or smaller. |
| `Section` | The curves where an upright plane, drawn as a line on the construction plane, cuts through objects. |
| `SetCurrentAnnotationStyle` | Chooses the annotation style that new text, leaders and dimensions take. |
| `SetCustomLinetype` | Gives objects a dash pattern of their own: lengths of dash and gap in turn, with commas between them (“6,1.5,1,1.5” is long, gap, short, gap). None gives them back the linetype of their layer or their own. |
| `SetDimensionLayer` | Chooses a layer that new dimensions and centre marks are put on, whatever layer is current. Current puts them on the current layer again. |
| `ShowInDetail` | Shows again every object that was left out of one detail by HideInDetail. |
| `ShowLayersInDetail` | Shows again, in one detail, layers that HideLayersInDetail left out of it: all of them, or those you name. |
| `ShowSelectedInDetail` | Shows again, in one detail, the objects you choose among those HideInDetail left out of it. |
| `Silhouette` | The outline of objects as the viewport sees them, as curves in space: where their surface turns away from you, and their open edges. |
| `Text` | Text at a point, of a height, lying on the construction plane. TextObject makes text as real curves and solids. |
| `TextObject` | Text as real geometry on the construction plane: outline curves, flat surfaces, or solids of a thickness, for engraving and embossing. FontFile takes a .ttf, .otf or .woff font of yours instead of JetBrains Mono. |
| `UpdateClippingDrawings` | Draws every section’s drawing again as the model is now, in the same place. |
| `ViewClippingSections` | Turns the active view to look squarely at a section, with no perspective. |

## Render, materials and animation (84)

| Command | What it does |
|---|---|
| `ApplyBoxMapping` | Lays textures on objects from the six sides of a box, each face taking the side it faces most squarely: tiles of a size you give, or one tile to the object’s largest extent (0). |
| `ApplyCurvePiping` \* | Gives curves a round pipe that is drawn in the shaded and rendered views and in renders. The curves stay curves: the pipe follows them when they are edited. ExtractPipedCurve makes a mesh of it. |
| `ApplyCustomMapping` | Lays textures on objects from another shape: every point takes the place on the picture of the nearest point of that shape, as it is mapped. The shape is remembered as it is now, and goes with the object. |
| `ApplyCylindricalMapping` | Wraps textures round objects as a label goes round a tin: about the construction plane’s z through the middle of each object. |
| `ApplyOcsMapping` | Lays textures on objects at their true size, from a box in the object’s own frame: one tile is as many units as you say, whatever the object’s size, and the mapping goes with the object when it is moved or turned. |
| `ApplyPlanarMapping` | Lays textures on objects as if thrown flat onto them, along the construction plane’s z: one tile fills the rectangle you give by two corners, or the object’s own extent (BoundingBox). |
| `ApplySphericalMapping` | Wraps textures round objects as a map goes round a globe: about the construction plane’s z through the middle of each object. |
| `ApplySurfaceMapping` | Lays textures on objects by their own lay-out: a surface’s own u and v, a mesh’s own places on the texture (from Unwrap or the UV editor). |
| `AssignBlankTexture` | Gives objects a texture made here, to see a mapping by: a chequer of dark and light squares, or plain white to paint on elsewhere. None takes the texture off them again. |
| `Bake` | Makes one new picture of a mesh’s texture as its mapping lays it on (tiles, turn and all), drawn in the mesh’s own lay-out, and gives the mesh that picture as its texture. The mesh then looks the same without its mapping, in any program. The mesh needs a lay-out of its own first (Unwrap makes one). |
| `BakeMapping` | Makes the way a texture is laid on a mesh the mesh’s own lay-out: the places are kept on its vertices, to edit in the UV editor or to go with the mesh into other programs. A mapping from a box or the like gives every triangle corners of its own. |
| `BatchRenderNamedViews` | Makes a picture of every named view and saves them together as a zip, each under its view’s name. RayTraced uses the desktop app’s engine with the size and samples set for renders; Quick takes the views as the Rendered display mode shows them. |
| `ClearAnimation` \* | Takes the animation away from the model; the view and the sun stay as the frame shown left them. |
| `CloseRenderWindow` | Closes the render window. The picture in it is kept: RenderOpenLastRendering shows it again. |
| `ContentFilter` | Shows only some of the materials where materials are listed: those whose names hold a word, or those in use. All shows every one again. |
| `CopyRenderWindowToClipboard` | Copies the picture in the render window, to paste into another program. |
| `DirectionalLight` | Light that falls everywhere the same way, as from a sun of its own: a point it comes from and a point it goes to give the way; its strength is as the Sun command’s. |
| `EarthAnchorPoint` | Tells where on Earth the model stands, for the sun by date and time: latitude and longitude in degrees (north and east count as positive), how many hours the place’s clocks are ahead of Greenwich, and which way north lies in the model. |
| `EditLightByHighlight` | Moves a lamp so that its shine falls on the spot you click on a surface, as seen in the active view: the lamp keeps its distance from the spot. |
| `EditLightByLooking` | Aims a spotlight, a directional light or a panel by looking from it: the active view looks from the lamp; turn, pan and zoom the view until it shows what the lamp should light, then press Enter. The view goes back to where it was. |
| `ExportBitmaps` <br><small>also `UnpackTextures`</small> | Saves every picture kept in the model as a zip of files, each under its own name. |
| `ExtractCustomMappingObject` | Makes a mesh of the shape an object’s custom mapping is thrown from, with its lay-out, as the mapping remembers it. |
| `ExtractUVMesh` | Makes a flat mesh of an object’s texture lay-out on the construction plane: every face where it falls on the picture, the picture’s width a size you give. |
| `GroundPlane` | Puts a floor under the model in renders, to catch its shadow, or takes it away. |
| `Lights` | The lamps of the model: List tells of each; On and Off switch lamps; Strength, Reach (how far away a lamp lights with its strength), Colour, Angle (of a spotlight’s cone) and Size (of a panel, or the radius of a bulb or tube) change them. |
| `LinearLight` | A glowing tube, like a strip light: its two ends, and how strongly it lights the middle of the model. |
| `MappingTile` \* | Sets how a texture repeats on objects: tiles across and up, a shift in tiles, and a turn in degrees. |
| `MappingWidget` | Shows how textures are laid on objects: the rectangle, box, cylinder or ball each mapping is set in. Move, turn or scale it and the texture goes with it. |
| `MappingWidgetOff` | Hides what MappingWidget shows. The mapping stays as it is. |
| `MatchMapping` | Lays textures on objects the way they are laid on another: the same mapping, in the same place. |
| `Material` \* | Colour, metal and roughness for rendering. |
| `MaterialPictures` \* | Lays a picture of the model on the material of objects: over its colour, as bumps (white stands high), as clearness (black is clear), or as what it mirrors in place of the room. None takes one off. The Properties panel does the same. |
| `Materials` | Materials kept by name: New makes one, Edit changes one (and every object that wears it), Assign gives one to objects, Remove and List do as they say. |
| `PackTextures` | Packs the pieces of a mesh’s texture lay-out into the picture again, all to one scale and none over another. |
| `Picture` | Stands a picture from a file in the model, on the construction plane: its lower left corner and its width are given, its height follows from the picture. |
| `PlayAnimation` | Plays the animation in the active view from its first frame to its last, at so many frames to the second. Esc stops it. |
| `PointLight` | A lamp that shines all round from one point, like a bare bulb: where it stands, and how strongly it lights the middle of the model. |
| `RecordAnimation` | Records the animation. Frames: a zip of pictures of the view, one to the frame. MovingPicture: one file that plays round and round in a browser (a moving PNG). Kit: a zip for Blender, which ray-traces every frame and joins them into a film (MP4). Film: the same done here, by the render engine built into the desktop app. |
| `RectangularLight` | A glowing panel, like a window or a soft box: two corners along one edge, a point for its width, and how strongly it lights the middle of the model. It shines to the side the corners run anticlockwise seen from. |
| `RefreshAllTextures` | Hands the model’s pictures to the graphics card afresh: for when a texture shows wrong or not at all after the display was disturbed. |
| `RemoveCurvePiping` \* | Takes the pipes off curves that have them. |
| `RemoveMappingChannel` | Takes the mapping off objects: their textures go back to a box fitted to each (or a surface’s own u and v). |
| `RemovePerFaceColors` | Takes away the colours single faces of polysurfaces and SubDs were given: every face is drawn in the object’s colour again. |
| `Render` <br><small>also `RenderWindow`</small> | Opens the render window: a ray-traced picture of the active view, made by Blender (in the desktop app), or a render kit to run with Blender by hand. |
| `RenderAssignMaterialToLayer` | Gives a named material to a layer: objects on it with no material of their own wear it. |
| `RenderAssignMaterialToLayersOfObjects` | Gives a named material to the layers the objects you pick are on. |
| `RenderAssignMaterialToObjects` | Gives a named material to objects. |
| `RenderBackground` <br><small>also `Environments`</small> | Sets the colour all round the model in renders (light comes from it too), or leaves the background out of the picture. |
| `RenderBlowup` | Ray-traces an area of the view worked in, picked by two corners, at the full size and samples set for renders, and shows it in the render window: a close look at one part without rendering the whole picture larger. The desktop app’s engine makes it. |
| `Rendering` | Opens the render window with its settings: the size of the picture, the samples, the sun, the floor and the background. |
| `RenderKit` \* | Saves the scene and a Blender script as a zip: unpack it and run Blender on it for a ray-traced picture of the active view. |
| `RenderMergeIdenticalMaterials` | Makes one of named materials that are alike in everything but their names; whatever wore the others wears the one kept. |
| `RenderOpenLastRendering` | Opens the render window with the picture that was rendered last in this window. |
| `RenderOpenRenderImage` | Opens a picture file (PNG, JPEG or WebP) in the render window: a rendering saved earlier, to look at, copy or save under another name. |
| `RenderPreview` <br><small>also `RenderInWindow`</small> | Saves a quick picture of the Perspective view as the Rendered display mode shows it, without Blender. |
| `RenderPreviewInWindow` | Puts a quick picture of an area of the view worked in, picked by two corners, into the render window, as the Rendered display mode shows it. |
| `RenderPreviewWindow` | Saves a quick picture of an area of the view worked in, picked by two corners, as the Rendered display mode shows it: no ray tracing, so it is there at once. |
| `RenderReportImageFiles` | Tells of every picture the model keeps: its size in pixels and on disk, and what wears it. |
| `RenderReportMissingImageFiles` | Tells of every material, object and layer that names a picture the model does not keep (as can happen after parts of models are joined), and of pictures nothing wears. |
| `RenderSize` \* | Sets how large rendered pictures are, in pixels, and how many rays are traced for each pixel (more is cleaner and slower). |
| `RenderToFile` \* | Ray-traces the active view and saves the picture, without opening the render window: with the engine built into the desktop app, or a Blender on this computer. The size and the samples are those RenderSize sets. |
| `SaveRenderWindowAs` | Saves the picture in the render window as a file. |
| `SetCurrentRenderPlugIn` | Chooses what renders: Cycles, which comes with the desktop app; Blender, one installed on this computer; or Views, which saves the view as the Rendered display mode shows it, at once and without rays. |
| `SetFlythroughAnimation` | Sets up an animation in which the eye travels a curve at an even pace and looks ahead along it, as from a craft flying the curve. |
| `SetMeshSurfaceParameters` | Writes the places a mesh’s texture mapping gives its vertices into the mesh itself, as its own lay-out: the box, cylinder or other mapping is then no longer needed, and UVEditor, Unwrap’s tools and exports all see the lay-out. |
| `SetOneDaySunAnimation` | Sets up an animation of the sun crossing the sky on one date, from its rising to its setting or between two times, at the place EarthAnchorPoint gives. |
| `SetPathAnimation` | Sets up an animation in which the eye travels a curve at an even pace, looking at a point, at a second curve travelled in step, or at what the view looks at now. |
| `SetPerFaceColor` \* | Gives single faces of a polysurface, or of a SubD’s cage, a colour of their own: the object, the colour as #rrggbb, then the faces (click them; for a polysurface their numbers can be typed). The views show it, and so do the mesh files written from the model. |
| `SetSeasonalSunAnimation` | Sets up an animation of the sun at one time of day through the days of a year, at the place EarthAnchorPoint gives. |
| `SetSpotlightToView` | Stands a spotlight or a directional light where the eye of the active view is, shining the way the view looks. |
| `SetTurntableAnimation` | Sets up an animation in which the eye of the active view goes once round what it looks at, as if the model stood on a turntable. |
| `SetViewFocusDistance` | Sets how far from the camera of the viewport worked in a ray-traced render is sharp, with the aperture as an f-number (smaller blurs more before and behind): type the distance, or pick a point to be sharp. Off makes everything sharp again. The viewport itself always shows everything sharp. |
| `SetViewToSpotlight` | Looks from a spotlight, a directional light or a panel the way it shines, in the active view: what the view shows is what the lamp lights. |
| `Spotlight` <br><small>also `SpotLight`</small> | A lamp that shines in a cone: the middle of the patch it lights, how wide the patch is, where the lamp stands, and how strongly it lights the patch. |
| `Sun` | Sets where the sun stands for renders and the Rendered view: round from the x axis, and above the horizon, in degrees; and how strong it is. ByDate puts it where it stands on a date at a time, at the place EarthAnchorPoint gives. |
| `SynchronizeRenderColors` | Makes the colour objects are drawn in and the colour of their material the same: the drawn colour from the material, or the material’s from the drawn colour. |
| `Textures` | The pictures kept in the model for textures: Add brings one in from a file, List names them, Remove takes one out, Save writes one back to a file. |
| `Unwrap` | Lays a mesh out flat on its texture: it is opened along the edges you click (seams), each piece is flattened keeping its shape as well as can be, and the pieces are packed into the picture. With no seams a mesh that closes on itself is opened where its faces turn from one side of a box to the next. |
| `UVEditor` | Opens the texture lay-out of the selected object: where each of its faces falls on the picture, to shift, turn, tile, unwrap and pack. |
| `ViewFirstFrame` | Shows the first frame of the animation. |
| `ViewFrameNumber` | Shows a frame of the animation by its number, counting from 1. |
| `ViewLastFrame` | Shows the last frame of the animation. |
| `ViewNextFrame` | Shows the next frame of the animation; after the last comes the first. |
| `ViewPreviousFrame` | Shows the frame before; before the first comes the last. |

## Tools, files and scripts (113)

| Command | What it does |
|---|---|
| `About` | Tells which NURBS Studio this is and what it is built on. |
| `AcadSchemes` | Ways of writing DXF files, by name: for which AutoCAD release, curves as splines, polylines or arcs, surfaces as triangles or edges, with or without text. List tells of them, Use chooses the one Export offers first, New makes one from another, Edit changes one of yours, Delete takes one away. |
| `AddGuide` | Adds a guide: an endless line through two points, drawn right through the model, that the pointer snaps to. Where two guides cross, it snaps to the crossing. Guides are aids, not objects: they are not saved, printed or rendered. |
| `Alerter` | Tells you when long work has ended: a sound, a notice on the screen, or both, after any command that worked for longer than so many seconds without asking anything. |
| `ApiServer` \* | Lets other programs on this computer drive this window over HTTP: On (and a port) starts listening and says the address and the token to send; Off stops; Status says whether it listens. The desktop app only. |
| `AutomaticSubDFromMesh` | Chooses whether meshes that are nearly all four-sided faces come out of files as SubDs, which is what many of them were when they were saved. |
| `Autosave` | Keeps the model now in this computer’s own storage, as is also done by itself after every change. |
| `Calc` | Works out a sum: 2*(3+4), sqrt(2), sin(pi/6)… and says the answer. |
| `CalcRPN` | Works out a sum written with the numbers first, as on an RPN calculator: "3 4 + 2 *" is 14. Put it in quotation marks. |
| `Cancel` | Lets go of everything picked: objects, control points and parts of meshes. |
| `CommandHistory` | Opens the whole command history, to read, copy or save. |
| `CommandList` <br><small>also `Commands`</small> | Opens the list of every command, with what each does. |
| `CommandPrompt` | Shows or hides the command prompt, or sets how many of its last lines show above it. Hidden, it comes back while a command is typed. |
| `Containers` | Shows or hides the parts of the window: the panels at the right, the left sidebar, the rows of commands, the command prompt, the status bar, its snaps, and the tabs of the views. |
| `DecimalPoint` | Checks that numbers with decimals are written and read back alike here. NURBS Studio always writes a point, whatever the system’s language uses, because a comma parts the coordinates of a point. |
| `DisplayCommandPrompt` | Brings the command prompt back when it was hidden. |
| `DisplayProperties` | Opens the display panel: the display mode of the views and the analysis shown on surfaces. |
| `DocumentProperties` <br><small>also `Units`, `DocumentPropertiesPage`</small> | Sets the model’s title, its units (optionally scaling everything to keep its real size), its tolerance, the angle below which directions count as the same (Angle), with how many decimals lengths and coordinates are shown (Precision), and how its shapes are made into the triangles they are drawn, rendered and exported with (Mesh): quickly and roughly (Fast), slower and smoothly (Smooth), or by your own numbers (Custom). |
| `DocumentText` | Opens the notes panel, where the text kept with the model under keys of your own (SetDocumentUserText) is listed and can be changed. |
| `DragCopy` | Sets whether dragging objects by hand or by the gumball leaves the original where it was and moves a copy. Holding Alt while you let go does the same for one drag. |
| `DragMode` | Sets the plane that selected objects and picked control points stay in when they are dragged with the mouse: parallel to the construction plane (CPlane), to the world’s ground (World), or to the screen (View). UVN keeps the control points of a surface in the plane the surface lies in there; ControlPolygon slides a control point along its control polygon. |
| `DragStrength` | Sets how much of the pointer’s way things move when they are dragged by hand or by the gumball, as a percentage: 100 follows the pointer, 10 moves a tenth as far, for fine work. |
| `Echo` | Lets commands write to the command history again, after NoEcho. |
| `EditPythonScript` <br><small>also `ScriptEditor`</small> | Opens the script editor: a Python script to write, open, save and run. |
| `EditScript` | Opens the RhinoScript editor: a script in Rhino’s VBScript dialect to write, open, save and run. |
| `Enter` | Does what the Enter key does at an empty command line: runs again the command that ran last. In a macro, a line that says Enter repeats the line before it. |
| `EnterEnd` | A word for the end of a typed line or a line of a macro: it answers Enter to every question the command still asks, so the command ends with what it has. “Polyline 0,0,0 5,0,0 5,5,0 EnterEnd” draws the polyline and finishes. |
| `Examples` \* <br><small>also `Example`</small> | Builds an example model step by step in place of this one (Undo brings yours back): small exhibits to print and play with. |
| `Exit` <br><small>also `Quit`</small> | Closes NURBS Studio. |
| `Export` | Saves objects in another format: 3dm, step, igs, dwg, skp, stl, 3mf, obj, ply, glb, stl, fbx, dae, usdz, 3ds, amf, x3d, wrl, lwo, kmz, inc, rib, xaml, xgl, gts, off, raw, slc, xyz, csv, dxf, svg, eps. |
| `ExportLinkedBlocks` | Saves every linked block as a model file of its own, under the name of the file it came from: for sending a model on together with the files it leans on. |
| `ExportRuiFile` | Writes your toolbars and menus as one of Rhino’s toolbar files (.rui): all of them, or one. With a file picked first, the toolbars in it are put together with yours. |
| `ExportWithOrigin` | Saves objects in another format with a point you pick as the file’s 0,0,0. |
| `FileExplorer` | Opens the panel that looks into a folder of the computer: models, drawings, pictures, scripts and graphs in it, each opened, added to this model or run with a click. |
| `Grasshopper` <br><small>also `Graph`</small> | Opens the graph: components wired together, as in Grasshopper, worked out again as their inputs change. |
| `GrasshopperPlayer` | Plays a graph from a file into the model without opening it: a Grasshopper definition (.gh, .ghx), a NURBS Studio model, or a graph saved by itself. Its Get components ask for what they need. What is wired to a Context Bake is added to the model, or, when there is none, what its last components make. |
| `GrasshopperPluginList` | Lists the components the graph has: how many come with the app, by the tab they stand in, and those each plugin adds. |
| `Help` <br><small>also `CommandHelp`, `F1`</small> | Opens the manual. |
| `HighlightObjectLayers` | Opens the layers panel and marks in it the layers the chosen objects are on. |
| `IgesImportOptions` | Chooses how IGES files become a model: whether each level’s number stands before its name in the layer’s name. |
| `IGESStudy` | Tells what an IGES file holds: how many of each kind of thing, how many of them the sender had blanked, and on which levels they are. Then it reads everything, or only the kinds, the levels or the single entries you name. |
| `Import` | Adds the objects of another file to this model, with any layers it needs. It takes every kind of file that Open does. |
| `IncrementalSave` | Saves the model under its title with the next number after it: Model 001, Model 002… |
| `LayerBook` | Turns through the layers like the pages of a book: only one layer is shown at a time. Next and Previous turn the page, First and Last go to the ends, and Close shows the layers again as they were before the book was opened. |
| `Libraries` | Opens the files panel at a folder kept as a library, to take parts and pictures from. Add keeps the folder the panel is open at under a name; Remove lets one go; List names them. |
| `LimitReferenceModel` | Shows only what of the lent models touches a box, and keeps the rest aside: for lending a large site or building and working on one corner of it. Off brings everything back. |
| `LoadScript` | Runs a RhinoScript from a file (.rvb, .vbs): a script in Rhino’s VBScript dialect, such as Call Rhino.AddLine(arrStart, arrEnd). Its Subs and Functions are kept, so that RunScript can run any of them by name afterwards. Answers given after the command’s name are taken by what the script asks, in order. |
| `MacroEditor` <br><small>also `Macros`</small> | Opens the macro editor: several command lines to run one after another, and macros kept by name. |
| `Maximize` | Makes the window fill the screen. In a browser tab the page goes full screen instead. |
| `Menus` | Opens the editor of toolbars at the menus of your own: a toolbar whose place is Menu stands in the menu bar, before Help. |
| `Minimize` | Puts the window away on the task bar. A browser tab cannot put itself away, and says so. |
| `ModelBasepoint` | Sets the point of this model that is put at the insertion point when the model is placed in another one as a block (Insert with File). Enter alone shows the point as it is. |
| `MultiPause` | A word for a typed line or a line of a macro: it leaves a question to you for as often as the command asks it (the points of a polyline, say), and the words after it go on once you end with Enter. Pause leaves one question only. “Polyline MultiPause” then “Close” picks points by hand. |
| `New` | Starts an empty model, or one from a template kept with Templates, after asking whether to save the one there. Undo brings the old one back. |
| `NoEcho` | Keeps what commands say out of the command history from here on (in a long command file, say). Echo turns it back on. |
| `Notes` | Opens the notes kept with the model. |
| `Notifications` | Opens the panel of notices: long work that has ended, files saved, and what went wrong, with the time of each. Clear empties it. |
| `Open` | Opens a model, after asking whether to save the one there: NURBS Studio’s own .nurbs.json, Rhino .3dm, STEP or IGES; a drawing (DXF, SVG, PDF, Illustrator); a mesh (STL, 3MF, OBJ, PLY, glTF, FBX, Collada, 3DS, X3D, VRML, USDZ, AMF, OFF and others) or a scan (E57, XYZ). |
| `OpenURL` <br><small>also `WebBrowser`</small> | Opens a web address in the browser. |
| `Options` <br><small>also `OptionsPage`</small> | Opens the options: theme, aliases, keyboard shortcuts, snaps and Blender. |
| `OptionsExport` | Saves what you have set up to your liking (theme, aliases, keys, snaps, macros) as a file, to carry to another computer or keep safe. |
| `OptionsImport` | Reads options saved by OptionsExport and takes them on. Only what the file holds is changed. |
| `OrthoAngle` | Sets the angle between the directions Ortho holds the pointer to, counted from the construction plane’s x: 90 gives the plane’s axes, 45 the diagonals too, 30 a direction every thirty degrees. |
| `OrthoSnapToCPlaneZ` | Sets whether Ortho also lets the pointer run straight up and down from the point before, along the construction plane’s z, when it keeps to that line in the view. |
| `Pause` | Waits until Enter is pressed: in a command file, a place to stop and look before going on. |
| `PlugInManager` <br><small>also `Plugins`</small> | Opens the list of plugins: JavaScript files that add commands and graph components. Add, switch off or remove them there. |
| `PopupMenu` | Shows a menu at the pointer: the favourites you keep in it, then the commands used last. Add and Remove change the favourites. The middle mouse button shows it too. |
| `PopupPopular` | Shows a menu at the pointer of the commands you use most. |
| `PopupToolbar` | Shows one of your toolbars at the pointer; it goes away once a button is pressed. |
| `PropertiesPage` | Opens the properties panel at one of its pages: the object, its material, its texture mapping, its text, the text kept with it, or its history. |
| `PurgeRefObjects` | Takes every lent model away from this one (as Worksession Detach does for each). |
| `PythonPackages` \* | Packages that Python scripts can import, as pip would add them. numpy comes with the app. List says what is here; Install fetches others by name with all they need (scipy, shapely, networkx, pandas …; several with spaces between them, a version as scipy>=1.10), once, after which they work without the internet; File adds one from a .whl file; Remove takes one away. Packages with parts written for one kind of computer work only where they have been built for this Python, as some 300 are. |
| `ReadCommandFile` | Runs the command lines of a text file one after another, as a macro. |
| `ReadEveryIGESEntity` | Chooses whether IGES files are read whole: with what the sender had blanked, and with curves and points that are only parts of something else. |
| `RemoveGuide` | Takes guides away: All of them, or the one nearest a point you pick. |
| `Repeat` | Runs again the command that ran last. |
| `Rescue3dmFile` | Takes what can still be read out of a damaged Rhino file (.3dm): the file is searched for whole objects one by one, whatever has become of the rest. They are put on a layer named Rescued; names, colours and layers are lost with the tables that held them. |
| `Reset` | Puts things back as a new window has them. Layout: four views, the panels at the right, the snaps bar. Settings: the modes in the status bar, and the options (theme, aliases, keys, snaps). All: both. The model is not touched. |
| `ResetMessageBoxes` | Lets every question that was told not to be asked again be asked again, such as whether to leave a model with changes that were not saved. |
| `Restore` | Brings the window back to the size it had before it was maximized or put away. |
| `Revert` | Goes back to the model as it was last opened or saved. Undo brings the changes back. |
| `RunPythonScript` | Runs a Python script from a file, written as Rhino’s are: with rhinoscriptsyntax (import rhinoscriptsyntax as rs), with Rhino.Geometry and scriptcontext.doc, or with both. It works on the model as it goes: what it makes is there at once, and what it asks for is asked there and then. Answers given after the command’s name are taken by what the script asks, in order. All it changes is one step to undo; Esc stops it. |
| `RunScript` | Runs a RhinoScript: the one handed over by the script editor; or, by its name, a Sub or Function of the scripts that LoadScript has loaded; or, when none is loaded, a script from a file. |
| `Save` | Saves the model as a .nurbs.json file. |
| `SaveAs` <br><small>also `SaveACopy`</small> | Saves the model under a new title. |
| `SaveAsTemplate` | Saves the model’s set-up without its objects (units, tolerance, layers, named views and planes, layouts, render settings) as a file to start new models from: Open it and save under a new name, or put it in the folder Templates names. Templates Keep stores the same on this computer, for New to offer. |
| `SaveSmall` | Saves the model without the triangles its surfaces and solids are shaded with. The file is much smaller; opening it takes longer, because the triangles are made again then. |
| `SaveWindowLayout` | Keeps the window as it is now, with its panels and toolbars, under a name for WindowLayout to bring back. |
| `SetIgesLayerLevelMap` | Gives layers the level number they are written on in IGES files. Set gives one layer a number; Number counts all layers up from 1; List tells of them; Clear lets the app number them. |
| `SetRedrawOff` | Leaves the views as they are while commands run, so that a long command file runs faster. SetRedrawOn draws them again. |
| `SetRedrawOn` | Draws the views again as the model changes, after SetRedrawOff. |
| `SetWorkingFolder` | Chooses the folder that Save and the other saving windows open in (the desktop app). In a browser the browser decides where downloads go. |
| `ShowOsnap` | Shows, hides or toggles the row of object snaps in the status bar. Hidden, the snaps go on working as they were set. |
| `ShowToolbar` | Shows one of your toolbars at the top, at the left or floating, or hides it. ToolbarLock keeps floating ones from being moved by mistake. |
| `SmartTrack` | Lines the pointer up with the points picked so far in a command: level with one, upright over another (along the construction plane’s x and y), or where two such lines cross. The lines show while the pointer keeps to them. |
| `SnapToLocked` | Sets whether object snaps reach locked objects and objects on locked layers. |
| `SnapToMeshes` | Sets whether the Near snap takes hold of the wires of meshes and SubDs (the edges between their faces), not only of curves and the edges of surfaces. |
| `SnapToMeshObject` | Holds the points you pick in the views to one mesh: each falls where the pointer falls on it, or lifted so far off its face towards you. Drawing a curve so lays every control point on the mesh. Run it again and press Enter alone to let points fall freely. |
| `SnapToOccluded` | Sets whether object snaps reach points that shaded faces hide from view. Off, only what can be seen is snapped to; in wireframe views everything can be seen. |
| `SnapToSubDObject` | Holds the points you pick in the views to one SubD: each falls where the pointer falls on its smooth skin, or lifted so far off it towards you. Run it again and press Enter alone to let points fall freely. |
| `STEPTree` | Shows how the parts of a STEP file are put together: assemblies, what stands in them and how often, and the bodies of each part, without opening the file. |
| `StepUnitsAndTolerance` | Tells the units and the tolerance a STEP file was made with, without opening it. |
| `SystemInfo` | Tells the version of NURBS Studio and what it runs on. |
| `Templates` \* | What New can start from. Keep stores the set-up of this model (units, tolerance, layers, styles, named views and planes, layouts, render settings, without its objects) under a name on this computer; Use says which one New offers first; Folder adds the models of a folder; Forget takes one away. |
| `TextProperties` | Opens the properties panel at the page for text: the words and height of the text, dot or leader that is selected. |
| `ToggleLeftSidebar` | Shows or hides the sidebar at the left, where toolbars stand whose place is Left. |
| `ToggleRightSidebar` | Hides the panels at the right of the views, or shows them again: more room for the model. |
| `Toolbar` | Toolbars of your own: buttons that each run a command line, or several. Edit opens the editor; New, Copy, Rename and Delete act on whole toolbars; AddButton puts a command on one; Open reads the toolbars of one of Rhino’s toolbar files (.rui), and SaveAs writes yours; Reset puts back the one that comes with the app. |
| `ToolbarLock` | Keeps floating toolbars where they are, or lets them be dragged again. |
| `Tutorials` | Opens the manual at its tutorials. |
| `UseExtrusions` | Chooses whether solids that are a flat outline pushed straight go to Rhino files as Rhino’s extrusions, which it keeps small and lets one stretch, or as polysurfaces like the rest. |
| `WindowLayout` | Arrangements of the window kept by name: which parts show, which panel is open, and where the toolbars stand. Save, Restore, Rename, Delete and List them; Export and Import carry them in a file. |
| `Worksession` | Other models lent to this one, to work beside without changing them. Attach lends a model from a file: its objects show, on layers under the file’s name, and can be snapped to but not changed. Refresh reads a lent model’s file again; Detach takes it away; Bind makes its objects this model’s own; Hide and Show do as they say; List tells of each. |


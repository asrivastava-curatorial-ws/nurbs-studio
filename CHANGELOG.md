# Changelog

## 1.0.0

The first release. NURBS Studio began as a tool of [Benchtop](https://github.com/asrivastava-curatorial-ws/benchtop) and is now a program of its own.

- **Commands:** 1,059, among them 1,046 of the 1,075 names in the help of Rhino 8. The 29 left out belong to Rhino’s licences, accounts, plugins and measuring arms (docs/rhino-own.txt).
- **Modelling:** curves, surfaces, solids, SubD and meshes; fillets of changing radius, fillets between surfaces, SubD to NURBS, QuadRemesh, Squish, cage editing, texture mapping with a UV editor, clipping planes and their drawings, worksessions, blocks, history, named views, planes, positions and snapshots.
- **By hand:** a gumball for objects and for picked faces, edges and corners; snaps for one point; points found by others; sums and units typed as numbers.
- **The graph:** 923 components, among them all 810 names of Grasshopper’s own tabs; `.gh` and `.ghx` files; clusters; an evolutionary solver and a physics solver; C#, VB, Python and JavaScript components.
- **Scripts:** Python with 896 of the 899 functions of rhinoscriptsyntax, `Rhino.Geometry` and `scriptcontext`; numpy built in, and packages from PyPI (`PythonPackages`); RhinoScript with the same methods.
- **Plugins:** `.rhp` and `.gha` files made for Rhino and Grasshopper in C# or Visual Basic are run by the program itself, without Rhino and without .NET, cut off from the computer; many of those tried work (docs/PLUGINS.md). Your own are written in JavaScript.
- **Command line and API:** `nurbs-studio run`, `nurbs-studio serve` and 37 requests over HTTP.
- **Drawings:** dimensions, annotation styles, hatches, Make2D, sections, layouts with scaled views, pens, vector PDF and SVG.
- **Rendering:** a Rendered view, ray tracing with Blender’s Cycles packed into the installers, and four kinds of animation.
- **Files:** Rhino `.3dm`, STEP, IGES, DWG, DXF, SketchUp, SVG, PDF, STL, 3MF, OBJ, PLY, glTF, FBX, USD, Collada and others; parts of SolidWorks, Inventor, Fusion, NX, CATIA, FreeCAD, Parasolid and ACIS are read.
- **Seven exhibits to print:** an angle fan, a wheel cipher, a pair of gears, the tower of Hanoi, a seven-piece cube, a spinning top and a trefoil knot.
- **A manual** of 21 chapters: inside the program (F1), as a PDF, and in docs/.

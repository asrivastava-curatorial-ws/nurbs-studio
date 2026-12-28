# Files

The model is saved as `.nurbs.json`: a text file that holds all of it, the graph, the sheets and the pictures included. **Everything else is an exchange**, and each format keeps less than that.

Drop a file on the window, or use **File > Open** (in place of the model), **Import** (added to it) and **Export** (only what is selected, when something is).

## Which format for what

| You want to | Use |
|---|---|
| go on in Rhino, or come from it | `.3dm` |
| hand solids to SolidWorks, Fusion, FreeCAD, a machinist | `.step` |
| print in 3D | `.3mf`, or `.stl` |
| cut with a laser or a router, draw in 2D CAD | `.dxf` |
| exchange drawings with AutoCAD | `.dwg` (in the desktop app), or `.dxf` |
| exchange models with SketchUp | `.skp` |
| place a drawing in a document, engrave | `.svg`, `.eps`, or `Print` for PDF |
| show it on a web page or in a game engine | `.glb` |
| show it on an iPhone or iPad | `.usdz` |
| render elsewhere | `.fbx`, `.obj`, `.dae` |
| work on a scan | `.ply`, `.e57`, `.xyz` |

## What can be read

| Kind | Endings |
|---|---|
| Rhino and Grasshopper | `.3dm`, `.gh`, `.ghx` |
| Exact shapes | `.step`, `.stp`, `.igs`, `.iges` |
| Parts of other CAD programs | SolidWorks `.sldprt`; Parasolid `.x_t`, `.x_b`; ACIS `.sat`, `.sab`; Inventor `.ipt`; Fusion `.f3d`; NX `.prt`; CATIA `.catpart`; FreeCAD `.fcstd` |
| SketchUp | `.skp` |
| Drawings | `.dwg` (in the desktop app), `.dxf`, `.svg`, `.pdf`, `.ai` (the lines in them) |
| Meshes and scenes | `.stl`, `.3mf`, `.obj`, `.ply`, `.glb`, `.gltf`, `.off`, `.amf`, `.x3d`, `.wrl`, `.vrml`, `.fbx`, `.dae`, `.3ds`, `.lwo`, `.kmz`, `.usd`, `.usda`, `.usdc`, `.usdz`, `.gts`, `.raw`, `.slc`, `.vtk`, `.vtp`, `.vox`, `.gcode` |
| Points | `.xyz`, `.pts`, `.asc`, `.csv`, `.txt`, `.pcd`, `.e57` |

## What can be written

`.3dm`, `.step`, `.igs`, `.stl` (binary and text), `.3mf`, `.obj`, `.ply`, `.glb`, `.fbx`, `.dae`, `.usdz`, `.3ds`, `.amf`, `.x3d`, `.wrl`, `.lwo`, `.kmz`, `.inc` (POV-Ray), `.rib` (RenderMan), `.xaml`, `.xgl`, `.gts`, `.off`, `.raw`, `.slc`, `.xyz`, `.csv`, `.dwg` (in the desktop app), `.dxf`, `.skp`, `.svg`, `.eps`; PDF by `Print`.

`AcadSchemes` keeps ways of writing DXF files (what becomes of curves, surfaces and layers), `IgesImportOptions` and `SetIgesLayerLevelMap` the same for IGES.

Formats made of triangles ask how far a triangle may stray from the true shape. A tenth of a millimetre is invisible on a hand-sized print; use 0.02 for round parts that turn on each other. Smaller numbers make larger files.

## Rhino files

A `.3dm` file keeps curves, surfaces, solids, meshes, points, layers in trees, names, colours, materials, blocks, dimensions, text, views and construction planes, both ways. What cannot go is said when you export. In particular:

- SubDs are written as the mesh of their cage. In Rhino, `ToSubD` makes them SubDs again.
- Hatches with lines are written as lines, since the library that writes the file knows hatches with patterns by name only.
- Annotation styles are written as one for each typeface.
- Clipping planes, cages, pictures standing in the model and widgets are left out.
- The graph is not in the `.3dm` file. A `.gh` file can be read; a graph is saved with the model, not as `.gh`.

## Drawings of AutoCAD

`.dwg` files are read and written by the desktop app; a browser cannot. Drawings of release 10 (1988) and later open: lines, texts, dimensions, hatches, blocks and layers as from a `.dxf`, and the solids in them as solids. `Export` asks for which year’s AutoCAD a drawing is to be written, from 2000 to 2018. Solids and surfaces go into a drawing as meshes, since nothing free writes AutoCAD’s own solids.

## Parts from other CAD programs

Parts of SolidWorks, Inventor, Fusion, NX, CATIA and FreeCAD, and Parasolid and ACIS files, come in as exact solids and surfaces: they can be cut, filleted and measured, and go out as `.step`. They are read only. What to know:

- What comes in is the finished shape, not the steps it was made by.
- A Parasolid file is always in metres, whatever the part was drawn in; opened by itself it is shown in millimetres.
- Assemblies of SolidWorks (`.sldasm`) and Creo’s files are not read: save them as `.step` there.
- Many faces of NX parts are of kinds that are not known yet; what could not be read is said.
- CATIA parts are read by the same library, but there was no file to try it with.

## SketchUp

A `.skp` file comes in with its groups and components as blocks and groups, its tags as layers, its materials with their pictures, and its scenes as named views. What was hidden, and texts and dimensions, are left out.

Written, every object becomes a group of flat faces, because SketchUp has no others: a cylinder gets as many sides as the distance you allow asks for. Blocks go as components, layers as tags, named views as scenes.

## Units

A new model is in millimetres. Files that name a unit are brought to the model’s, and files that do not (`.stl`, `.obj`) are taken as they are: an `.obj` drawn in metres comes in a thousand times too small. `Units` changes the unit, and scales the model if you want; `Scale` does the rest.

At the command line, a length can have a unit of its own: `3in` in a model in millimetres is 76.2.

## Files that are open elsewhere, or broken

- `Worksession` lends another model to look at and snap to, without changing it.
- `Rescue3dmFile` gets what it can out of a damaged Rhino file. Names, colours and layers may be lost.
- `Audit` and `Check` say what is wrong with a model or a shape.
- `Purge` throws out layers, blocks and materials that nothing uses.

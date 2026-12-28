# Known limitations

What does not work, works differently from Rhino, or has not been tried. If something here is what you need, use Rhino for it, or look at the source.

## Tried on

The program was tested on Linux: the commands by an automatic test each, the window in Chromium and in the Linux app. The Windows and macOS packages are built from the same source by the same steps, but nobody has gone through them by hand yet.

## Commands

- 1,046 of the 1,075 command names in Rhino 8’s help are here. The 29 left out belong to things this program does not have: McNeel’s licences and accounts, its package server, digitizing arms, and settings of Rhino’s own plugins. `docs/rhino-own.txt` in the source lists them.
- A command with Rhino’s name does the same job, but not every option of every command is here, and results differ in detail: another number of control points, another seam.
- Kinds of object: there are no extrusion objects apart from solids, and no polycurves with segments of their own degree; joined curves become one NURBS curve.

## Solids

- The solid kernel is OpenCascade. It fails in other places than Rhino’s: fillets that run into each other, and faces that nearly coincide.
- Moving faces, edges and corners by hand works freely on solids whose edges are all straight. On others, flat faces move out and in, and holes along their face.
- Faces that bend too much both ways cannot be unrolled; `Squish` flattens them approximately.

## Files

- **Read, not written**: SolidWorks, Parasolid, ACIS, Inventor, Fusion, NX, CATIA and FreeCAD parts; hand them on as `.step`. NX parts come in only partly, CATIA parts could not be tried, and SolidWorks assemblies and Creo files are not read.
- **DWG** needs the desktop app, and solids go into a drawing as meshes. Drawings older than release 10 are not read.
- **SketchUp** files get flat faces for curved ones. They were checked by reading them again with an independent reader, not in SketchUp itself.
- **Not read or written**: DGN, VDA, WMF and EMF.
- PDF and AI files give their lines only, without text and pictures.
- IGES: solids built from primitives, and meshes, are left out. DXF: `3DSOLID` is left out. Both are said when the file is read.
- Rhino files: see [Files](FILES.md). Objects rescued from a damaged file lose names, colours and layers.
- `ImportAnnotationStyles` and `ImportLayout` read this program’s own files only.

## Rhino’s and Grasshopper’s plugins

Those made in C# or Visual Basic are run by the program itself, without .NET and without Rhino. Many work, some in part: [Plugins](PLUGINS.md) lists the ones that were tried, and the plugin window says of each what it asks for that is not here. What never works:

- plugins and libraries written in C++;
- windows and panels of their own, the network, and other programs;
- being told while the model changes, timers, and history for what they make.

Functions that Rhino has added since version 5 are there only in part. A few take a setting and do not follow it: `Curve.CreateTextOutlines` draws with one typeface, whichever is named; `Brep.CreateFilletEdges` rounds every edge as a rolling ball does.

A plugin reaches only files that you hand it, and what it writes is offered to you for saving.

## The graph

- All 810 component names of Grasshopper’s own tabs are here, with Kangaroo’s and Galapagos’ counterparts written anew. The numbers a solver ends with differ from theirs, as they do between two runs of the originals.
- The spring solver is watched, not grabbed with the mouse.
- C# and VB components run in an interpreter of the program’s own. The language works; the .NET library is there in part, and `DrawViewportWires`, `DrawViewportMeshes` and writing into the document are not. Files are reached as by [plugins](PLUGINS.md).
- Clusters in `.gh` files are read, but were tried with one made-up file only.

## Scripts

- Python and RhinoScript know 896 of the 899 methods of RhinoScript. `DisplayOleAlerts`, `GetPlugInObject` and `WindowHandle` have nothing to act on.
- Python runs inside the program, cut off from the computer: no network, and only files that you pick or that lie in a folder you chose.
- Packages (see [Python](PYTHON.md)): numpy is built in, and those written in Python alone can be added. Packages with parts in C or Rust work only where they have been built for this kind of Python, as some 300 are; numba, for one, has not. `Rhino.FileIO.File3dm`, `Eto` and `System.Windows.Forms` are missing.

## Drawings

- Text made into curves and solids (`TextObject`) is in the program’s own typeface unless you give a font file (**FontFile**); words in renders are always in it.
- The layouts of a Rhino file come in with their views where they stood, each showing the whole model.

## Rendering

- The renderer is Cycles. Materials of V-Ray, Enscape and others are not known.
- On macOS with an Intel processor there is no packed engine; name a Blender of your own.

## In a browser

The program also runs from a web page without the shell. There it cannot start renders, minimise its window, remember folders, or be driven from a terminal; everything else works.

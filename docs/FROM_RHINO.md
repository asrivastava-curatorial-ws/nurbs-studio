# For those who know Rhino

NURBS Studio is not made by McNeel, holds none of Rhino’s code and is not Rhino. It answers to the same commands in the same way, so that what you know can be used.

## What is the same

- **The command line**, its prompts and options, and the names: 1,046 of the 1,075 commands of Rhino 8 are here. Aliases of the usual kind work (`Z`, `M`, `C`…), and any of your own under **Options**.
- **Coordinates**: `10,5`, `10,5,2`, `r3,0` or `@3,0` from the last point, `@10<45` at an angle, `w0,0,0` for the world, a bare number for a distance towards the pointer, `<45` for steps of an angle; sums (`2*(3+4)`), fractions and lengths with their unit (`3in`).
- **The pointer**: Tab, Shift, Ctrl and Alt hold it as you are used to, `mid` or `cen` typed counts for one point, and so do `Between`, `From`, `AlongLine`, `OnCrv` and `Percent`. The gumball moves, copies with Alt, pulls out with Ctrl, and takes numbers. Ctrl+Shift picks faces, edges and corners.
- **What is round the model**: views that each have their own way of drawing, construction planes, object snaps, layers in trees, blocks, groups, history, named views and planes, clipping planes, layouts with details.
- **Selecting**: from left to right what is inside, from right to left what is touched; Shift adds, Ctrl takes away; the `Sel…` commands.
- **Scripts**: Python with `rhinoscriptsyntax` and `Rhino.Geometry`, and RhinoScript. Macros run line by line; `!`, `_` and `-` before a name are read over. Where objects are asked for, a command that selects answers too, as in `_Move _SelLast _Enter`. An option of Rhino’s that a command does not have here (`_Simplify=_None`) is passed over, and the history says so; written without the underscore it stops the line, since it may be a slip.
- **Files**: `.3dm` of Rhino 3 to 8 opens with layers, names, colours, blocks, materials, notes, views and layouts, and is written so that Rhino opens it.
- **Grasshopper** definitions open, with all 810 of its components. See [The graph](GRAPH.md).

## What is different

- **Plugins** made in C# or Visual Basic (`.rhp`, `.gha`, `.yak`) can be added, and many of them run, on Linux and macOS too; those made in C++ do not. [Plugins](PLUGINS.md) says which were tried. Plugins of your own are written in JavaScript.
- **Solids** are made by OpenCascade, not by Rhino’s modeller. Most results are the same shape; where many faces meet or fillets run into one another, one may succeed where the other does not.
- **SubD** can be made, edited, turned to NURBS and back; it goes to `.3dm` as its cage of mesh faces, and `ToSubD` in Rhino makes a SubD of that again.
- **Rendering** is Blender’s Cycles. Materials are simpler than Rhino’s: colour, metal, roughness, clearness, glow, and pictures for colour and bumps.
- **Dialogs are few.** What Rhino sets in a window is mostly asked on the command line here, which also makes it work in macros.
- **Units and tolerance** start at millimetres and 0.001.

The 29 commands that are missing belong to Rhino’s licences and accounts, to its plugins, or to measuring arms on the desk; [What it cannot do](KNOWN_LIMITATIONS.md) names them.

## Finding things

- **Help > Command list** has them all, with a box to search in. Type a part of a name in the command line, and it suggests.
- [Commands](COMMANDS.md) lists them in the manual, in groups.
- In the scripting chapters, [RhinoScript](RHINOSCRIPT.md) lists 931 methods: 896 of the 899 that `rhinoscriptsyntax` has, and those that only RhinoScript has.

## Taking work across

| From Rhino | Here |
|---|---|
| a model | **Open** the `.3dm` |
| a Grasshopper definition | **Graph > Open Grasshopper file…** |
| command aliases and keys | **Tools > Options…**: one to a line, `word = command line` |
| a toolbar file (`.rui`) | `Toolbar Open`: buttons with command macros come in |
| a Python script or a `.rvb` | `RunPythonScript`, `LoadScript` |
| hatch patterns (`.pat`) | `HatchPatterns Import` |
| a plugin for Rhino or Grasshopper | **Tools > Plugins…**, with the `.dll` files that belong to it |

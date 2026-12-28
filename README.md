# NURBS Studio

A free modeller for curves, surfaces, solids, meshes and SubD, for Linux, Windows and macOS. It is used as Rhino is: you type a command, it asks for points and numbers, and the result stands in four views. Beside the model there is a graph, as in Grasshopper, in which models are built from components and sliders. It works offline, needs no account, and is open source under the MIT licence.

![The window of NURBS Studio](docs/images/window-plain.png)

It is not Rhino and holds none of its code. Rhino and Grasshopper are trademarks of Robert McNeel & Associates, who have nothing to do with this program.

## Getting it

The installers are on the [page of releases](https://github.com/asrivastava-curatorial-ws/nurbs-studio/releases), with the manual as a PDF.

```bash
# Debian, Ubuntu, Mint
wget https://github.com/asrivastava-curatorial-ws/nurbs-studio/releases/download/v1.0.0/NURBS-Studio_1.0.0_amd64.deb
sudo apt install ./NURBS-Studio_1.0.0_amd64.deb
```

[Linux in full](docs/INSTALLATION_LINUX.md) · [Windows and macOS](docs/INSTALLATION_WINDOWS.md)

## What it does

| | |
|---|---|
| **Commands** | 1,059, among them 1,046 of the 1,075 names in the help of Rhino 8. Aliases, macros, toolbars, keys and `.rui` files |
| **Modelling** | NURBS curves and surfaces, solids (OpenCascade) with booleans, fillets of changing radius, shells and trims, SubD to NURBS and back, meshes, blocks, history, a gumball for objects, faces, edges and corners |
| **The graph** | 923 components, among them all 810 names of Grasshopper’s own tabs; opens `.gh` and `.ghx`; an evolutionary solver and a physics solver; scripts in C#, VB, Python and JavaScript |
| **Scripts** | Python with `rhinoscriptsyntax` (896 of its 899 functions), `Rhino.Geometry`, `scriptcontext`, numpy and packages from PyPI; RhinoScript |
| **Plugins** | many of those made for Rhino and Grasshopper in C# and Visual Basic (`.rhp`, `.gha`), run without Rhino and without .NET; your own in JavaScript |
| **From outside** | everything can be done from a terminal (`nurbs-studio run`) and over HTTP (`nurbs-studio serve`) |
| **Files** | reads and writes Rhino `.3dm`, STEP, IGES, DWG, DXF, SketchUp, SVG, STL, 3MF, OBJ, PLY, glTF, FBX, USD and more; reads parts of SolidWorks, Inventor, Fusion, FreeCAD, Parasolid and ACIS |
| **Paper** | dimensions, hatches, hidden-line drawings, layouts with scaled views, printed as vector PDF |
| **Pictures** | Blender’s Cycles, packed into the installers, traces pictures and films |
| **3D printing** | checks for holes, thin walls and overhangs; seven exhibits to print come with it |

![The graph](docs/images/graph.png)

## The manual

It is in the program (F1), in the PDF beside the installers, and here:

- [Start here](docs/START_HERE.md), [a first model](docs/QUICK_START.md), [for those who know Rhino](docs/FROM_RHINO.md)
- [The window](docs/THE_WINDOW.md), [modelling](docs/MODELLING.md), [drawings](docs/DRAWINGS.md), [pictures and films](docs/RENDERING.md), [files](docs/FILES.md), [exhibits to print](docs/PRINTABLE_EXHIBITS.md)
- [The graph](docs/GRAPH.md), [Python](docs/PYTHON.md), [plugins](docs/PLUGINS.md), [the command line](docs/THE_COMMAND_LINE.md), [the API](docs/THE_API.md)
- [When something goes wrong](docs/TROUBLESHOOTING.md), [what it cannot do](docs/KNOWN_LIMITATIONS.md)
- [Every command](docs/COMMANDS.md), [every component](docs/COMPONENTS.md), [every method of RhinoScript](docs/RHINOSCRIPT.md)

## Building it

Node.js 20.19 or later, pnpm, Rust 1.90 or later, and on Linux the WebKitGTK development files.

```bash
git clone https://github.com/asrivastava-curatorial-ws/nurbs-studio.git
cd nurbs-studio
corepack enable && pnpm install
pnpm dev                          # in a browser, at http://localhost:5183
pnpm cycles                       # fetches the render engine (about 350 MB); may be left out
pnpm tauri build --bundles deb    # an installer for this computer
```

`pnpm check` runs the type checker, the linter, the unit tests and the browser tests. `pnpm test:window` runs every command and every method of RhinoScript once more in the window itself (some minutes). `pnpm test:desktop` drives the finished desktop program; `tests/desktop/run.mjs` says what that needs.

| Where | What |
|---|---|
| `src/lib/nurbs` | geometry: curves, surfaces, meshes, SubD, solids, files, the graph and its components |
| `src/studio` | the window, the command line, the commands, RhinoScript, Python |
| `src/automation`, `src-tauri` | the desktop program, its command line and its API |
| `docs` | the manual; `pnpm reference` and `pnpm manual` write its reference chapters, the page and the PDF |

## Licence

MIT; see [LICENSE](LICENSE). What it is built on, with every licence, is in the program under **Help > About**: among others OpenCascade (LGPL 2.1 with an exception), rhino3dm and three.js (MIT), Pyodide and acadrust (MPL 2.0), cadmpeg (Apache 2.0), openskp (MIT). The installers hold Blender with Cycles as a separate program under the GPL 3; its source is at <https://download.blender.org/source/>.

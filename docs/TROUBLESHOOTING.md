# Troubleshooting

## The program does not start, or the window stays empty

- **Linux: a grey or empty window.** Some graphics drivers and the system’s web view do not get on. Start it once from a terminal like this:

  ```bash
  WEBKIT_DISABLE_DMABUF_RENDERER=1 nurbs-studio
  ```

  If that helps, put the line into the start menu’s entry.
- **Linux: “libwebkit2gtk-4.1.so.0 not found”.** The package brings it in when it is installed with `apt` or `dnf`, not with `dpkg -i`: run `sudo apt -f install`.
- **“The viewports need WebGL”.** The graphics driver is missing, or the program runs over a remote desktop without one. The rest works; the views stay empty.
- **Windows: a blue window, “Windows protected your PC”.** The installer is not signed with a bought certificate. **More info > Run anyway**, or build it yourself from the source.
- **macOS: “cannot be opened because the developer cannot be verified”.** Right-click the program, **Open**, and **Open** again.

## Nothing happens when I click or type

- Read the command line: a command may still be asking. **Esc** ends it.
- **Nothing can be selected**: look for **Filter** in the status bar, and click it away. The object may be locked (`UnlockSelected`, `Unlock`), or its layer.
- **A click takes something else**: where lines lie on one another a list asks which is meant. `SelectionMenu` turns it on.
- **Points land beside where I click**: a snap is on. Look at the status bar: Osnap, Grid snap, Ortho, Planar.
- **I drew something and cannot see it**: `ZoomExtents`. It may also lie on another construction plane: `CPlane World Top` sets it right.
- **The gumball is gone**: click **Gumball** in the status bar.

## A command says no

| It says | Try |
|---|---|
| the curve is open, or closed curves are needed | `SelOpenCrv`, then `CloseCrv` or `Join` with a larger tolerance |
| the curves do not lie in a plane | `ProjectToCPlane`, or `Patch` instead of `PlanarSrf` |
| the fillet could not be made | a smaller radius; all edges that meet in one go; larger radii before smaller ones |
| the boolean failed | `Check` both solids first. Faces that lie exactly on each other are hard: move one by a hundredth |
| nothing of the solid would be left | the wrong solid was picked first: the one to cut, Enter, then the one to cut with |
| a solid is needed, and this one is open | `ShowEdges` marks where; `Cap`, `JoinEdge`, `CreateSolid` |
| Unknown command | the names are Rhino’s, in English; type a part of the name and read the list under the line |

What the program says in full is in the command history (F2).

## It is slow

- Very many triangles: `PolygonCount` tells how many. `ReduceMesh`, or **wireframe** for the views.
- Many solids that are alike: make a block of one (`Block`) and place it.
- The first command that works on solids after starting takes a second or two: the solid kernel is being loaded. The first Python script takes about four.
- A graph that recomputes at every move of a slider: put a **Data Dam** before the heavy part, or turn components off with a right click.

## Rendering

- **“This copy of the app has no render engine packed in”**: the program was built from the source without `node scripts/fetch-cycles.mjs`. The packages on the release page have it.
- **The picture is black**: the lamps are off or stand inside something; or the camera does. Try with the sun alone.
- **It takes too long**: fewer samples, a smaller picture. Glass and light through small openings need the most.

## Files

- **A model came in a thousand times too small or too large**: the file had no unit. `Scale` by 1000 or 0.001.
- **An STL looks like a heap of triangles and cannot be filleted**: it is a mesh. See “To solids” in [Modelling](MODELLING.md).
- **A Rhino file shows less than in Rhino**: read what the command line says after opening it; [Known limitations](KNOWN_LIMITATIONS.md) says why.

## The model I was working on

It is kept by itself after each change and is there when the program starts again. If it is not, look at **Options**: “Keep the model in this computer’s own storage”. `IncrementalSave` keeps numbered copies in files, which is safer.

## Telling us

Open an issue at github.com/asrivastava-curatorial-ws/nurbs-studio with what you typed, what you expected, the lines from the command history (F2 has a button to copy them), and the file if you can share it. `SystemInfo` prints the version and the system.

# The graph

In the graph a model is built from components joined by wires instead of being drawn step by step. A component takes something in at its left, does one thing with it, and gives the result out at its right. Change a slider and everything that hangs on it is worked out again. It works as Grasshopper does in Rhino, and opens Grasshopper’s files.

Choose **Graph** at the top right of the window. The view beside the graph shows what it makes, in green, over the model.

![The graph, with what it makes beside it](images/graph.png)

## A first graph: a twisted tower

1. Press **Graph**. In a new model a small example stands on the canvas: an outline pulled up into a prism. Move its sliders to see how a graph behaves. Then click the canvas, press **Ctrl+A** and **Delete**, and it is empty.
2. Double-click an empty place of the canvas: a small box asks what you want. Type `2<40<60` and press Enter. This is a slider from 2 to 60 that stands at 40; it will be the radius. Make four more in the same way: `3<5<12` for the sides, `2<9<30` for the floors, `1<12<20` for the height of a floor, and `0<14<45` for the turn of each floor in degrees.
3. Double-click and type `polygon`, Enter. Drag from the right side of the first slider to the **R** of Polygon, and from the slider for the sides to its **S**. The outline appears in the view beside the canvas.
4. Add `series`: it counts out the heights. The height of a floor goes to its **N** (the step), the number of floors to its **C** (how many). Add `unit z` and join the series to its **F**; add `move`, with Polygon’s **P** on **G** and Unit Z’s **V** on **T**. Now nine outlines stand one above another.
5. Add a second `series` with the turn on **N** and the floors on **C**, then `radians`, then `rotate`. Series goes to Radians, Radians to the **A** of Rotate, and Move’s **G** to its **G**. The stack turns.
6. Add `loft` and join Rotate’s **G** to **C**, then `cap holes` after it. The tower is there. Move the sliders.
7. Add `volume` and a `panel`: the panel shows how much plastic it takes.
8. Press **Bake**: what the graph makes in the end, the tower, becomes part of the model, to be saved or printed. The graph stays as it was.

The graph is saved with the model.

## The canvas

- **Double-click** an empty place: the finder opens. Type part of a name (Grasshopper’s names and nicknames work) and press Enter. Numbers make a slider: `7`, or `0<5<20` with its ends. Text after a `"` makes a panel that says it.
- Or choose from the palette at the left: thirteen groups, 923 components.
- **Drag from an output to an input** to join them. An input can take several wires. Hold **Ctrl** and drag at an input to lead its wire elsewhere, or let it go on the empty canvas to take it away.
- **Click** a component to see its settings below the canvas, what it is for, and what it gives. **Delete** removes it.
- **Name** in those settings gives a component a name of its own, shown in place of its kind: `Radius` says more than `Number Slider`. From a terminal, sliders are set by that name (`--set Radius=30`).
- **Shift and click**, or Shift and drag round several, marks components: to move them together, to gather them into a **Cluster**, or to draw a **Group** round them (Ctrl+G).
- Drag the empty canvas to move about; turn the wheel to come nearer.
- Undo and Redo work here as everywhere.

A component with a problem has a red edge; hold the pointer over it, or click it, to read what is wrong. **Preview in the viewport** turns off what a component shows, **Switched on** turns the component itself off.

### On the wires

Click the name of an input or output for what can be done to its data there: **Flatten** (all branches into one list), **Graft** (each item onto a branch of its own), **Simplify**, **Reverse**, **Reparameterize**, and a **formula of x** for each number (`x * 2 + 1`). An input without a wire can keep values of its own, one to a line.

Lists of different length are matched as in Grasshopper: the shorter one goes on with its last item. `Cross Reference`, `Shortest List` and the rest match them otherwise.

## Grasshopper’s files

**Open Grasshopper file…** reads `.gh` and `.ghx`: components, wires, sliders, panels, groups, clusters, scripts, and geometry kept inside the file. Below the canvas it says how many components were known. One made by a plugin that is not here comes in as an empty stand-in with its wires, and keeps its place; add the [plugin](PLUGINS.md) first, and it is known.

All 810 components that come with Grasshopper 1.0 are answered, and 118 more are here. [Components](COMPONENTS.md) lists them.

## From the model and back

- **Geometry**, **Curve**, **Surface**, **Brep**, **Mesh** and the other parameters hold things of the model: select objects, and press **Set from selection** on the component. When the objects change, the graph follows.
- **Bake** adds to the model what the graph makes in the end: what its last components give, without the lines they were made from. With a component selected there is a second button that bakes what that one makes. With **Context Bake** components in the graph, only what is joined to them is baked, on the layer they name.
- `GrasshopperPlayer` runs a graph like a command: its **Get** components (Get Number, Get Point, Get Geometry…) ask on the command line, and what it makes is added.
- From a terminal: `nurbs-studio run --set Twist=90 --graph vase.gh --save vase.stl`.

## Finding the best: the evolutionary solver

**Evolutionary Solver** moves sliders by itself until a number is as large or as small as it can find. Join the sliders it may move to **G** (genome) and the number to **F** (fitness); choose on it whether the number should be as large or as small as it can be, and press **Start**. By **Breeding** it tries many settings, keeps the good ones, crosses and changes them, generation after generation; by **Cooling** it walks about from one setting, wildly at first and ever more carefully. What it has found so far is shown on it; stopped, it leaves the sliders at the best.

It is a solver of the kind Grasshopper has as Galapagos, written anew for this program. From the command line, `--evolve` before `--graph` runs it.

## Things that hang, stretch and settle: physics

The **Physics** group works in the manner of Kangaroo: goals pull points about until everything has come to rest. **Length (Line)**, **Load**, **Anchor**, **Angle Goal**, **Floor**, **Collider** and sixty others make goals; **Physics Solver** or **Settled Solver** takes them all together and gives the points and curves as they end up. A hanging chain, a tent, a shell that stands on its own weight, balls that settle in a box: all of these are a handful of components.

The solver is written anew, so the numbers it comes to are not those of Kangaroo to the last digit, and things cannot be dragged with the mouse while it runs.

## Scripts in a graph

- **C# Script** and **VB Script** run the code of Grasshopper’s script components, `RunScript` and all, with `Rhino.Geometry` and the common parts of .NET. They run in an interpreter of this program’s own, not in .NET: code that calls Windows, files or other people’s libraries does not work.
- **Python 3 Script**, **IronPython 2 Script** and **GhPython Script** run Python with `rhinoscriptsyntax`, `Rhino.Geometry`, `ghpythonlib` and Grasshopper’s trees. See [Python scripts](PYTHON.md).
- **JavaScript** gives a plain function of three lists.

Click a script component to write in it. Its inputs and outputs are named and given kinds in the settings below the code.

## When it gets slow

A graph is worked out again from the component that changed, not from the beginning. Solids cost most: work with curves and surfaces as long as possible, and join, cut or round them at the end. Switch off (**Switched on**) what is not needed at the moment.

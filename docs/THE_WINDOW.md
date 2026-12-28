# The window

![The window and its parts](images/window.png)

1. **Menus**, the model’s name, the switch between **Model** and **Graph**, and the switch between dark and light.
2. **The command line**: what was said last, the question that is open, and the line where you type.
3. **The ribbon**: every command in groups, for the mouse. Hold the pointer over one to read what it does.
4. **The views** of the model.
5. **Panels** at the side: properties, layers, display, views, blocks, files, notes, notices, and the list of commands.
6. **The status bar**: where the pointer is, the current layer, the snaps, the grid, how the views are drawn, and how many objects there are.

## The command line

Type anywhere: the letters go to the command line. As you type, commands that fit are listed below it; Enter runs what you typed, or the first of them.

![A command asking, with its choices beside the line](images/command-line.png)

A command asks for one thing after another. You answer by clicking in a view, by typing, or with the buttons beside the line, which are the choices the command offers at that moment. A word can be typed in small letters and cut short: `dia` for Diameter.

| Key | Does |
|---|---|
| Enter, or a click with the right mouse button | goes on; takes what is offered; on an empty line, does the last command again |
| Esc | stops the command, or lets go of what is selected |
| F2 | everything the command line has said, to read and copy |
| Ctrl+Z, Ctrl+Y | undoes, does again |

### Typing a point

| You type | The point is |
|---|---|
| `10,5` or `10,5,2` | at these numbers in the construction plane of the view |
| `@3,0` or `r3,0` | that far from the last point |
| `10<45` and `@10<45` | at a distance and an angle, from the origin or from the last point |
| `w10,5,2` | in the world, whatever the construction plane |
| `12` | that far from the last point, towards the pointer |
| `<30` | held to every 30 degrees round the last point: then click, or type how far |

A number can be a sum or a length in another unit: `2*(3+4)`, `10/3`, `sqrt(2)*5`, `3in`, `2.5cm`, `5'6"`. The unit is turned into that of the model.

### Finding a point by others

While a command asks for a point, one of these words finds it by way of others:

| Word | The point is |
|---|---|
| `Between` | halfway between two points |
| `From` | reckoned from a point you give: then type `@3,0`, a length, or click |
| `AlongLine`, `AlongParallel` | on the line through two points, or on one parallel to it |
| `OnCrv`, `OnSrf` | on a curve, or on a surface, that you pick |
| `Percent` | so many hundredths along a curve |

A whole command with its answers fits in one line: `Circle 0,0,0 5`. A question without an answer on the line is asked. This is how macros, scripts and the program without a window work; [The command line](THE_COMMAND_LINE.md) says more about it.

## The views

There are four to begin with: **Top**, **Front** and **Right** are flat, **Perspective** is as the eye sees. Click a view’s name to see it alone, and again to have all four back; a double click in the view does the same.

- **Right mouse button**: turns Perspective, slides the others. With **Shift** it slides Perspective too.
- **Wheel**: nearer and farther, towards the pointer.
- **Middle button**: slides; a click with it opens the menu of favourites and recent commands.
- `ZoomExtents`, `ZoomSelected`, `ZoomWindow` (Ctrl+W); **Ctrl+Alt+E** shows everything in all views.
- `SetView`, `NamedView` and `Camera` set a view exactly; `NewViewport`, `SplitViewportHorizontal` and `NewFloatingViewport` make more of them.

The word in the upper right corner of each view says how it draws the model: wireframe, shaded, rendered, ghosted, X-ray, technical, pen or arctic. Click it for a menu: another way of drawing, another side to look from, the construction plane. Each view keeps its own way: `Rendered` or `XRay` typed at the command line sets the view worked in last, and `SetDisplayMode AllViews` or the list at the right end of the status bar sets all alike. `PrintDisplay` shows the model as it will be printed, with the thickness of its pens.

![The menu of one view](images/view-menu.png)

### The construction plane

What you draw lies on the **construction plane** of the view you draw in: the grid you see. In Top it is the ground, in Front it stands upright. `CPlane` moves it, turns it, lays it on an object or on three points; `NamedCPlane` keeps it by name.

## Drawing exactly

The buttons in the status bar catch the pointer. Click to turn one on or off.

- **Osnap** is the main switch; beside it are what to catch: ends, midpoints, centres, crossings, square to, touching, quarter points, knots, corners, and the grid.
- **Ortho** keeps to right angles from the last point, **Planar** to the height of the last point.
- `SmartTrack` lines the pointer up with points already picked.
- **Grid** says how far apart the lines are, and how the pointer steps with **Grid** snap on.
- For one point only, type the name of a snap while the point is asked for (`end`, `mid`, `cen`, `int`, `near`, `perp`, `tan`, `quad`, `knot`, or `none`), or click its button with the right mouse button. After that point the snaps are as they were.

While a command asks for a point, keys hold the pointer:

| Key | Holds the point |
|---|---|
| Shift | to right angles from the last point, for as long as it is held (or lets go of Ortho) |
| Tab | to the way the pointer lies from the last point; Tab again lets go |
| Ctrl and a click | above the place clicked: the next click, or a number, says how high |
| Alt | away from the object snaps, for as long as it is held |

The status bar shows where the pointer is, and after ↦ how far that is from the last point.

## Selecting

- Click an object. **Shift** adds, **Ctrl** takes away. Where lines of several objects lie on one another, a list asks which; move over the names to see each one light up. `SelectionMenu` turns the list off.
- Drag from **left to right**: takes what is wholly inside. Drag from **right to left**: takes what is touched as well.
- `SelAll`, `SelNone`, `SelCrv`, `SelSrf`, `SelLast`, `SelName`, `SelLayer`, `SelDup` and over a hundred others select by kind, by place, by property. `Invert` turns the selection round.
- Commands that need objects take what is selected, or ask.
- In a line of text, `last` is what the command before made, `all` everything, `sel` the selection, `#3` the third object, and a name its object.

## Moving by hand: the gumball

The cross of arrows on whatever is selected is the **gumball**.

![The gumball on a box](images/gumball.png)

| Handle | Dragged | Clicked |
|---|---|---|
| Arrow | moves along it | asks how far |
| Small square between two arrows | slides in their plane | |
| Arc | turns; with Shift in steps of 15 degrees | asks how many degrees |
| Small cube | stretches that way; with Shift every way | asks how many times as large |

With **Alt**, a copy is moved. With **Ctrl** on an arrow, what is selected is pulled out: curves into surfaces, flat closed curves and surfaces into solids. An object can also be dragged by itself, without the gumball.

**Alt** and the arrow keys move the selection a step along the construction plane, **Alt+Page Up** and **Alt+Page Down** up and down. With Shift it is ten steps, with Ctrl a tenth. `Nudge` sets how long a step is.

### Faces, edges and corners

**Ctrl+Shift** and a click takes a part of an object: a face, an edge or a corner of a solid, a mesh or a SubD. Click more parts to add them, or one again to let it go. Then:

- the gumball moves, turns and stretches the parts, and the object round them follows. On a flat face it stands so that its blue arrow points straight out;
- **Ctrl** on an arrow pulls faces out into more of the solid (or, inwards, takes away), and grows new faces round picked faces and open edges of meshes and SubDs;
- **Alt** copies faces out as surfaces and edges as curves;
- `Move`, `Rotate`, `Scale` and the other commands under Transform work on the parts;
- `FilletEdge`, `ChamferEdge`, `Shell` and others that ask for edges or faces take the picked ones;
- **Delete** takes faces away.

![A face of a solid picked](images/face-picked.png)

Solids whose edges are all straight can have any part moved any way. On solids with curved edges, flat faces move out and in, and holes along the face they are in: pick the wall of a hole and drag it.

`PointsOn` (F10) shows the control points of what is selected, to be picked and dragged in the same way, and F11 hides them. `SolidPtOn` does it for the corners of solids.

## Layers

![Layers](images/panel-layers.png)

Every object is on a layer. The panel **Layers** makes them, inside one another if you like, and turns them on and off, locks and colours them. Click a layer’s name to draw on it from now on; double-click to rename it. **Printed with** gives a layer its ink and pen for paper. Turning off a layer turns off those inside it.

## Properties

![Properties](images/panel-properties.png)

The panel **Properties** shows what is selected: its name, layer, colour, pen, material, pictures, and texts of its own (key and value). With several objects selected, a change goes to all.

## Files

The model is saved with **Ctrl+S** as `.nurbs.json`, a text file with everything in it. **File > Export** writes other formats, **Import** adds a file’s objects to the model; [Files](FILES.md) lists them. Files can also be dropped on the window: a small menu asks what to do with them. The model that is open is also kept by itself, a moment after each change: after a crash, a power cut or closing the window it is there again.

## Making it yours

- **Tools > Options…** has the theme, the colours, words that stand for command lines (`w = SelWindow`) and keys (`f7 = Grid`).
- `Toolbar` makes buttons for command lines of your own, at the top, at the left or floating. It also reads the buttons of Rhino’s toolbar files (`.rui`).
- `WindowLayout` keeps an arrangement of the window by name.
- **Tools > Macro editor…** writes and runs lists of command lines.
- `Templates` says what new models start from.

![Options](images/options.png)

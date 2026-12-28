# Python scripts

NURBS Studio runs Python scripts written for Rhino: with `rhinoscriptsyntax`, with Rhino’s own geometry (`Rhino.Geometry`), with the open model (`scriptcontext.doc`), or with all of them together. Python itself is built in (CPython, compiled for the web view), so nothing has to be installed, and it works offline.

## A first script

Choose **Tools > Python script…**, or type `EditPythonScript`. The editor opens with an example. Replace it with this and press **Run**:

```python
import math
import rhinoscriptsyntax as rs

centre = rs.GetPoint("Middle of the ring")
count = rs.GetInteger("How many posts", 12, 3, 60)

rs.AddLayer("Posts", (200, 120, 40))
for i in range(count):
    turn = 2 * math.pi * i / count
    base = rs.PointAdd(centre, (40 * math.cos(turn), 40 * math.sin(turn), 0))
    post = rs.AddCylinder(base, 30, 2)
    rs.ObjectLayer(post, "Posts")
    rs.ObjectName(post, "Post %d" % (i + 1))
print("Made", count, "posts")
```

The script asks for the point on the command line, and you click or type it. Then it asks for the number; Enter takes the 12 it offers. What `print` writes appears in the command history (F2 shows all of it).

- All that a script does is **one step of Undo**.
- **Esc stops** a script. What it has made so far stays; one Undo takes it back.
- The editor keeps the script for the next time. **Save…** and **Open…** write and read `.py` files.
- `RunPythonScript` runs a script from a file without opening the editor.

## Answers given beforehand

A script that asks can be given its answers when it is started. They are taken in order by whatever it asks:

- in the editor, in the box under the script: `0,0,0 24`
- on the command line: `RunPythonScript 0,0,0 24` (then pick the file)
- from a terminal: `nurbs-studio run --answers "0,0,0 24" --python ring.py --save ring.step`

Text with spaces goes in quotation marks. When the answers run out, the script asks on the command line as usual. From a terminal there is nobody to ask, so there the script stops and says what it was waiting for.

## rhinoscriptsyntax

896 of the 899 functions of `rhinoscriptsyntax` are here, under the same names, with the same parameters and the same defaults. [RhinoScript](RHINOSCRIPT.md) lists them all in groups with what each does: they are the same methods, only written `rs.AddLine(a, b)` instead of `Rhino.AddLine a, b`.

Three are missing because they hand over parts of Windows or of Rhino itself: `DisplayOleAlerts`, `GetPlugInObject` and `WindowHandle`.

What comes back is what Rhino’s Python gives:

| What | How it comes |
|---|---|
| objects | their ids, as `Guid` (a kind of text) |
| points and vectors | `Point3d` and `Vector3d`, with `X`, `Y`, `Z`, sums, lengths and the rest |
| planes and transformations | `Plane` (with `Origin`, `XAxis`, `YAxis`, `ZAxis`) and `Transform` |
| colours | `R`, `G`, `B` and `A`, by name or by number |
| nothing found, nothing picked | `None` |

What a function is given can be written in the ways Rhino takes it: a point as `(1, 2, 3)`, as `[1, 2, 3]` or as a `Point3d`; a colour as `(255, 0, 0)`; an object by its id or, for most functions that measure, as geometry of `Rhino.Geometry`.

`rs.GetObject` and `rs.GetObjects` take a `custom_filter`. It is called with the object, its geometry and `None` (which part was picked is not told).

### When something goes wrong

The message says the line: `Line 7: rs.AddCircle: The plane is not a plane…`. A call whose answer the script does not use, such as `rs.ObjectName(post, "Post")` on a line of its own, is sent off without waiting, which makes scripts several times faster. If such a call fails, the script goes on until the next call that it does wait for, and stops there; the message still names the line that failed. A script that has a `try … except` anywhere waits for every call, so that it hears of trouble where it happens.

## Rhino.Geometry and the open model

`import Rhino.Geometry as rg` gives points, vectors, planes, lines, circles, arcs, curves, surfaces, solids (`Brep`), meshes and SubDs, with the members scripts use most: 87 types in all. Solids are made by the same modeller as the commands use.

`scriptcontext.doc` is the open model:

```python
import Rhino, System
import Rhino.Geometry as rg
import scriptcontext as sc

look = Rhino.DocObjects.ObjectAttributes()
look.Name = "Hub"
look.LayerIndex = sc.doc.Layers.Add("Hubs", System.Drawing.Color.FromArgb(80, 160, 220))

hub = rg.Cylinder(rg.Circle(rg.Plane.WorldXY, 12), 8).ToBrep(True, True)
bore = rg.Cylinder(rg.Circle(rg.Plane.WorldXY, 4), 8).ToBrep(True, True)
for part in rg.Brep.CreateBooleanDifference(hub, bore, sc.doc.ModelAbsoluteTolerance):
    sc.doc.Objects.AddBrep(part, look)
sc.doc.Views.Redraw()
```

`sc.doc.Objects` adds, finds, replaces, moves, selects, hides and deletes objects; `sc.doc.Layers`, `sc.doc.Strings` and the tolerances are there too. `rs.coercecurve`, `rs.coercebrep` and their like turn an id into geometry. `sc.sticky` keeps things from one run to the next until the program closes.

What Rhino has beyond this is large, and not all of it is here. A script that asks for a member that is missing stops, and says which: `Rhino.Geometry has no 'Foo' here.`

## Scripts for Rhino 5, 6 and 7

Those versions have Python 2.7. A script that Python 3 cannot read (`print "x"`, `except ValueError, e`) is taken as Python 2.7 and run as such: whole numbers divide to whole numbers, `xrange`, `raw_input`, `dict.has_key` and `unicode` exist, and so on.

A script that both could read is run as Python 3. If it counts on `7 / 2` being 3, put this on its first line:

```python
#! python 2
```

## numpy and other packages

**numpy is built in.** `import numpy as np` works at once, without the internet.

Others are fetched by the command `PythonPackages`, as `pip` would fetch them, with all they need:

```
PythonPackages Install shapely networkx
PythonPackages List
PythonPackages Remove networkx
```

They come from PyPI, once; after that they are kept with the program and work without the internet. A version can be asked for (`scipy>=1.10`). `PythonPackages File` adds one from a `.whl` file, which is also the way in a browser, where nothing can be fetched.

A script can say itself what it needs, as Rhino 8’s do: a line such as `# r: shapely` near its top. When a package is missing, the script stops and says how to get it.

Packages written in Python alone work nearly all. Those with parts in C or Rust work where they have been built for the kind of Python that runs here: some 300 are, among them scipy, pandas, shapely, scikit-learn and Pillow. For others, `Install` says that there is none that fits.

## In a graph

The components **Python 3 Script** and **IronPython 2 Script** use the same modules (see [The graph](GRAPH.md)). There, as in Grasshopper, `rhinoscriptsyntax` works on a document of its own: an id that the script leaves in an output becomes the geometry it stands for, and the rest is forgotten. A script that needs the model says so:

```python
import scriptcontext as sc, Rhino, rhinoscriptsyntax as rs
sc.doc = Rhino.RhinoDoc.ActiveDoc      # look at the model
curves = rs.ObjectsByLayer("Outlines")
a = [rs.coercecurve(c) for c in curves]
sc.doc = ghdoc                         # and back
```

It works on a copy. What it changes in the model is not kept, and the component says so: leave the result in an output and bake it. A script in a graph cannot ask for anything; give it an input instead.

## What scripts cannot do here

- **Files and the network.** `open()` works, but in a small store of its own that is gone when the program closes; no file of your computer is reached. `rs.OpenFileName`, `rs.ReadTextFile` and `rs.WriteTextFile` do reach files, those you pick. There is no way to the network.
- **Windows and dialogs.** Eto, Windows Forms and the like are not here. `rs.ListBox`, `rs.MessageBox`, `rs.PropertyListBox` and their kind ask on the command line.
- **`Rhino.Input`** (`GetPoint` with drawing while the mouse moves, option lists) is not here; use `rs.GetPoint`, `rs.GetObject` and the rest.

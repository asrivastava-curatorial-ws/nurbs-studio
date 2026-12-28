# Plugins

A plugin adds commands and graph components to NURBS Studio. There are two kinds:

- **Plugins made for Rhino and Grasshopper** in C# or Visual Basic: the `.rhp` and `.gha` files that others give out. Many of them run here.
- **Plugins of your own**: one JavaScript file each, written in any text editor.

Both are added in the same window: choose **Tools > Plugins…** (or type `PlugInManager`) and press **Add plugin…**. A plugin is kept and starts with the program the next time. The window also switches plugins off, removes them, and shows what is wrong with one that does not start.

## Plugins made for Rhino and Grasshopper

Choose the `.gha` or `.rhp` file **together with the `.dll` files that came with it** (Ctrl and Shift pick several), or the package it came in (`.yak`, `.rhi`, `.zip`). Dropping them on the window does the same.

- **Its components** stand in the graph under **Plugins**, by the tab and the panel they have in Grasshopper. What Grasshopper has in a component’s right-click menu is in the panel below the graph while the component is chosen; what is ticked or written there is kept with the graph. Components that take more inputs or outputs are given them there too.
- **Its commands** are typed like any other, stand in the **Plugins** menu, and ask on the command line. An option is changed by its name (`Solid`), or set at once (`Solid=No`).
- **Definitions** (`.gh`, `.ghx`) made with the plugin find its components, when the plugin is added before they are opened.

There is no Rhino and no .NET inside. The program reads the plugin’s compiled code and runs it itself, on its own version of the programming interface that Rhino and Grasshopper offer to plugins. So plugins run on Linux and macOS as well as on Windows; so, too, some do not run, or only in part.

### Which ones run

These were tried in December 2026, as their makers published them:

| Plugin | What came of it |
|---|---|
| [Clipper](https://github.com/arendvw/clipper) (offsets and booleans of polylines) | all 5 components and both commands work |
| [Machina](https://github.com/RobotExMachina/Machina-Grasshopper) (programs for robots) | all 65 components are there, and its nine example definitions open and run; it writes a robot’s program, but cannot connect to a robot |
| [PCamp](https://github.com/ParametricCamp/TutorialFiles) (from the ParametricCamp lessons) | all 20 components work |
| [Moth](https://github.com/crubiogarcia/Moth-Grasshopper-Plugin) (geometry, graphs, pictures) | 33 of 42 components work; 6 want a library that is not published with it, 3 fail |
| [Ladybug’s C# part](https://github.com/ladybug-tools/ladybug-grasshopper-dotnet) | sorting by layers works; its picture viewer and its samples do not |
| [McNeel’s C# examples](https://github.com/mcneel/rhino-developer-samples) (134 commands) | all ran to their end |

For any other: add it and look. The window reads the plugin’s code without running it, and lists the components and commands that **may not work, or only in part**, with what they ask for that is not here.

### What does not run

- **What Rhino has added since version 5** is there only in part: some newer functions for SubD, meshes and surfaces are missing. A plugin that calls one is stopped with a message that names it.
- **Plugins written in C++** (some `.rhp` files), and components that leave their work to a library written in C++.
- **Windows of their own.** Menus come across; panels and dialogs made with Windows Forms, WPF or Eto show nothing.
- **The network and other programs.** A plugin cannot fetch weather data, talk to a robot or a printer, or start anything.
- **Watching the model.** A plugin is not told when objects change by themselves, timers do not tick, and what a command draws beyond the model is drawn anew after each command, not all the time. `History` does not follow what plugins make.

### Files

A plugin does not see your disk. It can read what you put within its reach:

- a file chosen in a **File Path** component of the graph, by the name that component gives;
- files in a folder that you have chosen in the **Files** panel;
- files that came in its own package.

What it writes is kept inside the program: the graph lists it as **files written**, with a button that saves each one where you like, and a command offers its files for saving when it ends.

So a plugin from somebody else is safe to try. The worst it can do is change the model that is open, and Undo takes that back.

NURBS Studio comes with none of these plugins. Each belongs to its makers, and their licence says what you may do with it.

## A plugin of your own

A plugin of your own is one JavaScript file. Its commands stand in the **Plugins** menu and in the ribbon, can be typed like any other, and are found by the command line’s suggestions; its components stand in the graph under **Plugins**.

### A first plugin

Save this as `star-maker.js`:

```javascript
studio.plugin({ name: 'Star maker', version: '1.0', author: 'Your name', about: 'Draws stars.' });

studio.command({
  name: 'Star',
  help: 'Draws a star with as many points as you like.',
  async run(ui) {
    const centre = await ui.point('Centre of the star');
    const outer = await ui.number('Radius of the points', 10, { min: 0.1 });
    const inner = await ui.number('Radius of the hollows', outer / 2, { min: 0.1 });
    const count = await ui.number('How many points', 5, { min: 3, max: 200 });
    const corners = [];
    for (let i = 0; i < count * 2; i++) {
      const turn = (Math.PI * i) / count + Math.PI / 2;
      const r = i % 2 ? inner : outer;
      corners.push([centre[0] + r * Math.cos(turn), centre[1] + r * Math.sin(turn), centre[2]]);
    }
    await ui.add({ polyline: corners, closed: true, name: 'Star' });
    await ui.message(`Drew a star of ${count} points.`);
  },
});

studio.component({
  name: 'Every other',
  help: 'Keeps every other thing of a list.',
  inputs: [{ name: 'L', list: true }],
  outputs: ['R'],
  solve: ({ L }) => ({ R: L.filter((_, i) => i % 2 === 0) }),
});
```

Choose **Tools > Plugins…**, press **Add plugin…** and pick the file. Then type `Star`.

After a change to the file, add it again: it takes the place of the one before.

### What a command can ask

Every call is answered later, so each needs `await`. Esc ends the command.

| Call | Gives |
|---|---|
| `ui.point(prompt, { from, optional })` | `[x, y, z]`; with `optional`, `null` for Enter |
| `ui.number(prompt, value, { min, max })` | a number |
| `ui.text(prompt, value)` | a text |
| `ui.choice(prompt, ['One', 'Two'], 'One')` | one of the words |
| `ui.objects(prompt, ['curve', 'surface'], { min, max })` | the objects picked |
| `ui.selection()`, `ui.all()` | the objects selected, or all of them |
| `ui.doc()` | the title, units, tolerance, layers and number of objects |
| `ui.cplane()` | the construction plane: `o`, `x`, `y`, `z` |

The kinds of object are `point`, `curve`, `surface`, `brep`, `mesh`, `subd` and `cloud`. An object comes as plain data: `id`, `name`, `kind`, `layer`, `min`, `max`, and its geometry (`point`, `curve`, `surface`, `mesh` or `cloud`). A solid (`brep`) comes with its `volume`, `area` and number of `faces` instead.

### What a command can do

| Call | Does |
|---|---|
| `ui.add(things)` | adds objects, and gives their ids |
| `ui.remove(ids)`, `ui.select(ids)` | removes or selects objects |
| `ui.run('FilletEdge last;all 2')` | runs a typed command line, and gives the ids of what it made |
| `ui.message(text)` | writes in the command history |

`ui.add` takes one thing or a list of things: `{ point }`, `{ polyline, closed }`, `{ curve: { degree, points, weights, knots } }`, `{ surface: { degreeU, degreeV, knotsU, knotsV, points, weights } }`, `{ mesh: { positions, indices } }` or `{ cloud }`, each with a `name` and a `layer` if you like. For everything else (solids, fillets, text) there is `ui.run`, which knows every command.

The program works geometry out for a plugin, so that it need not carry its own: `ui.line(a, b)`, `ui.circle(centre, radius)`, `ui.interpolate(points, degree)`, `ui.loft(curves)`, `ui.curvePoint(curve, t)`, `ui.curveTangent(curve, t)`, `ui.curveLength(curve)`, `ui.curveDomain(curve)`, `ui.divideCurve(curve, parts)`, `ui.surfacePoint(surface, u, v)` and `ui.transformPoint(matrix, point)`.

### Components

`solve` is given one object with the inputs by name and gives one with the outputs by name. An input marked `list: true` receives whole lists; others receive one thing at a time, and the component runs once for each. `value` gives an input something to start with: `{ name: 'R', value: 5 }`. A `solve` may be `async`, but it has five seconds to answer.

### What a plugin of your own cannot do

It runs apart from the program, in a worker without a window, without files and without the network. Whatever is not in the tables above, it cannot reach.

## For one run only

From a terminal, `--plugin` adds a plugin for that run and forgets it afterwards:

```bash
nurbs-studio run --plugin star-maker.js --do "Star 0,0,0 20 8 7" --save star.svg
nurbs-studio run --plugin ClipperPlugin.rhp --open outline.dxf --do "OffsetPolyline all Enter -2,15 Enter" --save wider.dxf
```

A plugin’s command asks what its maker had it ask. This one, for example, wants the distance shown by a point beside the outline, and Enter at the end.

For a `.rhp` or `.gha` file, the `.dll` files that lie beside it are taken along. The API adds a plugin with `POST /v1/plugins`: the text of a JavaScript file, or the bytes of a `.rhp`, `.gha`, `.yak` or `.zip`.

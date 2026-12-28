# The command line

This chapter is about starting NURBS Studio from a terminal to do work without its window: building parts from a list of commands, converting files, working a graph out, rendering, printing sheets. (For the line in the window where commands are typed, see [The window](THE_WINDOW.md).)

Everything the program can do can be done this way: each command that can be typed in the window can be given with `--do`.

## A first run

```bash
nurbs-studio run --do "Box 0,0,0 40,26,0 14" --do "FilletEdge all 2" --save plate.step --save plate.stl
```

This makes a box, rounds all its edges, and writes it as STEP and as STL. No window opens. What the commands say is written to the terminal, and the program ends with status 0 when every step was done, 1 when one failed, and 2 when it did not understand the line.

On Linux a display is needed even so, because the program’s inside is a web view. On a server without one:

```bash
xvfb-run -a nurbs-studio run --do "Sphere 0,0,0 10" --save ball.3mf
```

(`xvfb-run` is in the package `xvfb`.)

## The steps

Steps are carried out in the order given. A step that fails ends the run, unless `--keep-going` is there.

| Step | Does |
|---|---|
| `--open FILE` | opens a model, in any format the program reads |
| `--import FILE` | adds a file’s objects to the model |
| `--do "LINE"` | runs a command line, as typed in the window, with its answers |
| `--macro FILE` | runs a text file of such lines; lines starting with `;` are remarks |
| `--python FILE` | runs a Python script; `--answers "…"` before it gives what it will ask |
| `--rhinoscript FILE` | runs a RhinoScript, likewise |
| `--graph FILE` | works a graph out and adds what it makes; `--set NAME=VALUE` before it sets sliders, `--evolve` lets its evolutionary solver look for the best first |
| `--plugin FILE` | adds a plugin for this run: one of your own (`.js`), or one made for Rhino or Grasshopper (`.rhp`, `.gha`, `.yak`), with the `.dll` files beside it |
| `--give FILE` | hands a file to the next command that asks for one |
| `--save FILE` | writes the model; the ending of the name says the format |
| `--pdf FILE` | writes the layouts as one PDF; `--layout NAME` before it takes one of them, and a name ending in `.svg` gives SVG |
| `--render FILE` | a ray-traced picture of the Perspective view |
| `--film FILE` | the animation, ray-traced as a film; `--fps N` before it |
| `--kit FILE` | the scene and a Blender script as a zip, to render on another computer |

A file given as `-` is read from standard input. `nurbs-studio help` shows the whole list with all options.

### What a picture shows

`--render`, `--film` and `--kit` look at the whole model in perspective, from the front left and above. Lines before them look elsewhere, as they would in the window: `SetView Front`, `RotateView Left 30`, `Zoom In`, `ViewportProperties`, `NamedView Restore Entrance`. `RenderSize`, `Sun`, `GroundPlane` and `RenderBackground` set the rest.

## Answers on the line

The words after a command’s name answer what it asks, in order, just as in the window:

- `Circle 0,0,0 5` gives the centre and the radius.
- `Enter` stands for the Enter key: `BooleanUnion all Enter`.
- `#3` is the third object of the model, `last` what the command before made, `all` everything, `sel` what is selected; an object’s name works too.
- `"two words"` in quotation marks are one answer.

[Commands](COMMANDS.md) lists every command; the help of each says what it asks. The quickest way to find out what to write is to do it once in the window, and look at the command history (F2).

## Examples

A family of parts, one file for each size:

```bash
for d in 4 5 6 8; do
  nurbs-studio run --quiet --do "Box 0,0,0 40,20,0 10" --do "Cylinder 20,10,-1 $d 12" \
    --do "BooleanDifference #1 Enter #2 Enter" --save "block-$d.3mf"
done
```

Every STEP file of a folder as STL for printing:

```bash
for f in *.step; do nurbs-studio run --quiet --open "$f" --save "${f%.step}.stl"; done
```

A graph with its sliders set, and a picture of the result:

```bash
nurbs-studio run --set Turns=7 --set Height=120 --graph vase.gh --save vase.stl --render vase.png
```

What came of it, for another program to read:

```bash
nurbs-studio run --open part.3dm --do "Volume all Enter" --json
```

`--json` gives one object: whether all went well, what each step said, how many objects there are, and which files were written.

## Other options

`--out DIR` says where files go that commands save by themselves (folders that are not there yet are made); `--patience SECONDS` how long one line may run (30 minutes if nothing is said); `--log FILE` keeps what was said in a file. `nurbs-studio commands --json` lists every command with its help, for programs that build such lines.

For work in many small steps, where starting the program each time would take longer than the work, there is [the API](THE_API.md): the program stays open and is told what to do over HTTP.

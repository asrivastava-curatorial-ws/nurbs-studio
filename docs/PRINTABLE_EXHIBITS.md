# Exhibits to print

This chapter is about parts for a 3D printer that visitors take in their hands and play with: what NURBS Studio has for them, and seven examples that come with it.

## The examples

**File > Examples** (or `Examples` in the command line) builds each step by step in place of the model that is open; Undo brings yours back.

| | |
|---|---|
| ![Angle fan](images/example-angle-fan.png) **Angle fan.** Twelve numbered leaves on a rod. Each turns 30° on the one below and stops, so that opening the fan counts out a full circle a twelfth at a time. | ![Wheel cipher disc](images/example-wheel-cipher.png) **Wheel cipher disc.** A disc with the letters round its rim. Several on a rod, each with its own order of letters, write in cipher. |
| ![Gear pair](images/example-gear-board.png) **Gear pair.** 20 teeth and 12 teeth on a board: five turns of the large gear are eight and a third of the small. | ![Tower of Hanoi](images/example-tower-of-hanoi.png) **Tower of Hanoi.** Five discs, three pegs, and no fewer than 31 moves. |
| ![Seven-piece cube](images/example-seven-piece-cube.png) **Seven-piece cube.** Seven pieces of small cubes that make a large one, in many ways. | ![Trefoil knot](images/example-trefoil-knot.png) **Trefoil knot.** The simplest knot, as one closed tube. It is not the same as its mirror image. |
| ![Spinning top](images/example-spinning-top.png) **Spinning top.** Its weight sits low and wide, which keeps it upright while it spins. | |

The parts are named. `SelName "gear-a"` picks one, and **Export** with something selected writes only that.

## From the model to the printer

1. **Millimetres.** Printers’ programs take the numbers of an STL file as millimetres. A new model is in millimetres; `Units` changes one that is not, and scales it if you want.
2. **Closed solids.** Select all and type `Check`. `ShowEdges` marks open edges in magenta. `Cap` closes flat openings, `JoinEdge` and `Join` close seams. For a mesh from elsewhere there are `MeshRepair` and `FillMeshHoles`; `ShrinkWrap` wraps something hopeless in one closed skin.
3. **Walls that hold.** `ThicknessAnalysis` tells the thinnest place and marks what is thinner than a limit. For an ordinary filament printer 1.2 mm is a wall that lasts, 2 mm one for an exhibit that hundreds of hands turn.
4. **Overhangs.** `DraftAngleAnalysis` colours faces by their slope. What leans out further than about 45° needs supports, or a chamfer under it.
5. **One file for each part**, or all together: `.3mf` keeps the parts apart and knows its units, `.stl` is understood by everything. `Export` asks how far a triangle may stray from the true shape; for round parts that turn on each other, 0.02 mm is a good distance.

From a terminal, for a whole set at once:

```bash
nurbs-studio run --do "Examples gear-board" --do "SelName gear-a" --do "Export 3mf 0.02" --out parts
```

## Play between parts

Two parts printed at the same size do not fit into each other. What has worked for the examples, on an ordinary printer with a 0.4 mm nozzle:

| Fit | Space on each side |
|---|---|
| pressed on and stays | 0.05 mm |
| slides, no rattle | 0.15 mm |
| turns freely | 0.2 mm |
| printed in place, breaks loose | 0.3 to 0.4 mm |

Print a small test first: `RoundHole` a plate at 5.0, 5.1, 5.2, 5.3 and 5.4 mm and try the rod. `Clash` finds parts that come nearer to one another than you allow.

## Commands made for this

- `Gear` draws an involute gear from its teeth, module and backlash; `Helix` with `Sweep1` or `Pipe` makes threads and springs.
- `Shell` hollows a solid, `Boss`, `Rib`, `RoundHole` and `PlaceHole` add what a casing needs.
- `TextObject` makes letters as solids: with `BooleanUnion` they stand out, with `BooleanDifference` they are cut in. Letters for touching should stand out at least 1 mm and be at least 8 mm high.
- `FilletEdge all 1` takes the sharpness off a part in one go. Do it last.
- `WireCut` parts something too large for the printer. Put pegs in with `Cylinder` and `BooleanDifference`.
- `Block` and `Insert` show the parts assembled, while each is kept once: change the block, and every place follows.
- `Section` and `ClippingPlane` look inside.

## A drawing for the workshop

`Layout` makes a sheet with four views at a scale, `Dim` and its relatives measure, and `Print` saves a PDF in true lines. See [Drawings and sheets](DRAWINGS.md).

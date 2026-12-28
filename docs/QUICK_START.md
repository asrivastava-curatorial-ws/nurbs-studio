# A first model

This makes a spinning top that can be printed. It takes about five minutes, and shows how everything else works: a command, what it asks, and what it answers.

## 1. Draw half of it

NURBS Studio opens with four views: **Top**, **Perspective**, **Front** and **Right**. Click into **Front**, so that what you draw lies upright.

Above the views is the command line. Type `Polyline` and press Enter. It asks for the start of the first line. Type the corners, one after another, each with Enter:

```
0,0
2,2
14,16
20,20
20,23
4,26
3,44
0,44
```

Then press the button **Close** beside the command line, or type `Close`. The outline goes back to where it began.

![Half of the top, drawn in the Front view](images/first-1-section.png)

Two numbers are across and up in the view you work in. You could have clicked the points instead; numbers are exact. All of it can also be written in one line: `Polyline 0,0 2,2 14,16 20,20 20,23 4,26 3,44 0,44 Close`.

## 2. Turn it round its axis

Type `Revolve`. It asks which curves: click the outline, and press Enter to say that this is all. It asks for the axis: type `0,0` and `0,10`. It asks for the angle: 360 is offered, press Enter.

The top is a closed solid. The outline is still there; click it and press **Delete**, or type `SelCrv` and `Delete`.

![The top, turned from its outline](images/first-2-turned.png)

## 3. Ask about it

Type `SelAll` and `Volume`. The command history, above the line where you type, says how large it is in cubic millimetres. `Check` says whether it is sound, and `ThicknessAnalysis` where its walls are thin.

![What the command line says](images/first-3-measured.png)

## 4. Round an edge

Type `FilletEdge`, click the sharp edge at the rim, press Enter, and type the radius `1`. Not right? Press **Ctrl+Z** and try `0.6`.

## 5. Keep it

**Ctrl+S** saves the model as `.nurbs.json`, with everything in it: layers, names, the graph. **File > Export > STL for printing** or **3MF for printing** writes it for the printer’s program.

![The finished top](images/first-4-done.png)

## What you have learnt

- **Everything is a command.** The menus and the buttons under the command line only type for you. Enter on an empty line does the last command again, and so does the right mouse button.
- **Commands ask, you answer**: with a click, with numbers, or with the word on a button beside the line. **Esc** stops a command. **Enter** goes on, or takes what is offered.
- **Undo** is Ctrl+Z, a hundred steps back, and Ctrl+Y does it again.
- **Turn the view** by dragging with the right button in Perspective; drag in the other views to slide them; the wheel comes nearer. `ZoomExtentsAll` (Ctrl+Alt+E) shows everything everywhere.

The same top is under **Help > Examples**, with six other small exhibits. Each builds itself with ordinary command lines, so that you can read in the history (F2) how it is done.

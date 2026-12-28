# RhinoScript reference

RhinoScript is the scripting that Rhino has had longest: scripts written in VBScript that call Rhino's methods, such as `Call Rhino.AddLine(arrStart, arrEnd)`. NURBS Studio runs such scripts itself. Nothing of Windows is used, so they run the same on Linux, Windows and macOS.

A script runs **live on the model**. What it makes is there at once, to be measured and built upon; what it asks (`Rhino.GetPoint`, `Rhino.GetObject`) is asked on the command line there and then. All that a script does is one step of Undo, and Esc stops it.

## Running a script

| Command | What it does |
|---|---|
| `EditScript` | Opens the RhinoScript editor (Tools ▸ RhinoScript…): a script to write, open, save and run. |
| `LoadScript` | Runs a script from a file (`.rvb`, `.vbs`). Its Subs and Functions are kept for `RunScript`. |
| `RunScript` | Runs, by its name, a Sub or Function of the scripts that `LoadScript` has loaded: `RunScript Main`. With nothing loaded, it asks for a file as `LoadScript` does. |

Answers typed after the command's name are taken, in order, by what the script asks: `LoadScript 12 40` gives 12 to its first question and 40 to its second. The word `Enter` takes what a question offers.

Without the window: `nurbs-studio run --answers "12 40" --rhinoscript posts.rvb --save posts.stl` on the command line, and `POST /v1/rhinoscript` in the API (see the chapters on them).

## The language

Scripts have VBScript's language, as far as scripts for Rhino use it:

- **Values:** numbers, text, `True` and `False`, `Null`, `Empty` (a variable not yet given a value) and arrays of any of these, arrays within arrays included. As in VBScript, an array is copied when it is given to another variable.
- **Variables:** `Dim`, `ReDim` and `ReDim Preserve`, `Const`, `Erase`, `Set`. With `Option Explicit`, a variable that was never declared stops the script before it starts, with its line.
- **Reckoning:** `+ - * / \ Mod ^`, `&` to join text, `= <> < > <= >=` and `Is`, and `Not And Or Xor Eqv Imp`.
- **Branching and looping:** `If … Then … ElseIf … Else … End If` (on one line too), `Select Case` (values, `To` ranges, `Is` comparisons, `Case Else`), `For … To … Step … Next`, `For Each … In … Next`, `Do … Loop` with `While` or `Until` at either end, `While … Wend`, and `Exit For`, `Exit Do`, `Exit Sub`, `Exit Function`.
- **Procedures:** `Sub` and `Function`, called with `Call` or without, calling themselves if they wish. What they are given is shared with the caller, as in VBScript, unless marked `ByVal`.
- **Errors:** `On Error Resume Next` and `On Error GoTo 0`, and `Err.Number`, `Err.Description`, `Err.Source`, `Err.Clear`, `Err.Raise`.
- **Lines:** remarks after `'` or `Rem`, several statements on a line with `:`, a line run on to the next with `_`.

**Functions (74):** `Abs` `Array` `Asc` `AscW` `Atn` `CBool` `CByte` `CDate` `CDbl` `Chr` `ChrW` `CInt` `CLng` `Cos` `CSng` `CStr` `Date` `Day` `Exp` `Filter` `Fix` `FormatNumber` `FormatPercent` `Hex` `Hour` `InputBox` `InStr` `InStrRev` `Int` `IsArray` `IsDate` `IsEmpty` `IsNull` `IsNumeric` `IsObject` `Join` `LBound` `LCase` `Left` `Len` `Log` `LTrim` `Mid` `Minute` `Month` `MsgBox` `Now` `Oct` `Replace` `RGB` `Right` `Rnd` `Round` `RTrim` `ScriptEngine` `Second` `Sgn` `Sin` `Space` `Split` `Sqr` `StrComp` `String` `StrReverse` `Tan` `Time` `Timer` `Trim` `TypeName` `UBound` `UCase` `VarType` `Weekday` `Year`

**Named values (46):** `vbAbort` `vbAbortRetryIgnore` `vbArray` `vbBinaryCompare` `vbBlack` `vbBlue` `vbBoolean` `vbCancel` `vbCr` `vbCritical` `vbCrLf` `vbCyan` `vbDouble` `vbEmpty` `vbExclamation` `vbFalse` `vbGreen` `vbIgnore` `vbInformation` `vbInteger` `vbLf` `vbLong` `vbMagenta` `vbNewLine` `vbNo` `vbNull` `vbNullChar` `vbNullString` `vbOK` `vbOKCancel` `vbOKOnly` `vbQuestion` `vbRed` `vbRetry` `vbRetryCancel` `vbSingle` `vbString` `vbTab` `vbTextCompare` `vbTrue` `vbUseDefault` `vbWhite` `vbYellow` `vbYes` `vbYesNo` `vbYesNoCancel`

Not there: classes (`Class`, `New`, `Property`), `With`, `GoTo`, `Execute`, `Eval`, `GetRef`, regular expressions, and the objects of Windows (`CreateObject`, `GetObject`, `WScript`: the file system, the registry, other programs). A script that uses one of these is told so, with the line, before any of it runs.

Small differences from VBScript:

- All numbers are of one kind, so there is no Integer to overflow: `32767 + 1` is 32768.
- Dates and times are text (`Now` gives `2026-12-27 15:05:00`), so the functions that reckon with dates (`DateAdd`, `DateDiff`, `DatePart`, `DateSerial`, `FormatDateTime`, `MonthName`) are not there. `Timer` counts seconds, to time a script.
- `MsgBox` says on the command line and `InputBox` asks there.
- `Stop`, which hands a script to the debugger in Windows, does nothing.

## Rhino's methods

There are **931 methods**. Of the 899 names in the list of methods that Rhino publishes for scripts, 896 are here; the others are named at the end of this page.

They keep Rhino's names, the order of what they are given, and what they give back: points and vectors as arrays of three numbers, planes as arrays of an origin and three axes, colours as the numbers `RGB` gives, objects by their ids, and `Null` where something is not there or cannot be done. Where what a method is given cannot be right at all (a text where a number is needed, a grid of points with the wrong count), the script stops and says what is wrong, with the line; `On Error Resume Next` lets it go on.

What is different from Rhino, by the nature of the program:

- What Rhino asks in boxes of its own (`ListBox`, `MessageBox`, `GetBoolean`) is asked on the command line, as options to click or type.
- A curve is always one NURBS curve, so the "segment index" some methods take for the pieces of a polycurve is not asked for.
- What a script makes from points and curves (`AddLoftSrf`, `AddRevSrf`, `AddSrfPt`) is an untrimmed surface, which can be measured point by point (`EvaluateSurface`, `SurfaceNormal`). Solids, and surfaces that have been trimmed, are measured as wholes (area, volume, the nearest point, whether a point is inside, where a ray meets them, the box that holds them): on the shapes themselves, by the solid modeller, and not on the meshes they are drawn with.
- Layers do not hold other layers, and an object is in one group at most. The ids of objects are NURBS Studio's own, not the long ids of Rhino.
- `Rhino.Command` runs NURBS Studio's commands, by their names here. Points on its line are taken in the construction plane, as when typed; the methods themselves always work in world coordinates.
- A script cannot reach the files of the computer. `Rhino.OpenFileName` asks for a file and `Rhino.ReadTextFile` gives its lines; `Rhino.WriteTextFile` saves lines where the program saves files.
- `Rhino.EnableRedraw` changes nothing: the views are drawn when a script lets the window breathe, never in the middle of a step.

### Asking and telling (45)

| Method | What it is given | What it does |
|---|---|---|
| `BrowseForFolder` | [folder [, message [, title]]] | Asks for a folder, in the system’s own window. Files in it can be found (FindFile) and read (ReadTextFile) from then on. |
| `CheckListBox` | items, values [, message [, title]] | Asks, for each of a list of texts, whether it is ticked: True or False for each. The items may also be given as pairs of a text and True or False. |
| `ComboListBox` | items [, message [, title]] | Asks for one of a list of texts. |
| `EditBox` | [default_string [, message [, title]]] | Asks for a text. |
| `GetAngle` | [point [, reference_point [, default_angle_degrees [, message]]]] | Asks for an angle, by three points: where it turns about, where it starts, and where it ends. In degrees, anticlockwise in the construction plane. |
| `GetBoolean` | message, items, defaults | Asks for one or more switches. The items are told in threes (a name, its word for off, its word for on); the answer is True or False for each. |
| `GetBox` | [mode [, base_point [, prompt1 [, prompt2 [, prompt3]]]]] | Asks for a box, and answers with its eight corners: standing on the construction plane by two corners of its base and a height (mode 0 or 1), its base by three points (2) or upright (3), or from its middle (4). |
| `GetColor` | [color] | Asks for a colour, as its red, green and blue (each 0 to 255) with commas between. |
| `GetCursorPos` | - | Where the pointer is: the point it gives in the model, its place on the screen, the view it is over, and its place in that view; Null while it is over none. |
| `GetDistance` | [first_pt [, distance [, first_pt_msg [, second_pt_msg]]]] | Asks for a distance, by two points. |
| `GetEdgeCurves` | [message [, min_count [, max_count [, select]]]] | Asks for edges of a surface or polysurface, and adds them as curves: for each the id of the curve, that of its parent, and its middle. |
| `GetInteger` | [message [, number [, minimum [, maximum]]]] | Asks for a whole number. |
| `GetLayer` | [title [, layer [, show_new_button [, show_set_current]]]] | Asks for one of the model’s layers; answers with its name. |
| `GetLayers` | [title [, show_new_button]] | Asks for layers by name, with commas between them (or All). With True a name that is not there yet makes the layer. |
| `GetLine` | [mode [, point [, message1 [, message2 [, message3]]]]] | Asks for a line, and answers with its two ends: by them (mode 0 or 1), square to a surface (2), at an angle from another (3), upright (4), along a direction (5), halving an angle (6), square to a curve (7), touching one (8), or on from the end of one (9). |
| `GetLinetype` | [default_linetype [, show_by_layer]] | Asks for a linetype, with ByLayer among them when the last is True; answers with its name. |
| `GetMeshFaces` | object_id [, message [, min_count [, max_count]]] | Asks for faces of a mesh by clicks on them, until Enter: their numbers. |
| `GetMeshVertices` | object_id [, message [, min_count [, max_count]]] | Asks for corners of a mesh by clicks near them, until Enter: their numbers. |
| `GetPoint` | [message [, base_point [, distance [, in_plane]]]] | Asks for a point; Null when Enter is pressed instead. With a base point and a distance, the point is taken at that distance from the base. |
| `GetPointOnCurve` | curve_id [, message] | Asks for a point on a curve: the point of the curve nearest where it is picked. |
| `GetPointOnMesh` | mesh_id [, message] | Asks for a point on a mesh: the point of the mesh nearest where it is picked. |
| `GetPointOnSurface` | surface_id [, message] | Asks for a point on a surface: the point of the surface nearest where it is picked. |
| `GetPoints` | [draw_lines [, in_plane [, message1 [, message2 [, max_points [, base_point]]]]]] | Asks for points one after another, until Enter (or as many as a number); Null when none is given. |
| `GetPolyline` | [flags [, message1 [, message2 [, message3 [, message4 [, min [, max]]]]]]] | Asks for the corners of a polyline, until Enter; Null when fewer are given than are needed. |
| `GetReal` | [message [, number [, minimum [, maximum]]]] | Asks for a number. |
| `GetRectangle` | [mode [, base_point [, prompt1 [, prompt2 [, prompt3]]]]] | Asks for a rectangle, and answers with its four corners, going round: by two of them on the construction plane (mode 0 or 1), by three points (2), upright (3), or from its middle (4). |
| `GetString` | [message [, defaultString [, strings]]] | Asks for a text. |
| `IntegerBox` | [message [, default_number [, title [, minimum [, maximum]]]]] | Asks for a whole number. |
| `ListBox` | items [, message [, title [, default]]] | Asks for one of a list of texts. |
| `MessageBox` | message [, buttons [, title]] | Tells something. With buttons to choose from (1 OK and Cancel, 3 Yes, No and Cancel, 4 Yes and No…), asks, and answers with the number of the one chosen: 1 OK, 2 Cancel, 6 Yes, 7 No. |
| `MultiListBox` | items [, message [, title [, defaults]]] | Asks for some of a list of texts: typed with commas between. |
| `OpenFileName` | [title [, filter [, folder [, filename [, extension]]]]] | Asks for a file to open, and answers with its name; Rhino.ReadTextFile then gives its lines. A script is not told where on the computer the file is. |
| `OpenFileNames` | [title [, filter [, folder [, filename [, extension]]]]] | Asks for files to open, several at once, and answers with their names; Rhino.ReadTextFile then gives the lines of each. |
| `PopupMenu` | items [, modes [, point [, view]]] | Asks for one of some items, on the command line: the number of the one chosen, or −1. Items can be left out of the choice (1 or 3) or marked (2). |
| `Print` | [message] | Writes a line in the command history. |
| `Prompt` | [message] | Writes a line in the command history (as Print). |
| `PropertyListBox` | items, values [, message [, title]] | Asks for a text for each of a list of names; answers with the texts. |
| `ReadTextFile` | filename | The lines of a text file that Rhino.OpenFileName was given, or one in a folder the person has chosen (Rhino.BrowseForFolder, Rhino.FindFile). |
| `RealBox` | [message [, default_number [, title [, minimum [, maximum]]]]] | Asks for a number. |
| `SaveFileName` | [title [, filter [, folder [, filename [, extension]]]]] | Asks for the name of a file to save; Rhino.WriteTextFile then saves lines under it. |
| `Sleep` | milliseconds | Waits so many thousandths of a second, letting the window draw. |
| `StatusBarMessage` | [message] | Writes a line in the command history: there is no message pane in the status bar here. |
| `StringBox` | [message [, default_value [, title]]] | Asks for a text. |
| `TextOut` | [message [, title]] | Writes a text in the command history, line by line. |
| `WriteTextFile` | filename, lines | Saves lines of text as a file (where the program saves files: it asks, or downloads). |

### Commands and the program (56)

| Method | What it is given | What it does |
|---|---|---|
| `AddAlias` | alias, macro | Makes an alias: a word typed in place of a command line. False when there is one of that name. |
| `AddSearchPath` | folder [, index] | Adds a folder to those that files are looked for in (FindFile), and answers with its place in the list. Only folders the person has chosen can be looked into: Rhino.BrowseForFolder asks for one. |
| `AliasCount` | - | How many aliases there are: words typed in place of command lines. |
| `AliasMacro` | alias [, macro] | The command line an alias stands for; given another, changes it. |
| `AliasNames` | - | The aliases there are. |
| `AppearanceColor` | item [, color] | The colour of a part of the window: 0 the views, 1 and 2 every tenth and the other grid lines, 3 and 4 the x and y axis, 5 selected objects, 6 locked objects, 7 new layers; given a colour, changes it. |
| `AutosaveFile` | [filename] | The name the model is kept under in this computer’s own storage; given one, changes it: from then on that is the model a new window opens with. |
| `AutosaveInterval` | [minutes] | How many minutes go by between one keeping of the model and the next (0 after every change); given a number, changes it. |
| `BuildDate` | - | The day this NURBS Studio was built, as year-month-day; Null when it is not known. |
| `ClearCommandHistory` | - | Empties the command history. |
| `Command` | command [, echo] | Runs a command line as if it were typed ("_Circle 0,0,0 5"); True when it ran. With False for the last, what the command says is not shown. Rhino.LastCreatedObjects tells what it made. |
| `CommandHistory` | - | What the command history holds, as one text. |
| `DefaultRenderer` | [renderer] | What Render makes pictures with: Cycles, Blender or Views; given one, changes it. |
| `DeleteAlias` | alias | Forgets an alias. |
| `DeleteSearchPath` | folder | Takes a folder off the list of those files are looked for in. |
| `EdgeAnalysisColor` | [color] | The colour ShowEdges draws open edges in; given one, changes it. |
| `EdgeAnalysisMode` | [mode] | Whether ShowEdges shows every edge (0) or the open ones (1); given a number, changes it. |
| `EnableAutosave` | [enable] | Whether the model is kept in this computer’s own storage by itself; given True or False, changes it. Without a value it is turned on. |
| `EnablePlugIn` | plugin [, enable] | Whether a plugin runs; given True or False, starts it or switches it off. |
| `ExeFolder` | - | The folder the program is in; Null in a browser. |
| `ExePlatform` | - | The processor the program runs on: x64 or arm64. |
| `ExeServiceRelease` | - | The second number of NURBS Studio’s version. |
| `ExeVersion` | - | The main number of NURBS Studio’s version. |
| `Exit` | - | Closes NURBS Studio (a browser tab is left for the person to close). |
| `FindFile` | filename | Looks for a file by name in the working folder, the search folders and the libraries, and answers with where it is. Rhino.ReadTextFile reads one found so. |
| `InCommand` | [ignore_runners] | How many commands are running, one inside another: those that run scripts are not counted, unless told to be. |
| `InstallFolder` | - | The folder the program is in; Null in a browser. |
| `IsAlias` | alias | True when there is an alias of that name. |
| `IsCommand` | command_name | True when there is a command of that name. |
| `IsPlugIn` | plugin | True when there is a plugin of that name. |
| `IsRunningOnWindows` | - | True on Windows. |
| `LastCommandName` | - | The name of the command that ran last: the one Rhino.Command ran, or else the one before the script. |
| `LastCommandResult` | - | How the command that Rhino.Command ran last went: 0 well, 3 it failed, 4 there is no such command. |
| `LocaleID` | - | The language of the program, as Windows numbers them: 1033, English. |
| `Ortho` | [enable] | Whether Ortho is on; given True or False, turns it on or off. |
| `Osnap` | [enable] | Whether object snaps are on; given True or False, turns them on or off. |
| `OsnapDialog` | [visible] | Whether the row of object snaps shows; given True or False, shows or hides it. |
| `OsnapMode` | [mode] | The object snaps that are on, as numbers added together: 2 Near, 32 Cen, 64 Vertex, 128 Knot, 512 Quad, 2048 Mid, 8192 Int, 131072 End, 524288 Perp, 2097152 Tan, 134217728 Point; given such a number, sets them. |
| `Planar` | [enable] | Whether Planar is on; given True or False, turns it on or off. |
| `PlugInId` | plugin | The id of a plugin, from its name. |
| `PlugIns` | [types [, status]] | The names of the plugins: all, those running (1) or those switched off (2). A plugin here is a JavaScript file; all of them count as utilities (16). |
| `ProjectOsnaps` | [enable] | Whether snapped points are dropped on the construction plane; given True or False, changes it. |
| `ScreenSize` | - | The width and height of the screen, in pixels. |
| `SdkVersion` | - | The version of what plugins are given to work with. |
| `SearchPathCount` | - | How many folders files are looked for in. |
| `SearchPathList` | - | The folders files are looked for in. |
| `SendKeystrokes` | [keys [, add_return]] | Types words on the command line: they answer the next questions asked, as if typed. With False they are only written there, for the person to go on with. |
| `Snap` | [enable] | Whether the grid snap is on; given True or False, turns it on or off. |
| `StatusBarDistance` | [distance] | Writes a distance in the status bar; without one, takes it away. |
| `StatusBarPoint` | [point] | Writes a point in the status bar; without one, takes it away. |
| `StatusBarProgressMeterHide` | - | Does nothing here: there is no progress meter in the status bar. |
| `StatusBarProgressMeterShow` | label, lower, upper [, embed_label [, show_percent]] | Does nothing here but answer True: there is no progress meter in the status bar. |
| `StatusBarProgressMeterUpdate` | position [, absolute] | Does nothing here: there is no progress meter in the status bar. |
| `TemplateFile` | [filename] | The template New offers first ("" for an empty model); given the name of one kept with Templates, makes it that one. |
| `TemplateFolder` | [folder] | A folder whose models New offers as templates beside those kept here; given one (that the person has chosen), changes it. |
| `WorkingFolder` | [folder] | The folder saving windows open in (in the desktop app); given one, changes it. |

### Views (49)

| Method | What it is given | What it does |
|---|---|---|
| `AddNamedCPlane` | cplane_name [, view] | Keeps the construction plane of a view under a name; answers with the name. |
| `AddNamedView` | name [, view] | Keeps how a view looks under a name; answers with the name. |
| `CurrentView` | [view [, return_name]] | The name of the view worked in, or with False for the last its identifier; given a view, makes it that one. |
| `DeleteNamedCPlane` | name | Forgets a construction plane kept under a name. |
| `DeleteNamedView` | name | Forgets a view kept under a name. |
| `IsView` | view | True when there is a view of that name. |
| `IsViewCurrent` | view | True for the view worked in. |
| `IsViewMaximized` | [view] | True when a view is shown alone. |
| `IsViewPerspective` | view | True for a view in perspective. |
| `IsViewTitleVisible` | [view] | True when the title of a view shows. |
| `IsWallpaper` | view | True for a view with a picture behind everything. |
| `MaximizeRestoreView` | [view] | Shows a view alone, or all of them again. |
| `NamedCPlane` | name | The construction plane kept under a name. |
| `NamedCPlanes` | - | The names of the construction planes kept under names. |
| `NamedViews` | - | The names of the views kept under names. |
| `RenameView` | old_title, new_title | Gives a view another title, and answers with the one before. |
| `RestoreNamedCPlane` | cplane_name [, view] | Gives a view the construction plane kept under a name; answers with the name. |
| `RestoreNamedView` | named_view [, view [, restore_bitmap]] | Makes a view look as it did when kept under a name; answers with the name. |
| `RotateCamera` | [view [, direction [, angle]]] | Turns the eye of a view where it stands: right (0), left (1), down (2) or up (3), by degrees. |
| `RotateView` | [view [, direction [, angle]]] | Turns a view about what it looks at: right (0), left (1), down (2) or up (3), by degrees. |
| `ShowGrid` | [view [, show]] | Whether the grid shows in a view; given True or False, shows or hides it. |
| `ShowGridAxes` | [view [, show]] | Whether the axes of the grid show in a view; given True or False, shows or hides them. |
| `ShowViewTitle` | [view [, show]] | Shows the title of a view, or with False hides it. |
| `ShowWorldAxes` | [view [, show]] | Whether the world’s axes, small in the lower left corner, show in a view; given True or False, shows or hides them. |
| `TiltView` | [view [, direction [, angle]]] | Tilts a view about the line it looks along: right (0) or left (1), by degrees. |
| `ViewCamera` | [view [, camera_location]] | Where the camera of a view stands; given a point, moves it there. |
| `ViewCameraLens` | [view [, length]] | The lens length of a view’s camera, in millimetres; given a length, changes it. |
| `ViewCameraPlane` | [view] | The plane of a view’s camera: its origin at the camera, its x axis to the right, its y axis up. |
| `ViewCameraTarget` | [view [, camera [, target]]] | Where the camera of a view stands and what it looks at; given points, changes them. |
| `ViewCameraUp` | [view [, up_vector]] | Which way is up for the camera of a view; given a vector, changes it. |
| `ViewCPlane` | [view [, plane]] | The construction plane of a view; given a plane, changes it. |
| `ViewDisplayMode` | [view [, mode [, return_name]]] | How a view is drawn (wireframe, shaded, rendered…), or with False for the last the identifier of that; given a mode, by name, identifier or number, changes it. |
| `ViewDisplayModeId` | name | The id of a display mode, from its name. |
| `ViewDisplayModeName` | mode_id | The name of a display mode, from its number or id. |
| `ViewDisplayModes` | [return_names] | The names of the display modes. |
| `ViewNames` | [return_names [, view_type]] | The names of the views, or with False their identifiers. Layouts are listed by LayoutNames, so with 1 for the last there are none here. |
| `ViewNearCorners` | [view] | The four corners of what a view shows, from its lower left round to its upper left, on the plane facing the eye just before the model. |
| `ViewProjection` | [view [, mode]] | How a view is drawn: 1 parallel, 2 in perspective; given 1 or 2, changes it. |
| `ViewRadius` | [view [, radius [, zoom]]] | Half the height a view shows (in perspective, at what it looks at); given a number, changes it: a view in perspective steps nearer or farther, or with True keeps its place and takes another lens. |
| `ViewSize` | [view] | The width and height of a view, in pixels. |
| `ViewSpeedTest` | [view [, frames [, freeze [, direction [, angle_degrees]]]]] | How many seconds it takes to draw a view a number of times (100), turning it a little each time; Null without a window. |
| `ViewTarget` | [view [, target]] | What the camera of a view looks at; given a point, turns it to look there. |
| `ViewTitle` | [view] | The title of a view: the side it looks from, until it is given another. |
| `Wallpaper` | [view [, filename]] | The picture behind everything in a view, by the name the model keeps it under (ImportTexture brings one in); given a name, changes it, and given "" takes it away. |
| `WallpaperGrayScale` | [view [, grayscale]] | Whether the picture behind a view is shown in greys; given True or False, changes it. |
| `WallpaperHidden` | [view [, hidden]] | Whether the picture behind a view is hidden; given True or False, changes it. |
| `ZoomBoundingBox` | bounding_box [, view [, all]] | Fits a box (given by its corners) in a view (or, with True, in all of them). |
| `ZoomExtents` | [view [, all]] | Fits the whole model in a view (or, with True, in all of them). |
| `ZoomSelected` | [view [, all]] | Fits what is selected in a view (or, with True, in all of them). |

### Points, text and boxes (35)

| Method | What it is given | What it does |
|---|---|---|
| `AddClippingPlane` | plane, u_length, v_length [, views] | Adds a clipping plane: what lies on the side its z points to is hidden, in every view. |
| `AddPictureFrame` | plane, picture [, width [, height [, self_illumination [, embed [, use_alpha [, make_mesh]]]]]] | Stands a picture in the model, its lower left corner at the plane’s origin: one the model keeps, by name, or one from a file, which is asked for. Without a width it is one unit to ten pixels. It is always kept in the model, with its clear parts clear. With True for the last it is a mesh that wears the picture as its material, which gives light of its own unless False is given for self_illumination. |
| `AddPoint` | point [, y [, z]] | Adds a point (told as an array, or as three numbers). |
| `AddPointCloud` | points [, colors] | Adds a point cloud, with a colour for each point when as many are given. |
| `AddPoints` | points | Adds a point for each of an array of points. |
| `AddText` | text, point_or_plane [, height [, font [, font_style [, justification]]]] | Adds text: facing the viewer at a point, or lying on a plane. A font by name (Sans, Serif or Mono, or the one most like it), 1 for bold and 2 for slanted, and which part of it stands at the point: 1 its start, 2 its middle, 4 its end. |
| `AddTextDot` | text, point | Adds a text dot: a label that always faces the viewer. |
| `Area` | object_id | The area of a closed flat curve, a surface, a polysurface or a mesh. |
| `BoundingBox` | objects [, plane [, in_world_coords]] | The eight corners of the box that holds the objects (in a plane’s own directions, when one is given): the bottom four, then the top four. |
| `CompareGeometry` | first, second | True when two objects have the same shape in the same place. |
| `ExplodeText` | text_id [, delete] | The outlines of the letters of a text object, as curves (the letters are those of JetBrains Mono); with True the text goes. |
| `IsClippingPlane` | object_id | True for a clipping plane. |
| `IsPoint` | object_id | True for a point object. |
| `IsPointCloud` | object_id | True for a point cloud. |
| `IsText` | object_id | True for a text object. |
| `IsTextDot` | object_id | True for a text dot. |
| `PointCloudClosestPoints` | cloud, points, distance | For each of some points the numbers of those of a cloud (an id, or an array of points) no farther from it than a distance. |
| `PointCloudCount` | object_id | How many points a point cloud has. |
| `PointCloudHasHiddenPoints` | object_id | True for a point cloud some points of which are not shown. |
| `PointCloudHasPointColors` | object_id | True for a point cloud whose points have colours of their own. |
| `PointCloudHidePoints` | object_id [, hidden] | Which points of a cloud are hidden, as an array of True and False; given one, hides and shows them so, and given Null shows all. |
| `PointCloudKNeighbors` | cloud, points [, amount] | The numbers of the points of a cloud (an id, or an array of points) nearest to others: one for each, or as many as asked for in an array for each. |
| `PointCloudPointColors` | object_id [, colors] | The colours of the points of a cloud; given as many colours, changes them, and given Null takes them off. |
| `PointCloudPoints` | object_id | The points of a point cloud. |
| `PointCoordinates` | object_id [, point] | Where a point object is; given a point, moves it there. |
| `TextDotFont` | object_id [, font] | The font of a text dot (Sans, Serif or Mono; other names stand for the one most like them); given one, changes it. |
| `TextDotHeight` | object_id [, height] | How high the letters of a text dot are, in points on the screen; given a height, changes it. |
| `TextDotPoint` | object_id [, point] | Where a text dot is; given a point, moves it there. |
| `TextDotText` | object_id [, text] | What a text dot says; given a text, changes it. |
| `TextObjectFont` | object_id [, font] | The font of a text object (Sans, Serif or Mono; other names stand for the one most like them); given one, changes it. |
| `TextObjectHeight` | object_id [, height] | How high the letters of a text object are; given a height, changes it. |
| `TextObjectPlane` | object_id [, plane] | The plane a text object lies on; given a plane, lays it there. |
| `TextObjectPoint` | object_id [, point] | Where a text object stands; given a point, moves it there. |
| `TextObjectStyle` | object_id [, style] | Whether a text object is bold and slanted: 0 neither, 1 bold, 2 slanted, 3 both; given a number, changes it. |
| `TextObjectText` | object_id [, text] | What a text object says; given a text, changes it. |

### Objects (62)

| Method | What it is given | What it does |
|---|---|---|
| `CopyObject` | object_id [, translation] | Copies an object, in place or moved by a vector (or from one point to another). |
| `CopyObjects` | object_ids [, translation] | Copies objects, in place or moved by a vector. |
| `DeleteObject` | object_id | Deletes an object. |
| `DeleteObjects` | object_ids | Deletes objects; answers with how many. |
| `FlashObject` | object_ids [, style] | Does nothing here: objects are not made to blink. |
| `HideObject` | object_id | Hides an object. |
| `HideObjects` | object_ids | Hides objects; answers with how many. |
| `IsLayoutObject` | object_id | False: objects of the model are never on a layout sheet. |
| `IsObject` | object_id | True when there is an object of that id. |
| `IsObjectHidden` | object_id | True for a hidden object. |
| `IsObjectInBox` | object_id, box [, test_mode] | True for an object inside a box (given by its eight corners); with False, one that only reaches into it counts too. |
| `IsObjectInGroup` | object_id [, group_name] | True for an object in a group (in that group, when one is named). |
| `IsObjectLocked` | object_id | True for a locked object. |
| `IsObjectNormal` | object_id | True for an object neither hidden nor locked. |
| `IsObjectReference` | object_id | True for an object lent from another model (Worksession). |
| `IsObjectSelectable` | object_id | True for an object that can be selected: neither hidden nor locked, itself or by its layer. |
| `IsObjectSelected` | object_id | True for a selected object. |
| `IsObjectSolid` | object_id | True for a closed polysurface. |
| `IsObjectValid` | object_id | True for an object that is there and sound. |
| `IsVisibleInView` | object_id [, view] | True for an object that is shown: not hidden, and on a layer that is on. |
| `LockObject` | object_id | Locks an object: it is seen, and cannot be picked or changed. |
| `LockObjects` | object_ids | Locks objects; answers with how many. |
| `MatchObjectAttributes` | target_ids [, source_id] | Gives objects the layer, colour, linetype and look of another; answers with how many. |
| `MirrorObject` | object_id, start_point, end_point [, copy] | Mirrors an object in the upright plane through two points. |
| `MirrorObjects` | object_ids, start_point, end_point [, copy] | Mirrors objects in the upright plane through two points. |
| `MoveObject` | object_id, translation | Moves an object by a vector (or from one point to another). |
| `MoveObjects` | object_ids, translation | Moves objects by a vector (or from one point to another). |
| `ObjectColor` | object_id [, color] | The colour an object is drawn in (its own, or its layer’s); given a colour, gives it (or each of several) that colour of its own. |
| `ObjectColorSource` | object_id [, source] | Where an object’s colour comes from: 0 its layer, 1 the object itself; given 0 or 1, sets it. |
| `ObjectDescription` | object_id | What kind of object it is, in words. |
| `ObjectGroups` | object_id | The groups an object is in. |
| `ObjectLayer` | object_id [, layer] | The layer an object is on; given a layer, puts it (or each of several) there. |
| `ObjectLayout` | object_id [, layout [, return_name]] | The sheet an object is drawn on, by name (or by id, with False for the last); Null for one in the model. Given a layout, puts it on that sheet as it stands, in millimetres from its lower left corner; given Null, puts it back in the model. |
| `ObjectLinetype` | object_id [, linetype] | The linetype an object is drawn with; given one, sets it. |
| `ObjectLinetypeSource` | object_id [, source] | Where an object’s linetype comes from: 0 its layer, 1 the object itself; given 0, hands it back to the layer. |
| `ObjectMaterialIndex` | object_id [, index] | The number of an object’s own material among those of the model (−1 for none of its own); given a number, gives it that one (−1 takes it off). |
| `ObjectMaterialSource` | object_ids [, source] | Where an object’s material comes from: 0 its layer, 1 itself; given a number, changes it. |
| `ObjectName` | object_id [, name] | What an object is called; given a name, renames it (or each of several). |
| `ObjectPrintColor` | object_ids [, color] | The ink an object is printed with; given a colour, gives it (or several objects) that one. |
| `ObjectPrintColorSource` | object_ids [, source] | Where an object’s ink comes from: 0 its layer, 1 itself; given a number, changes it. |
| `ObjectPrintWidth` | object_ids [, width] | How thick an object’s lines are printed, in millimetres (0 as usual, −1 not at all); given a number, changes it. |
| `ObjectPrintWidthSource` | object_ids [, source] | Where the thickness of an object’s lines on paper comes from: 0 its layer, 1 itself; given a number, changes it. |
| `ObjectTopGroup` | object_id | The outermost group an object is in. |
| `ObjectType` | object_id | What kind of object it is, as a number: 1 point, 2 point cloud, 4 curve, 8 surface, 16 polysurface, 32 mesh, 256 light, 512 annotation, 4096 block instance, 8192 text dot. |
| `OrientObject` | object_id, reference, target [, flags] | Moves and turns an object so that two or three reference points fall on target points; flags: 1 copies, 2 scales as well. |
| `RotateObject` | object_id, center_point, rotation_angle [, axis [, copy]] | Turns an object about an axis through a point (upright without one), by an angle in degrees. |
| `RotateObjects` | object_ids, center_point, rotation_angle [, axis [, copy]] | Turns objects about an axis through a point, by an angle in degrees. |
| `ScaleObject` | object_id, origin, scale [, copy] | Scales an object about a point: by one number, or by three for x, y and z. |
| `ScaleObjects` | object_ids, origin, scale [, copy] | Scales objects about a point. |
| `SelectObject` | object_id [, redraw] | Selects an object, or a control point that is shown, with whatever is selected already. The window draws itself again by itself. |
| `SelectObjects` | object_ids | Selects objects, with whatever is selected already; answers with how many. |
| `ShearObject` | object_id, origin, reference_point, angle_degrees [, copy] | Shears an object: what lies along the line from the origin to the reference point leans over by the angle. |
| `ShearObjects` | object_ids, origin, reference_point, angle_degrees [, copy] | Shears objects. |
| `ShowObject` | object_id | Shows a hidden object. |
| `ShowObjects` | object_ids | Shows hidden objects; answers with how many. |
| `TransformObject` | object_id, matrix [, copy] | Changes an object by a transformation. |
| `TransformObjects` | object_ids, matrix [, copy] | Changes objects by a transformation. |
| `UnlockObject` | object_id | Unlocks an object. |
| `UnlockObjects` | object_ids | Unlocks objects; answers with how many. |
| `UnselectAllObjects` | - | Selects nothing; answers with how many objects were selected. |
| `UnselectObject` | object_id | Takes an object out of the selection. |
| `UnselectObjects` | object_ids | Takes objects out of the selection; answers with how many. |

### Finding and picking objects (25)

| Method | What it is given | What it does |
|---|---|---|
| `AllObjects` | [select [, include_lights [, include_grips [, include_references]]]] | Every object of the model, the newest first; lights, control points that are shown, and objects lent from other models only when asked for. |
| `FirstObject` | [select [, include_lights [, include_grips]]] | The object made last (Rhino lists the newest first). |
| `GetCurveObject` | [message [, preselect [, select]]] | Asks for one curve by a click on it: its id, whether it was selected beforehand, how it was picked (1), where, the parameter there, and the view. |
| `GetObject` | [message [, type [, preselect [, select [, custom_filter [, subobjects]]]]]] | Asks for one object, of some kinds when asked (the numbers of ObjectType added together); Null when none is picked. Whole objects are picked, never parts of them. |
| `GetObjectEx` | [message [, type [, preselect [, select [, objects]]]]] | Asks for one object by a click on it (one of some, when these are given): its id, whether it was selected beforehand, how it was picked (1), where it was clicked, and the view. |
| `GetObjects` | [message [, type [, group [, preselect [, select [, objects [, minimum_count [, maximum_count [, custom_filter]]]]]]]]] | Asks for objects, of some kinds when asked; Null when none is picked. |
| `GetObjectsEx` | [message [, type [, group [, preselect [, select [, objects]]]]]] | Asks for objects by clicks on them, until Enter: for each its id, whether it was selected beforehand, how it was picked, where, and the view. |
| `GetPointCoordinates` | [message [, preselect]] | Asks for point objects, and answers with where they are. |
| `GetSurfaceObject` | [message [, preselect [, select]]] | Asks for one surface by a click on it: its id, whether it was selected beforehand, how it was picked (1), where, the two parameters there, and the view. |
| `HiddenObjects` | [include_lights [, include_grips [, include_references]]] | The hidden objects. |
| `InvertSelectedObjects` | [include_lights [, include_grips [, include_references]]] | Selects what was not selected, and the other way about; answers with what is selected then. |
| `LastCreatedObjects` | [select] | What the making call before made: after Rhino.Command, what the command made. |
| `LastObject` | [select [, include_lights [, include_grips]]] | The oldest object of the model. |
| `LockedObjects` | [include_lights [, include_grips [, include_references]]] | The locked objects. |
| `NextObject` | object_id [, select [, include_lights [, include_grips]]] | The object that follows one in the list (the one made before it). |
| `NormalObjects` | [include_lights [, include_grips]] | The objects neither hidden nor locked. |
| `ObjectsByColor` | color [, select [, include_lights]] | The objects drawn in a colour. |
| `ObjectsByGroup` | group_name [, select] | The objects of a group. |
| `ObjectsByLayer` | layer_name [, select] | The objects on a layer. |
| `ObjectsByName` | name [, select [, include_lights [, include_references]]] | The objects called by a name. |
| `ObjectsByType` | geometry_type [, select [, state]] | The objects of some kinds, by the numbers of ObjectType added together; state: 0 all, 1 normal, 2 locked, 4 hidden. |
| `SelectedObjects` | [include_lights [, include_grips]] | The objects selected now, lights among them unless False is given; with True for the last, the control points that are picked too. |
| `UnselectedObjects` | [include_lights [, include_grips [, include_references]]] | The objects not selected now. |
| `VisibleObjects` | [view [, select [, include_lights [, include_grips]]]] | The objects that are shown. |
| `WindowPick` | corner1, corner2 [, view [, select [, in_window]]] | The objects whose picture in the view lies inside the rectangle between two points (or, with False, touches it). |

### Layers (38)

| Method | What it is given | What it does |
|---|---|---|
| `AddLayer` | [name [, color [, visible [, locked [, parent]]]]] | Adds a layer, in another when that is given; answers with its name (Walls::Outer for the layer Outer in the layer Walls). |
| `CurrentLayer` | [layer] | The layer new objects go on; given a layer, makes it that one. |
| `DeleteLayer` | layer | Deletes a layer that has nothing on it, no layers in it, and is not the current one. |
| `ExpandLayer` | layer, expand | Unfolds a layer in the layers panel so that the layers in it show, or with False folds them away. False when there are none in it, or it is so already. |
| `IsLayer` | layer | True when there is a layer of that name. |
| `IsLayerChangeable` | layer | True for a layer that can be changed (every layer of the model can). |
| `IsLayerChildOf` | layer, test | True when the second layer lies in the first, however deep. |
| `IsLayerCurrent` | layer | True for the layer new objects go on. |
| `IsLayerEmpty` | layer | True for a layer with nothing on it. |
| `IsLayerExpanded` | layer | True unless the layers in a layer are folded away in the layers panel. |
| `IsLayerLocked` | layer | True for a layer that is locked, or lies in one that is. |
| `IsLayerOn` | layer | True for a layer that is on. |
| `IsLayerParentOf` | layer, test | True when the first layer lies in the second, however deep. |
| `IsLayerReference` | layer | False: layers are the model’s own. |
| `IsLayerSelectable` | layer | True for a layer whose objects can be picked: on and not locked. |
| `IsLayerVisible` | layer | True for a layer whose objects show: it is on, and so is every layer it lies in. |
| `IsLinetype` | name | True when there is a linetype of that name. |
| `IsLinetypeReference` | name | False: linetypes are the program’s own. |
| `LayerChildCount` | layer | How many layers lie in a layer. |
| `LayerChildren` | layer | The names of the layers in a layer. |
| `LayerColor` | layer [, color] | The colour of a layer; given a colour, changes it. |
| `LayerCount` | - | How many layers the model has. |
| `LayerId` | layer | What stands for a layer’s id here: its name. |
| `LayerIds` | - | The layers by what stands for their ids here: their names. |
| `LayerLinetype` | layer [, linetype] | The linetype of a layer; given one, changes it. |
| `LayerLocked` | layer [, locked] | Whether a layer is locked; given True or False, locks or unlocks it. |
| `LayerMaterialIndex` | layer [, index] | The number of a layer’s material among those of the model (−1 for none); given a number, gives it that one (−1 takes it off). |
| `LayerName` | layer_id [, fullpath] | The name of a layer, with those of the layers it lies in (or, with False, its own alone). |
| `LayerNames` | [sort] | The names of the layers. |
| `LayerOrder` | layer | The place of a layer in the list of layers, from 0. |
| `LayerPrintColor` | layer [, color] | The ink what is on a layer is printed with; given a colour, changes it. |
| `LayerPrintWidth` | layer [, width] | How thick the lines on a layer are printed, in millimetres (0 as usual, −1 not at all); given a number, changes it. |
| `LayerVisible` | layer [, visible [, with_those_above]] | Whether a layer is on; given True or False, turns it on or off. With True for the last, the layers it lies in are turned on with it, so that it is truly seen. |
| `LinetypeCount` | - | How many linetypes there are. |
| `LinetypeNames` | [sort] | The names of the linetypes. |
| `ParentLayer` | layer [, parent] | The layer a layer lies in, Null for one that lies in none; given another (or ""), moves it there with all in it. |
| `PurgeLayer` | layer | Deletes a layer, the layers in it, and all that is on them; the current layer is never deleted. |
| `RenameLayer` | oldname, newname | Renames a layer; answers with the new name. |

### Groups (16)

| Method | What it is given | What it does |
|---|---|---|
| `AddGroup` | [group_name] | Makes a group; answers with its name. A group is kept with the model once something is in it. |
| `AddObjectsToGroup` | object_ids, group_name | Puts objects in a group; answers with how many. |
| `AddObjectToGroup` | object_id, group_name | Puts an object in a group. |
| `DeleteGroup` | group_name | Undoes a group: its objects stay, grouped no more. |
| `GroupCount` | - | How many groups there are. |
| `GroupNames` | - | The names of the groups. |
| `HideGroup` | group_name | Hides the objects of a group; answers with how many. |
| `IsGroup` | group_name | True when there is a group of that name. |
| `IsGroupEmpty` | group_name | True for a group with nothing in it. |
| `LockGroup` | group_name | Locks the objects of a group; answers with how many. |
| `RemoveObjectFromAllGroups` | object_id | Takes an object out of every group it is in. |
| `RemoveObjectFromGroup` | object_id, group_name | Takes an object out of a group. |
| `RemoveObjectsFromGroup` | object_ids, group_name | Takes objects out of a group; answers with how many. |
| `RenameGroup` | old_name, new_name | Renames a group; answers with the new name. |
| `ShowGroup` | group_name | Shows the objects of a group; answers with how many. |
| `UnlockGroup` | group_name | Unlocks the objects of a group; answers with how many. |

### Text kept with objects and the model (12)

| Method | What it is given | What it does |
|---|---|---|
| `DeleteDocumentData` | [section [, entry]] | Takes away a text kept with the model: one entry, a whole section, or all of them. |
| `DocumentDataCount` | - | How many sections of text are kept with the model. |
| `DocumentUserTextCount` | - | How many texts are kept with the model. |
| `GetDocumentData` | [section [, entry]] | The text kept in a section under an entry; with no entry, the entries of the section; with nothing, the sections. |
| `GetDocumentUserText` | [key] | The text kept with the model under a key; with no key, the keys it has. |
| `GetUserText` | object_id [, key [, attached_to_geometry]] | The text kept with an object under a key; with no key, the keys it has. |
| `IsDocumentData` | - | True when sections of text are kept with the model. |
| `IsDocumentUserText` | - | True when text is kept with the model. |
| `IsUserText` | object_id | 1 when text is kept with an object, 0 when none is. |
| `SetDocumentData` | section, entry, value | Keeps a text with the model, in a section and under an entry. |
| `SetDocumentUserText` | key [, value] | Keeps a text with the model under a key; with no value, takes the key away. |
| `SetUserText` | object_id, key [, value [, attach_to_geometry]] | Keeps a text with an object under a key; with no value, takes the key away. An object and its shape are one here, so the last changes nothing. |

### The document (30)

| Method | What it is given | What it does |
|---|---|---|
| `CreatePreviewImage` | filename [, view [, size [, flags [, wireframe]]]] | Saves a picture of a view (PNG), of a width and height in pixels. |
| `DocumentModified` | [modified] | True: a model here is always taken to have changes worth saving. |
| `DocumentName` | - | The title of the model. |
| `DocumentPath` | - | Null: a model here is not tied to a folder. |
| `EnableRedraw` | [enable] | Whether the views are drawn while the script works; given False, they are not until it is given True, asks something, or ends. Answers with how it was before. |
| `ExtractPreviewImage` | filename [, modelname] | Saves the small picture a Rhino file (.3dm) carries of its model, as PNG. The file is asked for, unless it is in a folder the person has chosen. False when it has none. |
| `IsDocumentModified` | - | True: a model here is always taken to have changes worth saving. |
| `Notes` | [newnotes] | The notes kept with the model; given a text, replaces them. |
| `ReadFileVersion` | - | The program and version of the file the model was opened from; Null for a model that is in none. |
| `Redraw` | - | Draws the views, also while drawing is turned off. |
| `RenderAntialias` | [style] | How smooth the edges in rendered pictures are: 0 rough, 1 good, 2 best (24, 96 and 384 samples to a dot); given a number, changes it. |
| `RenderColor` | item [, color] | The colour of the light from all round (0) or of the background (1) in rendered pictures; given a colour, changes it. |
| `RenderMeshDensity` | [value] | How closely those triangles follow a shape, from 0 to 1; given a number, changes it: the model’s mesh settings are then its own (custom). |
| `RenderMeshMaxAngle` | [value] | The greatest angle between two neighbours of them on round faces, in degrees (0 for any); given a number, changes it: the model’s mesh settings are then its own (custom). |
| `RenderMeshMaxAspectRatio` | [value] | How many times longer than wide they may be (0 for any); given a number, changes it: the model’s mesh settings are then its own (custom). |
| `RenderMeshMaxDistEdgeToSrf` | [value] | How far they may stray from the shape (0 leaves it to the density); given a number, changes it: the model’s mesh settings are then its own (custom). |
| `RenderMeshMaxEdgeLength` | [value] | Their longest edge (0 for any); given a number, changes it: the model’s mesh settings are then its own (custom). |
| `RenderMeshMinEdgeLength` | [value] | The length edges are not cut shorter than; given a number, changes it: the model’s mesh settings are then its own (custom). |
| `RenderMeshMinInitialGridQuads` | [value] | The least number of four-sided pieces to a face that is not flat; given a number, changes it: the model’s mesh settings are then its own (custom). |
| `RenderMeshQuality` | [quality] | How shapes are made into the triangles they are drawn, rendered and exported with: 0 quickly, 1 smoothly, 2 by the model’s own numbers; given one, changes it. |
| `RenderMeshSettings` | [settings] | What else is asked of those triangles, as numbers added together: 1 cut further until every number holds, 2 each face by itself (jagged seams), 4 flat faces with as few as they can be; given such a number, sets it. |
| `RenderResolution` | [resolution] | The width and height of rendered pictures, in pixels; given two numbers, changes them. |
| `RenderSettings` | [settings] | What rendered pictures have in them, as numbers added together: 1 shadows, 2 light of lamps on layers that are off, 4 curves and isocurves, 8 dimensions and text; given such a number, sets it. |
| `UnitAbsoluteTolerance` | [tolerance [, in_model_units]] | The tolerance the model is built to; given a number, changes it. Pages have none of their own: False for the last answers with the model’s too, and changes nothing. |
| `UnitAngleTolerance` | [angle_tolerance_degrees [, in_model_units]] | The angle, in degrees, below which directions count as the same when curves are refitted and simplified; given a number, changes it. |
| `UnitDistanceDisplayPrecision` | [precision [, model_units]] | How many decimals lengths and coordinates are shown with; given a number (0 to 7), changes it. |
| `UnitRelativeTolerance` | [relative_tolerance [, in_model_units]] | The relative tolerance kept with the model and its .3dm file: 0.01 unless changed. Nothing here is measured by it, as in Rhino. |
| `UnitScale` | to_system [, from_system] | What to multiply a length by to tell it in other units (from the model’s own, or from another system). |
| `UnitSystem` | [unit_system [, scale [, in_model_units]]] | The units of the model, as a number: 2 millimetres, 3 centimetres, 4 metres, 8 inches, 9 feet; given one of them, changes the units, and with True scales the model so that it keeps its real size. With False for the last it is about the pages, which are in millimetres. |
| `UnitSystemName` | [capitalize [, singular [, abbreviate [, model_units]]]] | The name of the model’s units; with False for the last that of the pages, which are in millimetres. |

### Curves (113)

| Method | What it is given | What it does |
|---|---|---|
| `AddArc` | plane, radius, angle_degrees | Adds an arc in a plane, from its x axis round by an angle. |
| `AddArc3Pt` | start, end, point_on_arc | Adds the arc from one point to another through a third. |
| `AddArcPtTanPt` | start, direction, end | Adds the arc that leaves a point in a direction and ends at another point. |
| `AddBlendCurve` | curves, parameters, reverses, continuities | Adds a curve that blends between the ends of two curves: the parameters tell which end of each; continuities 0 position, 1 tangency, 2 curvature. |
| `AddCircle` | plane_or_center, radius | Adds a circle in a plane (flat on the ground about a point). |
| `AddCircle3Pt` | first, second, third | Adds the circle through three points. |
| `AddCurve` | points [, degree] | Adds a curve drawn by control points. |
| `AddEllipse` | plane, radiusX, radiusY | Adds an ellipse in a plane. |
| `AddEllipse3Pt` | center, second, third | Adds the ellipse about a centre, with one axis to a second point and reaching as far to the side as a third. |
| `AddFilletCurve` | curve0id, curve1id [, radius [, base_point0 [, base_point1]]] | Adds the arc that rounds the corner between two curves (the curves are left as they are). |
| `AddInterpCurve` | points [, degree [, knotstyle [, start_tangent [, end_tangent]]]] | Adds a curve that passes through points. The knots are spaced evenly (0), by the distance between points (1) or its root (2); 3 to 5 the same for a curve that closes on itself with no kink. Vectors give the way it sets out and arrives. |
| `AddInterpCurveEx` | points [, degree [, knotstyle [, sharp [, start_tangent [, end_tangent]]]]] | Adds a curve that passes through points (as AddInterpCurve). |
| `AddLine` | start, end | Adds a line between two points. |
| `AddNurbsCurve` | points, knots, degree [, weights] | Adds a NURBS curve from its control points, knots, degree and weights. |
| `AddPolyline` | points [, replace_id] | Adds a polyline through points; given the id of an object, puts the polyline in its place. |
| `AddRectangle` | plane, width, height | Adds a rectangle in a plane, with a corner at its origin. |
| `AddSpiral` | point0, point1, pitch, turns, radius0 [, radius1] | Adds a spiral about the axis between two points: by its pitch, or (with pitch 0) its number of turns. |
| `AddSubCrv` | curve_id, param0, param1 | Adds the piece of a curve between two parameters. |
| `AddTweenCurves` | from_curve_id, to_curve_id [, number_of_curves [, method [, sample_number]]] | Adds curves between two curves, changing step by step from one into the other: from control point to control point (method 0), refitted after that (1), or through points between as many places along the two (2, with their number). |
| `ArcAngle` | curve_id [, segment_index] | The angle an arc turns through, in degrees. |
| `ArcCenterPoint` | curve_id [, segment_index] | The centre of an arc. |
| `ArcMidPoint` | curve_id [, segment_index] | The point halfway round an arc. |
| `ArcRadius` | curve_id [, segment_index] | The radius of an arc. |
| `ChangeCurveDegree` | object_id, degree | Raises the degree of a curve, keeping its shape (a degree is never lowered here). |
| `CircleCenterPoint` | curve_id [, segment_index [, return_plane]] | The centre of a circle (or, with True, the plane it lies in). |
| `CircleCircumference` | curve_id [, segment_index] | The length round a circle. |
| `CircleRadius` | curve_id [, segment_index] | The radius of a circle. |
| `CloseCurve` | curve_id [, tolerance] | Closes an open curve with a straight piece from its end to its start. |
| `ClosedCurveOrientation` | curve_id [, direction] | Which way round a closed flat curve runs, seen against a direction (from above without one): 1 anticlockwise, -1 clockwise, 0 when it cannot be told. |
| `ConvertCurveToPolyline` | curve_id [, angle_tolerance [, tolerance [, delete_input [, min_edge_length [, max_edge_length]]]]] | Adds a polyline that keeps to a curve within a tolerance, turning by no more than an angle (degrees) at a corner, its pieces no shorter and no longer than two lengths (0 for any); with True, the curve is deleted. |
| `CurveArcLengthPoint` | curve_id, length [, from_start] | The point a length along a curve, from its start (or, with False, back from its end). |
| `CurveArea` | curve_id | The area a closed flat curve holds, and how far off that may be. |
| `CurveAreaCentroid` | curve_id | The centre of the area a closed flat curve holds, and how far off that may be. |
| `CurveArrows` | curve_id [, style] | The arrowheads of a curve: 0 none, 1 at its start, 2 at its end, 3 at both; given a number, changes them. |
| `CurveBooleanDifference` | curve_id_0, curve_id_1 [, tolerance] | Adds the outline of a closed flat curve with others taken out of it. |
| `CurveBooleanIntersection` | curve_id_0, curve_id_1 [, tolerance] | Adds the outline of what closed flat curves have in common. |
| `CurveBooleanUnion` | curve_ids [, tolerance] | Adds the outline of closed flat curves put together. |
| `CurveClosestObject` | curve_id, object_ids | Which of some curves and points comes nearest a curve: its id, the point on it, and the point on the curve. |
| `CurveClosestPoint` | curve_id, test_point [, segment_index] | The parameter of the point of a curve nearest a point. |
| `CurveContourPoints` | curve_id, start_point, end_point [, interval] | The points where a curve is cut by planes set at even steps along a line and square to it. |
| `CurveCurvature` | curve_id, parameter | How a curve bends at a parameter: the point, the direction, the centre and radius of the circle that fits it there, and the curvature as a vector; Null where it is straight. |
| `CurveCurveIntersection` | curveA [, curveB [, tolerance]] | Where two curves cross, or (given one) where a curve crosses itself: for each place, 1, the point (on each curve, twice over), and the parameter on each (twice over). |
| `CurveDegree` | curve_id [, segment_index] | The degree of a curve. |
| `CurveDeviation` | curve_a, curve_b | How far apart two curves run: the parameters on each where they are farthest apart and that distance, then the same where they are nearest. |
| `CurveDim` | curve_id [, segment_index] | The dimension of a curve: 3. |
| `CurveDirectionsMatch` | curve_id_0, curve_id_1 | True when two curves run the same way. |
| `CurveDiscontinuity` | curve_id, style | The points where a curve’s direction breaks. |
| `CurveDomain` | curve_id [, segment_index] | The parameters a curve runs between, as its start and end. |
| `CurveEditPoints` | curve_id [, return_parameters [, segment_index]] | The edit points of a curve: points on it that go with its control points (or, with True, their parameters). |
| `CurveEndPoint` | curve_id [, segment_index] | Where a curve ends. |
| `CurveFilletPoints` | curve_id_0, curve_id_1 [, radius [, base_point_0 [, base_point_1 [, return_points]]]] | Where to cut two flat curves so that an arc of a radius fits between them: the point on each, the middle of the arc, and the x, y and z axes of its plane. With False for the last, the parameters of the two points in place of the points. |
| `CurveFrame` | curve_id, parameter [, segment_index] | The plane that goes with a curve at a parameter: its x axis along the curve, its y axis towards the side it bends to. |
| `CurveKnotCount` | curve_id [, segment_index] | How many knots a curve has, as Rhino counts them (one fewer at each end). |
| `CurveKnots` | curve_id [, segment_index] | The knots of a curve, as Rhino lists them (one fewer at each end). |
| `CurveLength` | curve_id [, segment_index [, sub_domain]] | How long a curve is (or the part of it between two parameters). |
| `CurveMidPoint` | curve_id [, segment_index] | The point halfway along a curve. |
| `CurveNormal` | curve_id [, segment_index] | The direction square to the plane a flat curve lies in. |
| `CurveNormalizedParameter` | curve_id, parameter | A parameter of a curve as a number from 0 (its start) to 1 (its end). |
| `CurveParameter` | curve_id, parameter | The parameter of a curve for a number from 0 (its start) to 1 (its end). |
| `CurvePerpFrame` | curve_id, parameter | The plane square to a curve at a parameter. |
| `CurvePlane` | curve_id [, segment_index] | The plane a flat curve lies in. |
| `CurvePointCount` | curve_id [, segment_index] | How many control points a curve has. |
| `CurvePoints` | curve_id [, segment_index] | The control points of a curve. |
| `CurveRadius` | curve_id, test_point [, segment_index] | The radius of the circle that fits a curve at the point of it nearest a point; Null where it is straight. |
| `CurveSeam` | curve_id, parameter | Moves the seam of a closed curve (where it starts and ends) to a parameter. |
| `CurveStartPoint` | curve_id [, segment_index [, point]] | Where a curve starts; given a point, moves its start there. |
| `CurveTangent` | curve_id, parameter [, segment_index] | The direction of a curve at a parameter. |
| `CurveWeights` | curve_id [, segment_index] | The weights of a curve’s control points. |
| `DivideCurve` | curve_id, segments [, create_points [, return_points]] | Divides a curve into pieces of equal length: the points between them (or, with False last, their parameters); with True third, adds the points to the model. |
| `DivideCurveEquidistant` | curve_id, distance [, create_points [, return_points]] | Points along a curve a straight distance apart from one another (or their parameters). |
| `DivideCurveLength` | curve_id, length [, create_points [, return_points]] | Divides a curve into pieces of a length, from its start: the points between them (or their parameters). |
| `EllipseCenterPoint` | curve_id | The middle of an ellipse. |
| `EllipseQuadPoints` | curve_id | The four points of an ellipse at the ends of its two axes. |
| `EvaluateCurve` | curve_id, t [, segment_index] | The point of a curve at a parameter. |
| `ExplodeCurves` | curve_ids [, delete_input] | Parts curves at their corners into their pieces; with True, the curves parted are deleted. |
| `ExtendCurve` | curve_id, type, side, boundary_ids | Lengthens an open curve until it meets one of the boundary objects: straight (0), as an arc (1) or smoothly (2), at its start (0), its end (1) or both (2). |
| `ExtendCurveLength` | curve_id, extension_type, side, length | Makes a curve longer by a length: type 0 straight on, 1 as an arc, 2 smoothly; side 0 at its start, 1 at its end, 2 at both. |
| `ExtendCurvePoint` | curve_id, side, point [, extension_type] | Makes a curve longer to a point: side 0 from its start, 1 from its end; with a straight piece (0), an arc that goes on from the curve (1), or a curve that does (2). |
| `FairCurve` | curve_id [, tolerance] | Smooths the bends of a curve, moving it no farther than the tolerance. |
| `FitCurve` | curve_id [, degree [, distance_tolerance [, angle_tolerance]]] | Adds a simpler curve that keeps to a curve within a tolerance. Corners that turn by more than an angle (degrees) stay corners; 0 smooths them all. |
| `InsertCurveKnot` | curve_id, parameter [, symmetrical] | Adds a knot to a curve at a parameter; its shape stays. With True, another as far from the other end. |
| `IsArc` | curve_id [, segment_index] | True for an arc of a circle (not a whole one). |
| `IsCircle` | curve_id [, tolerance] | True for a whole circle. |
| `IsCurve` | object_id | True for a curve. |
| `IsCurveClosable` | curve_id [, tolerance] | True for an open curve whose ends are near enough to be joined: nearer than the tolerance, or than a third of its length. |
| `IsCurveClosed` | object_id | True for a curve whose end meets its start. |
| `IsCurveInPlane` | object_id [, plane] | True for a curve that lies in a plane (the ground without one). |
| `IsCurveLinear` | object_id [, segment_index] | True for a curve that is straight. |
| `IsCurvePeriodic` | curve_id [, segment_index] | True for a closed curve with no seam in its shape. |
| `IsCurvePlanar` | curve_id [, segment_index] | True for a curve that lies in one plane. |
| `IsCurveRational` | curve_id [, segment_index] | True for a curve whose control points do not all weigh the same. |
| `IsEllipse` | object_id [, segment_index] | True for a curve in the shape of an ellipse, whole or in part. |
| `IsLine` | object_id [, segment_index] | True for a line: one straight piece. |
| `IsPointOnCurve` | object_id, point [, segment_index] | True for a point that lies on a curve. |
| `IsPolyCurve` | object_id [, segment_index] | True for a curve with corners in it that is no polyline: several curves joined to one. |
| `IsPolyline` | object_id [, segment_index] | True for a polyline of more than one straight piece. |
| `JoinCurves` | object_ids [, delete_input [, tolerance]] | Joins curves that meet end to end; with True, the curves joined are deleted. |
| `LineFitFromPoints` | points | The line that lies best through points, as its two ends. |
| `MakeCurveNonPeriodic` | curve_id [, delete_input] | Gives a seamless closed curve a seam: the same shape, with a start and an end. |
| `MeanCurve` | curve0, curve1 [, tolerance] | Adds the curve halfway between two curves. |
| `OffsetCurve` | object_id, direction, distance [, normal [, style]] | Adds a curve a distance to one side of a flat curve: the side a point lies on. |
| `PlanarClosedCurveContainment` | curve_a, curve_b [, plane [, tolerance]] | How two closed flat curves lie: 0 apart, 1 crossing, 2 the first inside the second, 3 the second inside the first; with a plane, as seen square to it. |
| `PlanarCurveCollision` | curve_a, curve_b [, plane [, tolerance]] | True when two flat curves cross; with a plane, when they cross as seen square to it. |
| `PlaneCurveIntersection` | plane, curve [, tolerance] | Where a curve passes through a plane: for each place, 1, the point (four times over), the parameter on the curve (twice), and its two numbers in the plane (twice). |
| `PointInPlanarClosedCurve` | point, curve [, plane [, tolerance]] | Whether a point lies inside a closed flat curve: 0 outside, 1 inside, 2 on it (within a tolerance). |
| `PolyCurveCount` | curve_id [, segment_index] | How many pieces a curve has between its corners. |
| `PolylineVertices` | curve_id [, segment_index] | The corners of a polyline. |
| `RebuildCurve` | curve_id [, degree [, point_count]] | Makes a curve anew with a number of control points, evenly laid. |
| `RemoveCurveKnot` | curve, parameter | Takes out of a curve the knot nearest a parameter; its shape is kept as near as that allows. |
| `ReverseCurve` | curve_id | Turns a curve to run the other way. |
| `SimplifyCurve` | curve_id [, flags] | Takes a curve for the lines and arcs it really is, and puts it together again; True when that changed it. Numbers added together leave steps out: 1 parting it where it was joined, 2 lines, 4 arcs, 8 weights that are all alike, 32 making one of lines or arcs that go on in one another. |
| `SplitCurve` | curve_id, parameter [, delete_input] | Parts a curve at a parameter (or at each of several) into pieces; the curve itself is deleted unless False is given. |
| `TrimCurve` | curve_id, interval [, delete_input] | Keeps the part of a curve between two parameters (as a new curve, when False is given). |

### Surfaces and solids (70)

| Method | What it is given | What it does |
|---|---|---|
| `AddBox` | corners | Adds a box from its eight corners: the bottom four, going round, then the top four. |
| `AddCone` | base, height, radius [, cap] | Adds a cone with its tip at a point (or a plane’s origin), opening along z to a circle of the radius at the height. |
| `AddCylinder` | base, height, radius [, cap] | Adds a cylinder standing on a point or plane; with False, only its wall. |
| `AddEdgeSrf` | curve_ids | Adds a surface between two, three or four curves that are its edges. |
| `AddLoftSrf` | object_ids [, start [, end [, loft_type [, simplify_method [, value [, closed]]]]]] | Adds a surface through curves, one after another: passing through them (loft type 0), pulled by them (1), straight between them (2), or keeping closer to them (3); from a point and to a point when these are given. The curves can first be rebuilt with a number of points (1); with True for the last it goes on from the last curve to the first. |
| `AddNetworkSrf` | curves [, continuity [, edge_tolerance [, interior_tolerance [, angle_tolerance]]]] | Adds a surface through a net of curves: some one way, the others across them. It passes through all of them exactly, so continuity and tolerances change nothing. |
| `AddNurbsSurface` | point_count, points, knots_u, knots_v, degree [, weights] | Adds a NURBS surface from its control points, knots, degrees and weights. |
| `AddPipe` | curve_id, parameters, radii [, blend_type [, cap [, fit]]] | Adds a pipe along a curve with a radius at each of the parameters given (between 0 at its start and 1 at its end, or in the curve’s own domain). It holds near each and changes between them (blend 0), or goes evenly from one to the next (1); its ends are left open (cap 0), flat (1) or round (2). It is always made as few surfaces as can be, so the last changes nothing. |
| `AddPlanarSrf` | object_ids | Adds flat surfaces inside closed flat curves. |
| `AddPlaneSurface` | plane, u_dir, v_dir | Adds a flat rectangle in a plane, from its origin: so long along x, so long along y. |
| `AddRevSrf` | curve_id, axis [, start_angle [, end_angle]] | Adds the surface a curve sweeps when turned about an axis (a line, as its two ends), between two angles in degrees. |
| `AddSphere` | center_or_plane, radius | Adds a sphere. |
| `AddSrfControlPtGrid` | count, points [, degree] | Adds a surface drawn by a grid of control points (told row by row: along u, then v). |
| `AddSrfPt` | points | Adds a surface between three or four corners. |
| `AddSrfPtGrid` | count, points [, degree [, closed]] | Adds a surface that passes through a grid of points (told row by row: along u, then v). Two True or False close it along u and along v with no kink. |
| `AddSweep1` | rail, shapes [, closed] | Adds the surface shape curves sweep along a rail, from each to the next. |
| `AddSweep2` | rails, shapes [, closed] | Adds the surface shape curves sweep along two rails, from each to the next. |
| `AddTorus` | base, major_radius, minor_radius [, direction] | Adds a torus about a point or plane: the radius of the ring, and of its tube. |
| `BooleanDifference` | input0, input1 [, delete_input] | Cuts the second solids out of the first; the solids used are deleted unless False is given. |
| `BooleanIntersection` | input0, input1 [, delete_input] | Keeps what the first and second solids share; the solids used are deleted unless False is given. |
| `BooleanUnion` | input [, delete_input] | Joins solids into one; the solids joined are deleted unless False is given. |
| `BrepClosestPoint` | object_id, point | The point of a surface or polysurface nearest a point, with (for an untrimmed surface) its two parameters, and the normal there. |
| `CapPlanarHoles` | surface_id | Closes the flat openings of a surface or polysurface, making it a solid where that can be done. |
| `DuplicateSurfaceBorder` | surface_id [, type] | Adds the border of a surface or open polysurface as curves: all of it (0), the outer edge (1) or those of holes (2). |
| `EvaluateSurface` | surface_id, u, v | The point of a surface at two parameters (given one after the other, or as an array). |
| `ExplodePolysurfaces` | object_ids [, delete_input] | Parts polysurfaces into their faces; with True, the polysurfaces parted are deleted. |
| `ExtendSurface` | surface_id, parameter, length [, smooth] | Makes a surface larger by a length at the edge nearest two parameters. |
| `ExtractIsoCurve` | surface_id, parameter, direction | Adds the curves of a surface through a point of it: direction 0 along u, 1 along v, 2 both. |
| `ExtrudeCurve` | curve_id, path_id | Adds the surface a curve sweeps when moved along a path curve. |
| `ExtrudeCurvePoint` | curve_id, point | Adds the surface between a curve and a point: a cone of sorts. |
| `ExtrudeCurveStraight` | curve_id, start_point, end_point | Adds the surface a curve sweeps when moved straight from one point to another. |
| `FlipSurface` | surface_id [, flip] | Whether a script has turned a surface inside out; given True or False, turns it (or turns it back), and answers with how it was. A surface counts as not turned when a script starts. |
| `IsBrep` | object_id | True for a surface or polysurface. |
| `IsPointInSurface` | object_id, point [, strictly_in [, tolerance]] | True for a point inside a solid. A point on its faces counts as inside, unless strictly_in is True: then it must be inside by more than the tolerance. |
| `IsPointOnSurface` | object_id, point | True for a point that lies on a surface or on the faces of a solid, within the tolerance of the model. |
| `IsPolysurface` | object_id | True for a polysurface: more faces than one, joined. |
| `IsPolysurfaceClosed` | object_id | True for a polysurface that closes in a volume: a solid. |
| `IsSurface` | object_id | True for a surface: untrimmed, or a trimmed one of a single face. |
| `IsSurfaceClosed` | surface_id, direction | True for a surface that closes on itself along u (0) or v (1). |
| `IsSurfacePlanar` | surface_id [, tolerance] | True for a surface that is flat. |
| `IsSurfaceRational` | surface_id | True for a surface whose control points do not all weigh the same. |
| `IsSurfaceSingular` | surface_id, direction | True for a surface one of whose edges is drawn to a point: 0 south, 1 east, 2 north, 3 west. |
| `IsSurfaceTrimmed` | surface_id | True for a surface that has been cut by curves. The single skin of a round solid, such as a sphere, is not. |
| `JoinSurfaces` | object_ids [, delete_input [, return_all]] | Joins surfaces and polysurfaces that meet along edges into one polysurface. Where they do not all meet the answer is Null, unless True is given for the last: then whatever joined is added, and the answer is an array. |
| `OffsetSurface` | surface_id, distance [, tolerance [, both_sides [, create_solid]]] | Adds a surface or polysurface a distance off another: on both sides with True, and with True for the last the gap between is filled into a solid. |
| `PointClosestObject` | point, object_ids | Which of some objects comes nearest a point: its id, and the point of it. |
| `ProjectPointToSurface` | points, surface_ids, direction | The points where points, moved along a direction (either way), first meet surfaces and solids. |
| `PullCurve` | surface, curve [, delete_input] | Adds a curve pulled onto a surface: each point of it brought to the nearest point of the surface. |
| `PullPoints` | object_id, points | Points brought to the nearest points of a surface, solid or mesh. |
| `RebuildSurface` | object_id [, degree [, pointcount]] | Makes a surface anew with a number of control points each way, evenly laid. |
| `ReverseSurface` | surface_id, direction | Reverses a surface: 1 along u, 2 along v, 4 swaps u and v. |
| `ShootRay` | surface_ids, start_point, direction [, reflections] | The points a ray meets on surfaces and solids, bouncing off them as light does off a mirror: the start, then each point met. |
| `SurfaceArea` | object_id | The area of a surface or polysurface, and how far off that may be. |
| `SurfaceAreaCentroid` | object_id | The centre of the area of a surface or polysurface, and how far off that may be. |
| `SurfaceClosestPoint` | surface_id, test_point | The two parameters of the point of a surface nearest a point. |
| `SurfaceCurvature` | surface_id, parameter | How a surface bends at two parameters: the point, the normal, the greatest curvature and its direction, the least and its direction, then the Gaussian and the mean curvature. |
| `SurfaceDegree` | surface_id [, direction] | The degree of a surface along u (0) or v (1); both without a direction (or with 2). |
| `SurfaceDomain` | surface_id, direction | The parameters a surface runs between along u (0) or v (1). |
| `SurfaceFrame` | surface_id, uv_parameter | The plane that touches a surface at two parameters: its x axis along u, its z axis square to the surface. |
| `SurfaceKnotCount` | surface_id | How many knots a surface has along u and along v, as Rhino counts them (one fewer at each end). |
| `SurfaceKnots` | surface_id | The knots of a surface along u and along v, as Rhino lists them (one fewer at each end). |
| `SurfaceNormal` | surface_id, uv_parameter | The direction square to a surface at two parameters. |
| `SurfaceNormalizedParameter` | surface_id, parameter | Two parameters of a surface as numbers from 0 to 1. |
| `SurfaceParameter` | surface_id, parameter | The parameters of a surface for two numbers from 0 to 1. |
| `SurfacePointCount` | surface_id | How many control points a surface has along u and along v. |
| `SurfacePoints` | surface_id [, return_all] | The control points of a surface, row by row: along u, then v. With False, those that come twice on a surface that closes on itself are given once. |
| `SurfaceVolume` | object_id | The volume of a solid, and how far off that may be. |
| `SurfaceVolumeCentroid` | object_id | The centre of the volume of a solid, and how far off that may be. |
| `SurfaceWeights` | object_id | The weights of a surface’s control points, row by row. |
| `TrimSurface` | surface_id, direction, interval [, delete_input] | Keeps the part of a surface between parameters: direction 0 along u, 1 along v, 2 both (then two intervals). |

### Meshes (46)

| Method | What it is given | What it does |
|---|---|---|
| `AddMesh` | vertices, face_vertices [, vertex_normals [, texture_coordinates [, vertex_colors]]] | Adds a mesh from its corners and its faces (each face three or four numbers of corners), with a place on a texture and a colour for each corner when these are given. Normals are worked out from the faces, so those given are only counted. |
| `AddPlanarMesh` | object_id [, delete] | Adds the flat mesh that fills a closed flat curve; with True the curve goes. |
| `DisjointMeshCount` | object_id | How many separate pieces a mesh is made of. |
| `DuplicateMeshBorder` | mesh_id | Adds the open edges of a mesh as polylines. |
| `ExplodeMeshes` | mesh_ids [, delete] | Adds the parts of meshes that hang together by welded edges, each as a mesh of its own; with True the meshes themselves go. |
| `FlipMesh` | object_id | Turns a mesh inside out. |
| `IsMesh` | object_id | True for a mesh. |
| `IsMeshClosed` | object_id | True for a mesh that closes in a volume. |
| `IsMeshManifold` | object_id | True for a mesh of which no edge has more than two faces. |
| `IsPointOnMesh` | object_id, point | True for a point that lies on a mesh. |
| `JoinMeshes` | object_ids [, delete_input] | Adds meshes as one mesh; with True, the meshes joined are deleted. |
| `MeshArea` | object_ids | The area of meshes: how many were measured, their area together, and how far off that may be. |
| `MeshAreaCentroid` | object_id | The centre of the area of a mesh. |
| `MeshBooleanDifference` | input0, input1 [, delete_input [, tolerance]] | Cuts the second closed meshes out of the first; the meshes used are deleted unless False is given. |
| `MeshBooleanIntersection` | input0, input1 [, delete_input] | Keeps what the first and second closed meshes share; the meshes used are deleted unless False is given. |
| `MeshBooleanSplit` | input_0, input_1 [, delete] | Cuts closed meshes with others and adds both parts of each: what lies outside the others and what lies inside. The meshes cut go unless told to stay. |
| `MeshBooleanUnion` | mesh_ids [, delete_input] | Joins closed meshes into one; the meshes joined are deleted unless False is given. |
| `MeshClosestPoint` | object_id, point [, maximum_distance] | The point of a mesh nearest a point, and the number of the face it is on; Null when it is farther than the greatest distance. |
| `MeshFaceCenters` | mesh_id | The middle of each face of a mesh. |
| `MeshFaceCount` | object_id | How many faces a mesh has. |
| `MeshFaceNormals` | mesh_id | The direction each face of a mesh looks. |
| `MeshFaces` | object_id [, face_type] | The corners of every face of a mesh, one after another: four to a face (three, with False, each face cut into triangles). |
| `MeshFaceVertices` | object_id | The faces of a mesh, each as the numbers of its four corners (the last two the same for a triangle). |
| `MeshHasFaceNormals` | object_id | True: the direction each face looks is always known. |
| `MeshHasTextureCoordinates` | object_id | True for a mesh that carries its own places in a picture. |
| `MeshHasVertexColors` | object_id | True for a mesh that has a colour of its own at each corner. |
| `MeshHasVertexNormals` | object_id | True: the direction a mesh looks at its corners is always known. |
| `MeshMeshIntersection` | mesh_0, mesh_1 [, tolerance] | Where two meshes go through each other: for each run its corners, as an array of points. |
| `MeshNakedEdgePoints` | object_id | For each corner of a mesh, True when it lies on an open edge. |
| `MeshOffset` | mesh_id, distance | Adds a mesh a distance off a mesh. |
| `MeshOutline` | object_ids [, view] | Adds the outlines of meshes as the view sees them, on its construction plane. |
| `MeshPolyline` | polyline_id | Adds a mesh that fills a closed polyline, with its corners for corners. |
| `MeshQuadCount` | object_id | How many of a mesh’s faces have four corners. |
| `MeshQuadsToTriangles` | object_id | Cuts the four-cornered faces of a mesh into triangles. |
| `MeshToNurb` | object_id [, trimmed_triangles [, delete]] | Adds the polysurface made of the faces of a mesh, a solid when the mesh is closed; with True for the last the mesh goes. |
| `MeshTriangleCount` | object_id | How many of a mesh’s faces are triangles. |
| `MeshVertexColors` | mesh_id [, colors] | The colours at the vertices of a mesh; given as many colours, changes them, and given Null for none takes them off. |
| `MeshVertexCount` | object_id | How many corners a mesh has. |
| `MeshVertexFaces` | mesh_id, vertex | The numbers of the faces that share a vertex of a mesh. |
| `MeshVertexNormals` | mesh_id | The direction a mesh looks at each of its corners. |
| `MeshVertices` | object_id | The corners of a mesh. |
| `MeshVolume` | object_ids | The volume of closed meshes: how many were measured, their volume together, and how far off that may be. |
| `MeshVolumeCentroid` | object_id | The centre of the volume of a closed mesh. |
| `ProjectPointToMesh` | points, mesh_ids, direction | Points thrown onto meshes along a direction, both ways: all the places they strike. |
| `SplitDisjointMesh` | object_id [, delete_input] | Adds each separate piece of a mesh as a mesh of its own; with True, the mesh parted is deleted. |
| `UnifyMeshNormals` | object_id | Turns the faces of a mesh to look the same way round; answers with how many were turned. |

### Points and vectors (29)

| Method | What it is given | What it does |
|---|---|---|
| `IsVectorParallelTo` | vector1, vector2 | 1 when two vectors run the same way, -1 when they run opposite ways, 0 otherwise. |
| `IsVectorPerpendicularTo` | vector1, vector2 | True when two vectors are square to one another. |
| `IsVectorTiny` | vector | True for a vector too short to give a direction. |
| `IsVectorZero` | vector | True for the vector 0, 0, 0. |
| `PointAdd` | point1, point2 | The sum of two points (or a point moved by a vector). |
| `PointArrayBoundingBox` | points [, plane [, in_world_coords]] | The eight corners of the box that holds the points. |
| `PointArrayClosestPoint` | points, test_point | Which of the points is nearest the test point: its place in the array. |
| `PointArrayTransform` | points, xform | The points after a transformation. |
| `PointCompare` | point1, point2 [, tolerance] | True when two points are the same, within the tolerance. |
| `PointDivide` | point, divide | The point with each of its numbers divided. |
| `PointsAreCoplanar` | points [, tolerance] | True when the points lie in one plane. |
| `PointScale` | point, scale | The point with each of its numbers multiplied. |
| `PointSubtract` | point1, point2 | The first point less the second. |
| `PointTransform` | point, xform | The point after a transformation. |
| `VectorAdd` | vector1, vector2 | The sum of two vectors. |
| `VectorAngle` | vector1, vector2 | The angle between two vectors, in degrees. |
| `VectorCompare` | vector1, vector2 | -1, 0 or 1 as the first vector comes before, is the same as or comes after the second (by x, then y, then z). |
| `VectorCreate` | to_point, from_point | The vector from one point to another. |
| `VectorCrossProduct` | vector1, vector2 | The cross product of two vectors: square to both. |
| `VectorDivide` | vector, divide | The vector with each of its numbers divided. |
| `VectorDotProduct` | vector1, vector2 | The dot product of two vectors. |
| `VectorLength` | vector | How long the vector is. |
| `VectorMultiply` | vector1, vector2 | The dot product of two vectors (as VectorDotProduct). |
| `VectorReverse` | vector | The vector turned to point the other way. |
| `VectorRotate` | vector, angle_degrees, axis | The vector turned about an axis. |
| `VectorScale` | vector, scale | The vector made longer or shorter. |
| `VectorSubtract` | vector1, vector2 | The first vector less the second. |
| `VectorTransform` | vector, xform | The vector after a transformation (which moves no vector: only turns and scales it). |
| `VectorUnitize` | vector | The vector at length 1; Null for one of no length. |

### Planes (17)

| Method | What it is given | What it does |
|---|---|---|
| `DistanceToPlane` | plane, point | How far a point is from the plane: below it, less than 0. |
| `EvaluatePlane` | plane, parameter | The point of the plane at two numbers along its axes. |
| `IntersectPlanes` | plane1, plane2, plane3 | The point where three planes meet. |
| `MovePlane` | plane, origin | The plane with its origin moved. |
| `PlaneClosestPoint` | plane, point [, return_point] | The point of the plane nearest a point; or, with False, its two numbers in the plane. |
| `PlaneEquation` | plane | The four numbers A, B, C, D of the plane’s equation Ax + By + Cz + D = 0. |
| `PlaneFitFromPoints` | points | The plane that lies best through the points. |
| `PlaneFromFrame` | origin, x_axis, y_axis | A plane from an origin and two axes. |
| `PlaneFromNormal` | origin, normal [, xaxis] | A plane through a point, square to a direction. |
| `PlaneFromPoints` | origin, x, y | A plane through three points: the origin, one on its x axis, one on the side of its y axis. |
| `PlanePlaneIntersection` | plane1, plane2 | The line where two planes meet, as two points of it. |
| `PlaneSphereIntersection` | plane, sphere_plane, sphere_radius | Where a plane cuts a sphere: (0, point) where it only touches, (1, plane of the circle, radius) where it cuts. |
| `PlaneTransform` | plane, xform | The plane after a transformation. |
| `RotatePlane` | plane, angle_degrees, axis | The plane turned about an axis through its origin. |
| `WorldXYPlane` | - | The world’s plane of x and y. |
| `WorldYZPlane` | - | The world’s plane of y and z. |
| `WorldZXPlane` | - | The world’s plane of z and x. |

### Lines (10)

| Method | What it is given | What it does |
|---|---|---|
| `LineClosestPoint` | line, testpoint | The point of the line (run on without end) nearest a point. |
| `LineCylinderIntersection` | line, cylinder_plane, cylinder_height, cylinder_radius | The points where a line (run on without end) meets the wall of a cylinder standing on a plane. |
| `LineIsFartherThan` | line, distance, point_or_line | True when a line is farther than a distance from a point or another line. |
| `LineLineIntersection` | lineA, lineB | Where two lines (run on without end) come nearest: the point on each; Null for lines that run the same way. |
| `LineMaxDistanceTo` | line, point_or_line | The greatest distance from a line (between its ends) to a point or another line. |
| `LineMinDistanceTo` | line, point_or_line | The least distance from a line (between its ends) to a point or another line. |
| `LinePlane` | line | A plane that holds the line, with its origin at the line’s start and its x axis along it. |
| `LinePlaneIntersection` | line, plane | Where a line (run on without end) meets a plane. |
| `LineSphereIntersection` | line, sphere_center, sphere_radius | The points where a line (run on without end) meets a sphere: none, one or two. |
| `LineTransform` | line, xform | The line after a transformation. |

### Transformations (26)

| Method | What it is given | What it does |
|---|---|---|
| `IsXformIdentity` | xform | True for the transformation that changes nothing. |
| `IsXformSimilarity` | xform | True for a transformation that keeps shapes: it moves, turns, mirrors and scales evenly. |
| `IsXformZero` | xform | True for the transformation of all zeros. |
| `XformChangeBasis` | initial_plane, final_plane | The transformation that gives, for a point told in one plane’s numbers, its numbers in another’s. |
| `XformChangeBasis2` | x0, y0, z0, x1, y1, z1 | As XformChangeBasis, between two sets of three axes. |
| `XformCompare` | xform1, xform2 | -1, 0 or 1 as the first transformation comes before, is the same as or comes after the second. |
| `XformCPlaneToWorld` | point, plane | A point told in a plane’s numbers, as the world sees it. |
| `XformDeterminant` | xform | The determinant of a transformation: 0 for one that cannot be undone. |
| `XformDiagonal` | diagonal_value | A transformation with one number down its diagonal. |
| `XformIdentity` | - | The transformation that changes nothing. |
| `XformInverse` | xform | The transformation that undoes one; Null for one that cannot be undone. |
| `XformMirror` | mirror_plane_point, mirror_plane_normal | The transformation that mirrors in a plane. |
| `XformMultiply` | xform1, xform2 | Two transformations as one: the second is done first. |
| `XformPlanarProjection` | plane | The transformation that drops everything square onto a plane. |
| `XformRotation` | angle_degrees, axis, center_point | The transformation that turns by an angle about an axis through a point. |
| `XformRotation1` | initial_plane, final_plane | The transformation that carries one plane onto another. |
| `XformRotation2` | angle_degrees, rotation_axis, center_point | The transformation that turns by an angle about an axis through a point. |
| `XformRotation3` | start_direction, end_direction, center_point | The transformation that turns one direction onto another, about a point. |
| `XformRotation4` | x0, y0, z0, x1, y1, z1 | The transformation that turns one set of three axes onto another. |
| `XformScale` | scale [, point] | The transformation that scales, evenly or by three numbers, about a point (the origin without one). |
| `XformScreenToWorld` | point [, view [, screen_coordinates]] | The model point under a point of a view, given in pixels from the view’s upper left corner (or, with True, the screen’s): on the plane facing the eye just before the model. |
| `XformShear` | plane, x, y, z | The transformation that carries the plane’s three axes onto three vectors. |
| `XformTranslation` | vector | The transformation that moves by a vector. |
| `XformWorldToCPlane` | point, plane | A point of the world, told in a plane’s numbers. |
| `XformWorldToScreen` | point [, view [, screen_coordinates]] | Where a point of the model falls in the view worked in, in pixels from its top left; Null without a window. |
| `XformZero` | - | The transformation of all zeros. |

### Numbers (21)

| Method | What it is given | What it does |
|---|---|---|
| `ACos` | number | The angle whose cosine is a number, in radians. |
| `ACosH` | number | The inverse hyperbolic cosine. |
| `ASin` | number | The angle whose sine is a number, in radians. |
| `ASinH` | number | The inverse hyperbolic sine. |
| `ATan2` | y, x | The angle of the point x, y from the x axis, in radians. |
| `ATanH` | number | The inverse hyperbolic tangent. |
| `Ceil` | number | The least whole number not below a number. |
| `CosH` | number | The hyperbolic cosine. |
| `Floor` | number | The greatest whole number not above a number. |
| `Hypot` | x, y | The long side of a right triangle with the short sides x and y. |
| `Log10` | number | The logarithm to base 10. |
| `Max` | numbers | The greatest of an array of numbers. |
| `Mean` | numbers | The mean of an array of numbers. |
| `Median` | numbers | The middle one of an array of numbers. |
| `Min` | numbers | The least of an array of numbers. |
| `Pi` | - | The number π. |
| `SinH` | number | The hyperbolic sine. |
| `Sum` | numbers | The sum of an array of numbers. |
| `TanH` | number | The hyperbolic tangent. |
| `ToDegrees` | radians | An angle in radians, in degrees. |
| `ToRadians` | degrees | An angle in degrees, in radians. |

### Utilities (29)

| Method | What it is given | What it does |
|---|---|---|
| `Angle` | point1, point2 [, plane] | The angle of the line between two points: its angle in the plane from the x axis and its angle of rise, in degrees, and the three differences. The plane may also be True for the world’s, or False for the construction plane. |
| `Angle2` | line1, line2 | The angle between two lines, in degrees, and the angle that with it makes a full turn. |
| `ColorAdjustLuma` | rgb, luma [, scale] | A colour made lighter or darker: by thousandths of its lightness, or (with True) of what lightness it has left to gain or lose. |
| `ColorBlueValue` | rgb | The blue of a colour, 0 to 255. |
| `ColorGreenValue` | rgb | The green of a colour, 0 to 255. |
| `ColorHLSToRGB` | hls | A colour from hue, lightness and saturation, each 0 to 1. |
| `ColorRedValue` | rgb | The red of a colour, 0 to 255. |
| `ColorRGBToHLS` | rgb | A colour as hue, lightness and saturation, each 0 to 1. |
| `ContextIsGrasshopper` | - | False: a script run by RunScript is not inside a graph. |
| `ContextIsRhino` | - | True: scripts here are run as Rhino runs them. |
| `CreateColor` | color [, g [, b [, a]]] | A colour from red, green and blue, each 0 to 255. |
| `CreateInterval` | interval [, y] | A pair of numbers: a stretch from one to the other. |
| `CreatePlane` | plane_or_origin [, x_axis [, y_axis [, z_axis]]] | A plane from an origin and two axes, or from a plane. The z axis is square to the two, so one given for it is not looked at. |
| `CreatePoint` | point [, y [, z]] | A point from three numbers, or from a point. |
| `CreateVector` | vector [, y [, z]] | A vector from three numbers, or from a vector. |
| `CreateXform` | xform | A transformation from four rows of four numbers. |
| `CullDuplicateNumbers` | numbers [, tolerance] | The numbers with those equal to an earlier one taken out. |
| `CullDuplicatePoints` | points [, tolerance] | The points with those that fall on an earlier one taken out. |
| `CullDuplicateStrings` | strings [, ignore_case] | The texts with those equal to an earlier one taken out. |
| `Distance` | point1, point2 | The distance between two points; given an array of points as the second, the distance to each. |
| `JoinArrays` | array1, array2 | Two arrays as one, the second after the first. |
| `Polar` | point, angle_degrees, distance [, plane] | The point at an angle and distance from a point, in the plane. |
| `Pt2Str` | point [, precision] | A point as text, "x,y,z". |
| `SimplifyArray` | points | An array of points as one flat array of numbers. |
| `SortNumbers` | numbers [, ascending] | The numbers in order. |
| `SortPointList` | points [, tolerance] | The points put in the order of a walk: each followed by the nearest one not yet taken. |
| `SortPoints` | points [, ascending [, order]] | The points in order: by x, then y, then z (or another of the six orders, 0 to 5). |
| `SortStrings` | strings [, ascending [, ignore_case]] | The texts in order. |
| `Str2Pt` | point | A point from its text, "x,y,z". |

### Dimensions and their styles (39)

| Method | What it is given | What it does |
|---|---|---|
| `AddAlignedDimension` | start, end, point_on_line [, dimstyle] | Adds a dimension of the distance between two points, its line through a third. |
| `AddDimStyle` | [name] | Makes a new dimension style, like the one in use, and gives its name. |
| `AddLeader` | points [, plane [, text]] | Adds a leader: an arrow at the first point, a line through the others, and a text at the last (asked for when it is not given). |
| `AddLinearDimension` | plane, start, end, point_on_line | Adds a dimension along the x axis of a plane (or its y axis, when the point given for the line lies to the side). |
| `CurrentDimStyle` | [dimstyle] | The dimension style new dimensions and text take; given a style, makes it that one. |
| `DeleteDimStyle` | dimstyle | Takes a dimension style away; Null when a dimension or text still uses it, or it is the one in use. |
| `DimensionStyle` | object_id [, dimstyle] | The style a dimension is drawn by; given a style, changes it. |
| `DimensionText` | object_id | What a dimension says, as it is drawn. |
| `DimensionUserText` | object_id [, text] | The text given to a dimension in place of its number ("<>" stands for the number); given a text, changes it. |
| `DimensionValue` | object_id | What a dimension measures, as a number (angles in degrees). |
| `DimStyleAnglePrecision` | dimstyle [, value] | How many decimals angles are written to of a dimension style; given a value, changes it. |
| `DimStyleArrowSize` | dimstyle [, value] | How long the arrowheads are of a dimension style; given a value, changes it. |
| `DimStyleCount` | - | How many dimension styles there are. |
| `DimStyleExtension` | dimstyle [, value] | How far extension lines run past the dimension line of a dimension style; given a value, changes it. |
| `DimStyleFont` | dimstyle [, value] | The font of a dimension style; given a value, changes it. |
| `DimStyleLeaderArrowSize` | dimstyle [, value] | How long the arrowheads of leaders are of a dimension style; given a value, changes it. |
| `DimStyleLengthFactor` | dimstyle [, value] | What measured lengths are multiplied by before they are written of a dimension style; given a value, changes it. |
| `DimStyleLinearPrecision` | dimstyle [, value] | How many decimals lengths are written to of a dimension style; given a value, changes it. |
| `DimStyleNames` | [sort] | The names of the dimension styles. |
| `DimStyleNumberFormat` | dimstyle [, value] | How lengths are written (0 as decimals, 1 as fractions, 2 in feet and inches) of a dimension style; given a value, changes it. |
| `DimStyleOffset` | dimstyle [, value] | How far extension lines keep off what is measured of a dimension style; given a value, changes it. |
| `DimStylePrefix` | dimstyle [, value] | What stands before the number of a dimension style; given a value, changes it. |
| `DimStyleScale` | dimstyle [, value] | By how much everything is drawn larger of a dimension style; given a value, changes it. |
| `DimStyleSuffix` | dimstyle [, value] | What stands after the number of a dimension style; given a value, changes it. |
| `DimStyleTextAlignment` | dimstyle [, value] | Where the text stands (0 or 1 level, 2 above the dimension line, 3 in it) of a dimension style; given a value, changes it. |
| `DimStyleTextGap` | dimstyle [, value] | How far the text keeps off the dimension line of a dimension style; given a value, changes it. |
| `DimStyleTextHeight` | dimstyle [, value] | How high the letters are of a dimension style; given a value, changes it. |
| `IsAlignedDimension` | object_id | True for a dimension of the distance between two points along the line between them. |
| `IsAngularDimension` | object_id | True for a dimension of an angle. |
| `IsDiameterDimension` | object_id | True for a dimension of a diameter. |
| `IsDimension` | object_id | True for a dimension of any kind (leaders are not dimensions). |
| `IsDimStyle` | dimstyle | True when there is a dimension style of that name. |
| `IsDimStyleReference` | dimstyle | False: lent models lend their objects, not their styles. |
| `IsLeader` | object_id | True for a leader. |
| `IsLinearDimension` | object_id | True for a dimension along the x or y axis of a plane. |
| `IsOrdinateDimension` | object_id | True for an ordinate dimension. |
| `IsRadialDimension` | object_id | True for a dimension of a radius. |
| `LeaderText` | object_id [, text] | What a leader says; given a text, changes it. |
| `RenameDimStyle` | dimstyle, name | Gives a dimension style another name. |

### Hatches (16)

| Method | What it is given | What it does |
|---|---|---|
| `AddHatch` | curve_id [, pattern [, scale [, rotation]]] | Fills a closed flat curve with a pattern: how large the pattern is drawn, and how many degrees it is turned. |
| `AddHatches` | curve_ids [, pattern [, scale [, rotation [, tolerance]]]] | Fills closed flat curves with a pattern. A curve inside another is a hole in it. |
| `AddHatchPatterns` | file_name [, replace] | Reads hatch patterns from a pattern file (.pat). The file is asked for: a script cannot reach files by itself. Those whose names are taken are left out unless told to replace them. Gives the names read. |
| `CurrentHatchPattern` | [pattern] | The pattern hatches take when none is named; given a pattern, makes it that one. |
| `ExplodeHatch` | hatch_id [, delete] | What a hatch is drawn with, as objects: its lines, or a flat surface where it is filled all over; with True the hatch goes. |
| `HatchPattern` | hatch_id [, pattern] | The pattern of a hatch; given a pattern, changes it. |
| `HatchPatternCount` | - | How many hatch patterns there are. |
| `HatchPatternDescription` | pattern | What a hatch pattern is said to be. |
| `HatchPatternFillType` | pattern | 0 for a pattern that fills all over, 1 for one of lines. |
| `HatchPatternNames` | - | The names of the hatch patterns. |
| `HatchRotation` | hatch_id [, rotation] | How many degrees the pattern of a hatch is turned; given an angle, changes it. |
| `HatchScale` | hatch_id [, scale] | How large the pattern of a hatch is drawn; given a scale, changes it. |
| `IsHatch` | object_id | True for a hatch. |
| `IsHatchPattern` | name | True when there is a hatch pattern of that name. |
| `IsHatchPatternCurrent` | pattern | True for the pattern hatches take when none is named. |
| `IsHatchPatternReference` | pattern | False: lent models lend their objects, not their patterns. |

### Blocks (25)

| Method | What it is given | What it does |
|---|---|---|
| `AddBlock` | object_ids, base_point [, name [, delete]] | Makes a block of objects, and gives its name. With True the objects themselves go. |
| `BlockContainerCount` | block | How many blocks have a block inside them. |
| `BlockContainers` | block | The names of the blocks that have a block inside them. |
| `BlockCount` | - | How many blocks there are. |
| `BlockDescription` | block [, description] | What is written about a block; given a text, writes it. |
| `BlockInstanceCount` | block [, where] | How many instances of a block there are: 0 in the model, 1 also inside other blocks, 2 only inside them. |
| `BlockInstanceInsertPoint` | object_id | The point an instance stands at. |
| `BlockInstanceName` | object_id | The name of the block an instance is of. |
| `BlockInstances` | block [, where] | The ids of the instances of a block: 0 those that stand in the model, 1 also those inside other blocks, 2 only those. |
| `BlockInstanceXform` | object_id | Where an instance stands, as the transformation that takes the block there from the world’s origin. |
| `BlockNames` | [sort] | The names of the blocks. |
| `BlockObjectCount` | block | How many objects a block is made of. |
| `BlockObjects` | block | The ids of the objects a block is made of. |
| `BlockPath` | block | The name of the file a block was read from. |
| `BlockStatus` | block | 0 for a block read from a file (whether that has changed since cannot be seen from here), −3 for one that was not. |
| `DeleteBlock` | block | Takes a block away, with every instance of it. False when another block is made with it. |
| `ExplodeBlockInstance` | object_id [, nested] | Takes an instance apart into the objects of its block, and with True those of the blocks inside it too. The instance goes. |
| `InsertBlock` | block, point [, scale [, angle [, axis]]] | Places a block: at a point, made larger by a number (or by three), and turned by degrees about an axis. |
| `InsertBlock2` | block, xform | Places a block by a transformation of it from its base point at the world’s origin. |
| `IsBlock` | block | True when there is a block of that name. |
| `IsBlockEmbedded` | block | True for a block read from a file (Insert, BlockManager), which can be read from it again. |
| `IsBlockInstance` | object_id | True for an instance of a block. |
| `IsBlockInUse` | block [, where] | True when a block has instances: 0 in the model, 1 also inside other blocks, 2 only inside them. |
| `IsBlockReference` | block | False: lent models lend their objects, not their blocks. |
| `RenameBlock` | block, name | Gives a block another name. |

### Lights (24)

| Method | What it is given | What it does |
|---|---|---|
| `AddDirectionalLight` | start, end | Adds a light that shines the same way everywhere, as the sun does: from one point towards another. |
| `AddLinearLight` | start, end [, radius] | Adds a light in the shape of a tube between two points. |
| `AddPointLight` | point | Adds a light that shines all round. |
| `AddRectangularLight` | origin, width_point, height_point | Adds a light in the shape of a rectangle, by a corner and the ends of the two sides from it. |
| `AddSpotLight` | origin, radius, apex | Adds a spotlight standing at the apex and shining at the origin, with a circle of light of that radius there. |
| `EnableLight` | object_id [, on] | Whether a light is on; given True or False, switches it. |
| `IsDirectionalLight` | object_id | True for a light that shines the same way everywhere. |
| `IsLight` | object_id | True for a light. |
| `IsLightEnabled` | object_id | True for a light that is on. |
| `IsLightReference` | object_id | True for a light lent from another model (Worksession). |
| `IsLinearLight` | object_id | True for a light in the shape of a tube. |
| `IsPointLight` | object_id | True for a light that shines all round. |
| `IsRectangularLight` | object_id | True for a light in the shape of a rectangle. |
| `IsSpotLight` | object_id | True for a spotlight. |
| `LightColor` | object_id [, color] | The colour of a light; given a colour, changes it. |
| `LightCount` | - | How many lights there are. |
| `LightDirection` | object_id [, direction] | The way a light shines, as a vector; given one, turns it that way. |
| `LightLocation` | object_id [, point] | Where a light stands; given a point, moves it there, still shining the same way. |
| `LightName` | object_id [, name] | What a light is called; given a name, renames it. |
| `LightObjects` | - | The ids of the lights. |
| `RectangularLightPlane` | object_id | The plane of a light in the shape of a rectangle (at its corner, x along the width, y along the height, z the way it shines), its width and its height. |
| `SpotLightHardness` | object_id [, value] | How sharp the rim of the circle of light of a spotlight, 0 to 1; given a value, changes it. |
| `SpotLightRadius` | object_id [, radius] | The radius of the circle of light a spotlight throws where it points; given a radius, changes it. |
| `SpotLightShadowIntensity` | object_id [, value] | How dark the shadows of a spotlight, 0 to 1; given a value, changes it. |

### Materials (16)

| Method | What it is given | What it does |
|---|---|---|
| `AddMaterialToLayer` | layer | Gives a layer a material of its own when it has none, and answers with its number among the model’s materials. |
| `AddMaterialToObject` | object_id | Gives an object a material of its own when it has none, and answers with its number among the model’s materials. |
| `CopyMaterial` | from, to | Makes one material like another; each keeps its name. |
| `IsMaterialDefault` | material_index | True for a material that is as a new one is. |
| `IsMaterialReference` | material_index | False: lent models lend their objects, not their materials. |
| `MatchMaterial` | from, objects | Gives the material of an object (or the one of a number) to other objects, and answers with how many. |
| `MaterialBump` | material_index [, picture] | The picture used as the bumps of a material, by the name the model keeps it under (ImportTexture brings one in); given a name, changes it, and given "" takes it off. |
| `MaterialColor` | material_index [, color] | The colour of a material; given a colour, changes it. |
| `MaterialEnvironmentMap` | material_index [, picture] | The picture used as the surroundings mirrored of a material, by the name the model keeps it under (ImportTexture brings one in); given a name, changes it, and given "" takes it off. |
| `MaterialName` | material_index [, name] | What a material is called; given a name, renames it. |
| `MaterialReflectiveColor` | material_index [, color] | The colour a material reflects in: its own where it is metal, else white, or the one it was given; given a colour, changes it. |
| `MaterialShine` | material_index [, shine] | How glossy a material is, from 0 (matt) to 255; given a number, changes it. |
| `MaterialTexture` | material_index [, picture] | The picture used as the colour of a material, by the name the model keeps it under (ImportTexture brings one in); given a name, changes it, and given "" takes it off. |
| `MaterialTransparency` | material_index [, transparency] | How clear a material is, from 0 (solid) to 1; given a number, changes it. |
| `MaterialTransparencyMap` | material_index [, picture] | The picture used as the clearness of a material, by the name the model keeps it under (ImportTexture brings one in); given a name, changes it, and given "" takes it off. |
| `ResetMaterial` | material_index | Makes a material as a new one is; it keeps its name. |

### Curves on and through things (10)

| Method | What it is given | What it does |
|---|---|---|
| `AddInterpCrvOnSrf` | surface_id, points | Adds a smooth curve that lies on a surface and passes through points on it. |
| `AddInterpCrvOnSrfUV` | surface_id, parameters | Adds a smooth curve that lies on a surface and passes through the points of it at pairs of parameters. |
| `CurveBrepIntersect` | curve_id, brep_id [, tolerance] | Adds what a curve and a surface or polysurface have in common, as trimmed: points where it goes through, curves where it lies on it. |
| `CurveMeshIntersection` | curve_id, mesh_id [, return_faces] | The points where a curve goes through a mesh; with True each with the number of the face. |
| `CurveSurfaceIntersection` | curve_id, surface_id [, tolerance [, angle_tolerance]] | Where a curve meets a surface, trimmed or not (the whole of it counts). For each place: 1 for a point or 2 for a stretch along the surface, its first and last point on the curve, the same on the surface, the first and last parameter on the curve, and the u and v of both ends. |
| `OffsetCurveOnSurface` | curve_id, surface_id, distance | Adds a copy of a curve that lies on a surface, so far to one side along the surface (less than nought for the other side). |
| `ProjectCurveToMesh` | curve_ids, mesh_ids, direction | Adds curves thrown onto meshes along a direction: polylines that follow the faces. |
| `ProjectCurveToSurface` | curve_ids, surface_ids, direction | Adds curves thrown onto surfaces and polysurfaces along a direction. |
| `PullCurveToMesh` | mesh_id, curve_id | Adds the curve pulled onto a mesh: a polyline through the points of the mesh nearest the curve’s. |
| `ShortPath` | surface_id, start, end | Adds the shortest curve on a surface between two points of it. |

### Surfaces: what they are and where they meet (33)

| Method | What it is given | What it does |
|---|---|---|
| `AddCutPlane` | object_ids, start, end [, normal] | Adds a flat surface through objects, standing on a line: square to the construction plane, or along a direction given. |
| `AddPatch` | object_ids, spans_or_surface [, tolerance [, trim [, point_spacing [, flexibility [, surface_pull [, fix_edges]]]]]] | Adds a surface fitted through curves, points, clouds and the points of meshes, cut off at the curves that go round it unless False is given for trim. The second is the spans each way (one number, or those of u and v), or a surface of about the right shape to set out from. How closely the curves are sampled and how stiff the surface is are the kernel’s own choice: the last four change nothing. |
| `AddRailRevSrf` | profile, rail, axis [, scale_height] | Adds a surface made by turning a profile about an axis (an array of two points) while its end follows a rail curve. |
| `AddSrfContourCrvs` | object_id, points_or_plane [, interval] | Adds the curves where a surface or polysurface is cut by planes: by one plane, or by planes square to the line between two points, an interval apart. |
| `ChangeSurfaceDegree` | surface_id, degree | Changes the degree of a surface, given as one number or as those of u and v: raising it keeps the shape exactly, lowering it refits. |
| `DuplicateEdgeCurves` | object_id [, select] | Adds the edges of a surface or polysurface as curves. |
| `ExtractSurface` | object_id, faces [, copy] | Takes faces of a polysurface out of it, by their numbers; with True, copies of them. |
| `ExtrudeSurface` | surface_id, curve_id [, cap] | Adds the solid a surface sweeps when it is moved along a curve; with False only its sides (for a straight curve). |
| `FilletSurfaces` | surface_0, surface_1, radius [, parameters_0 [, parameters_1]] | Adds the rounding of a radius between two surfaces that meet or cross; the surfaces stay as they are. The parameters say on which part of each it lies. |
| `InsertSurfaceKnot` | surface_id, parameters, v_direction [, symmetrical] | Adds a knot to a surface at a pair of parameters, in u (False) or v (True); its shape stays exactly as it is. With True for the last, another as far from the other end. |
| `IntersectBreps` | brep_0, brep_1 [, tolerance] | Adds the curves and points where two surfaces or polysurfaces meet, as they are trimmed. |
| `IntersectSpheres` | plane_0, radius_0, plane_1, radius_1 | Where two balls meet: 0 and a point, 1 and the plane of a circle with its radius, or 2 when they are the same ball. |
| `IsCone` | object_id | True for a surface that is a piece of a cone, whatever it was made with. |
| `IsCylinder` | object_id | True for a surface that is a piece of a cylinder, whatever it was made with. |
| `IsPlaneSurface` | object_id | True for a surface that is a piece of a plane, whatever it was made with. |
| `IsSphere` | object_id | True for a surface that is a piece of a ball, whatever it was made with. |
| `IsSurfacePeriodic` | surface_id, direction | True for a surface that closes on itself smoothly in u (0) or v (1). |
| `IsTorus` | object_id | True for a surface that is a piece of a ring, whatever it was made with. |
| `MakeSurfacePeriodic` | surface_id, direction [, delete] | Makes a surface close on itself smoothly in u (0) or v (1); its shape changes near the seam. With True it takes the place of the surface it was made from. |
| `RemoveSurfaceKnot` | surface_id, parameters, v_direction | Takes out the knot nearest a pair of parameters, in u (False) or v (True), and refits the surface; its shape changes a little. |
| `ShrinkTrimmedSurface` | object_id [, copy] | Cuts the surfaces under trimmed faces down to what the faces use. True when it did, or with True for the copy its id. |
| `SplitBrep` | brep_id, cutter_id [, delete] | Cuts a surface or polysurface with another and adds the pieces; with True the one cut goes. |
| `SurfaceAreaMoments` | surface_id | The area moments of a surface or polysurface: the first moments, the second moments, the products, the moments of inertia about the world’s axes and their radii of gyration, and both again about axes through the centre; after each how far it may be off. |
| `SurfaceCone` | surface_id | The cone a surface is a piece of: the plane at its apex (its z runs down the middle), its height, and the radius of its foot. |
| `SurfaceCylinder` | surface_id | The cylinder a surface is a piece of: the plane of its foot, its height and its radius. |
| `SurfaceEditPoints` | surface_id [, return_parameters [, return_all]] | The edit points of a surface: those on it that go with its control points. With True, their parameters. |
| `SurfaceEvaluate` | surface_id, parameters, order | The point of a surface at a pair of parameters and its derivatives there up to an order: S, Su, Sv, Suu, Suv, Svv and so on. |
| `SurfaceIsocurveDensity` | surface_id [, density] | How many isocurves a surface is drawn with between its edges (−1 none, 0 only the edges); given a number, changes it. |
| `SurfaceSphere` | surface_id | The ball a surface is a piece of: the plane through its middle, and its radius. |
| `SurfaceTorus` | surface_id | The ring a surface is a piece of: its plane, the radius of the ring and that of its tube. |
| `SurfaceVolumeMoments` | surface_id | The volume moments of a solid, listed as SurfaceAreaMoments lists those of an area. |
| `TrimBrep` | object_id, cutter [, tolerance] | Cuts a surface or polysurface with another (or a plane) and keeps what lies behind the cutter: inside a solid, or on the side a surface looks away from. |
| `UnrollSurface` | surface_id [, explode [, following [, absolute_tolerance [, relative_tolerance]]]] | Adds a surface or polysurface laid out flat, its faces joined along their folds unless the second is True. Given curves and points that lie on it, these are laid out too, and the answer is two arrays: the sheets, and what followed. |

### Control points as grips (15)

| Method | What it is given | What it does |
|---|---|---|
| `EnableObjectGrips` | object_id [, on] | Shows the control points of an object, or with False hides them. |
| `GetObjectGrip` | [message [, preselect [, select]]] | Asks for a control point that is shown, by a click on it: the id of its object, its number, and where it is. |
| `GetObjectGrips` | [message [, preselect [, select]]] | Asks for control points that are shown, by clicks on them until Enter: for each the id of its object, its number, and where it is. |
| `NextObjectGrip` | object_id, index [, direction [, on]] | The number of the control point after one: along a curve, or along a surface’s u (0) or v (1). |
| `ObjectGripCount` | object_id | How many control points an object has. |
| `ObjectGripLocation` | object_id, index [, point] | Where a control point is; given a point, moves it there, and the shape with it. |
| `ObjectGripLocations` | object_id [, points] | Where the control points of an object are; given as many points, moves them there. |
| `ObjectGripsOn` | object_id | True while the control points of an object are shown. |
| `ObjectGripsSelected` | object_id | True when a control point of an object is selected. |
| `PrevObjectGrip` | object_id, index [, direction [, on]] | The number of the control point before one: along a curve, or along a surface’s u (0) or v (1). |
| `SelectedObjectGrips` | object_id | The numbers of the control points of an object that are selected. |
| `SelectObjectGrip` | object_id, index | Selects one control point of an object; False when they are not shown. |
| `SelectObjectGrips` | object_id | Selects all the control points of an object, and answers with how many; Null when they are not shown. |
| `UnselectObjectGrip` | object_id, index | Unselects one control point of an object. |
| `UnselectObjectGrips` | object_id | Unselects the control points of an object, and answers with how many were selected. |

### Toolbars (15)

| Method | What it is given | What it does |
|---|---|---|
| `CloseToolbarCollection` | name [, prompt] | Takes the toolbars of a file away again. The window’s own stay. |
| `HideToolbar` | name, toolbar_group | Hides a toolbar. |
| `IsToolbar` | name, toolbar [, group] | True when a collection has a toolbar of that name. |
| `IsToolbarCollection` | file | The name of the collection a toolbar file was read as; Null when it is not open. |
| `IsToolbarDocked` | name, toolbar_group | True for a toolbar that stands at the top or left of the window, or in its menus. |
| `IsToolbarVisible` | name, toolbar_group | True for a toolbar that shows. |
| `OpenToolbarCollection` | file | Reads a toolbar file of Rhino’s (.rui) as a collection, and answers with its name. The file is asked for, unless it is in a folder the person has chosen. |
| `SaveToolbarCollection` | name | Writes a collection as a toolbar file (.rui). |
| `SaveToolbarCollectionAs` | name, file | Writes a collection as a toolbar file (.rui) of another name. |
| `ShowToolbar` | name, toolbar_group | Shows a toolbar that is hidden, at the top of the window. |
| `ToolbarCollectionCount` | - | How many collections of toolbars are open: the window’s own, and one for each toolbar file read. |
| `ToolbarCollectionNames` | - | The names of the collections of toolbars. |
| `ToolbarCollectionPath` | name | The name of the file a collection was read from; Null for the window’s own. |
| `ToolbarCount` | name [, groups] | How many toolbars a collection has. Toolbars stand by themselves here, so its groups are the same. |
| `ToolbarNames` | name [, groups] | The names of the toolbars of a collection. |

### Texts, files and numbers (2)

| Method | What it is given | What it does |
|---|---|---|
| `ClipboardText` | [text] | The text on the clipboard; given one, puts it there. |
| `GetSettings` | filename [, section [, entry]] | Reads a file of settings (.ini): the names of its sections, those of the entries of one, or what one entry says. The file is one Rhino.OpenFileName was given, or one in a folder the person has chosen. |

### Layouts (7)

| Method | What it is given | What it does |
|---|---|---|
| `AddDetail` | layout_id, corner1, corner2 [, title [, projection]] | Adds a view of the model to a sheet, between two corners in millimetres from its lower left: from the top (1), bottom (2), left (3), right (4), front (5), back (6), or in perspective (7), at a scale that fits. Answers with its id. |
| `AddLayout` | [title [, size]] | Adds a sheet of paper for drawings, with nothing on it: its width and height in millimetres (A3 on its side, without them). Answers with its id. |
| `CurrentDetail` | layout [, detail [, return_name]] | The detail of a sheet that commands work on, by title (or id, with False for the last): the sheet’s own name when none is chosen; given one, chooses it. |
| `DetailLock` | detail_id [, lock] | Whether the look of a detail (its side, its scale, its part of the model) is kept from being changed; given True or False, changes it. |
| `DetailScale` | detail_id [, model_length, page_length] | How long one unit of the model is on the sheet, in millimetres; given a length in the model and the one it is to have on paper, sets the scale. |
| `IsDetail` | layout, detail | True when a sheet has a detail of that id or title. |
| `IsLayout` | layout | True for a sheet, False for a view of the model; Null for what is neither. |

## Methods of Rhino's list that are not here

3 of the 899 names. A script that calls one stops at that line with "Rhino.… is not among the RhinoScript methods that NURBS Studio has" (or goes on, under `On Error Resume Next`).

| Rhino's group | Here | Not here |
|---|---|---|
| Application | 58 of 61 | `DisplayOleAlerts` `GetPlugInObject` `WindowHandle` |
| Blocks | 25 of 25 | - |
| Curves | 119 of 119 | - |
| Dimensions | 39 of 39 | - |
| Document | 30 of 30 | - |
| Geometry | 35 of 35 | - |
| Groups | 17 of 17 | - |
| Hatches | 16 of 16 | - |
| Layers | 34 of 34 | - |
| Lights | 24 of 24 | - |
| Lines | 10 of 10 | - |
| Linetypes | 4 of 4 | - |
| Materials | 16 of 16 | - |
| Meshes | 45 of 45 | - |
| Object grips | 15 of 15 | - |
| Objects | 60 of 60 | - |
| Planes | 18 of 18 | - |
| Points and vectors | 33 of 33 | - |
| Selection | 25 of 25 | - |
| Surfaces and polysurfaces | 100 of 100 | - |
| Toolbars | 15 of 15 | - |
| Transformations | 25 of 25 | - |
| User data | 12 of 12 | - |
| User interface | 38 of 38 | - |
| Utilities | 27 of 27 | - |
| Views | 56 of 56 | - |

The list is that of rhinoscriptsyntax, the Python twin of RhinoScript that McNeel publishes: the same methods under the same names (`docs/rhinoscript-methods.txt` holds the names; `node scripts/script-coverage.mjs --missing` counts them again).

35 methods here are not in that list. 34 are methods RhinoScript has that the Python list leaves out, mostly because Python has its own for numbers, lists and files: `ACos` `ACosH` `AddInterpCurveEx` `ASin` `ASinH` `ATan2` `ATanH` `Ceil` `CosH` `CullDuplicateStrings` `Floor` `Hypot` `InsertSurfaceKnot` `IntegerBox` `JoinArrays` `Log10` `Max` `Mean` `Median` `Min` `Pi` `Print` `Pt2Str` `ReadTextFile` `SinH` `SortNumbers` `SortStrings` `Sum` `TanH` `ToDegrees` `ToRadians` `UnselectedObjects` `WriteTextFile` `XformRotation`. One is NURBS Studio's own: `FlipMesh`.

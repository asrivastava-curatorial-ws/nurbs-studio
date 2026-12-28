# The API

Another program can drive NURBS Studio over HTTP: a script in any language, a web page of your own on the same computer, a test, a button on the wall. It can do all that can be typed, and read the model back.

The program listens only on this computer (`127.0.0.1`), and only when it is told to. Every request must carry a token.

## Starting it

With a window, so that you see what happens: type `ApiServer On` in the command line. It says where it listens and the token:

```
Listening at http://127.0.0.1:8765 for programs on this computer only.
Token: 5f2c…  (sent with every request as "Authorization: Bearer 5f2c…")
```

`ApiServer Off` ends it, `ApiServer Status` says it again.

From a terminal, with or without a window:

```bash
nurbs-studio serve --headless --token my-secret --open plate.3dm
```

`--port N` chooses the port (0 lets the computer choose); `--json` says the address and the token as one JSON object, for the program that started it. (On Linux without a display: `xvfb-run -a nurbs-studio serve --headless`.)

## Talking to it

```bash
T="Authorization: Bearer my-secret"
curl -H "$T" http://127.0.0.1:8765/v1
curl -H "$T" -d '{"lines": ["Box 0,0,0 40,26,0 14", "FilletEdge all 2"]}' http://127.0.0.1:8765/v1/run
curl -H "$T" http://127.0.0.1:8765/v1/export/stl -o plate.stl
curl -H "$T" -X POST http://127.0.0.1:8765/v1/render -d '{"width": 1280, "height": 720}' -o plate.png
```

`/v1/run` answers with what was said, which objects were made, how many there are now, and which files the commands saved. If a line failed, the status is 422 and `error` says why; the lines before it have been done.

From Python:

```python
import json, urllib.request

def studio(method, path, body=None):
    request = urllib.request.Request("http://127.0.0.1:8765/v1" + path, method=method,
                                     data=None if body is None else json.dumps(body).encode(),
                                     headers={"Authorization": "Bearer my-secret", "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(request))

done = studio("POST", "/run", {"lines": ["Sphere 0,0,0 12"]})
for thing in studio("GET", "/objects?kind=brep"):
    print(thing["name"], thing["volume"])
```

## Everything there is

<!-- routes -->
| Request | Does |
|---|---|
| `GET /v1` | What is listening: the program, its version, and these routes. |
| `GET /v1/commands` | Every command with its group, other names and what it does. ?find=text keeps those that match. |
| `GET /v1/components` | Every graph component with its inputs and outputs. |
| `POST /v1/run` | Runs command lines as the command line does. Body: {"lines": ["Box 0,0,0 10,10,0 5"]}, {"line": "…"}, or the lines as plain text. Answers with what was said, made and saved; status 422 when a line failed. |
| `POST /v1/python` | Runs a Python script (rhinoscriptsyntax, Rhino.Geometry, scriptcontext) on the model. Body: the script as text, with ?answers=… for what it asks; or {"code": "…", "answers": "…"}. |
| `POST /v1/rhinoscript` | Runs a RhinoScript (Rhino’s VBScript dialect: Call Rhino.AddLine(arrStart, arrEnd)). Body: the script as text, with ?answers=… for what it asks; or {"code": "…", "answers": "…"}. |
| `GET /v1/model` | The whole model as NURBS Studio keeps it (.nurbs.json). |
| `PUT /v1/model` | Opens the file in the body in place of the model. ?name=part.step tells its format (any the app opens); ?merge=1 adds it to the model instead. |
| `DELETE /v1/model` | Starts an empty model. |
| `GET /v1/objects` | The objects: id, kind, name, layer and bounds. ?kind= ?layer= ?name= ?selected=1 keep some. |
| `GET /v1/objects/{id}` | One object in full, with its geometry. |
| `DELETE /v1/objects/{id}` | Deletes one object. |
| `GET /v1/selection` | The ids of the objects picked. |
| `PUT /v1/selection` | Picks objects. Body: {"ids": ["…"]}. |
| `GET /v1/export/{format}` | The model written in a format: nurbs.json 3dm step igs stl 3mf obj ply glb xyz dxf svg. ?ids=a,b or ?selected=1 writes only some objects. |
| `GET /v1/layers` | The layers. |
| `GET /v1/layouts` | The layouts (sheets to print). |
| `GET /v1/layouts/pdf` | The layouts drawn as one PDF; ?name=Sheet 1 for one of them. |
| `GET /v1/layouts/svg` | One layout drawn as SVG: ?name=Sheet 1. |
| `POST /v1/render` | A ray-traced picture (PNG) of the active view. Body (optional): {"width": 1280, "height": 720, "samples": 64}. |
| `POST /v1/render/film` | The animation ray-traced as a film (MP4). Body (optional): {"fps": 24}. |
| `GET /v1/render/kit` | The scene and a Blender script as a zip, to render elsewhere. |
| `GET /v1/picture` | A picture (PNG) of the active view as the window shows it: ?width=1280&height=720. Needs the window. |
| `GET /v1/view` | The active view: its name, its eye and how it is displayed. |
| `GET /v1/graph` | The graph (components and wires). |
| `PUT /v1/graph` | Replaces the graph. Body: {"nodes": […], "edges": […]}, or a Grasshopper file with ?name=x.ghx. |
| `POST /v1/graph/evolve` | Starts the graph's evolutionary solver and leaves the sliders where it found the best. Body (optional): {"solver": "its id or name"}, needed when there are several. |
| `POST /v1/graph/play` | Works the graph out and adds what it makes to the model. Body (optional): {"set": {"node id or name": value}} changes sliders, toggles and panels first; "evolve": "id or name" (or true for the only one) then starts that evolutionary solver. |
| `POST /v1/files` | Hands in a file for the next command that asks for one (Picture, Worksession Attach, Open…): ?name=photo.png, the file as the body. |
| `GET /v1/files` | The files that commands saved and nobody has collected yet. |
| `GET /v1/files/{id}` | Collects one of them: its bytes, once. |
| `GET /v1/plugins` | The plugins added. |
| `POST /v1/plugins` | Adds a plugin: ?name=star-maker.js, its JavaScript as the body; or one made for Rhino or Grasshopper: ?name=Tools.gha (or .rhp, .yak, .zip), the file as the body. |
| `DELETE /v1/plugins/{id}` | Removes a plugin. |
| `POST /v1/undo` | Takes back the last step. |
| `POST /v1/redo` | Does again the step taken back. |
| `GET /v1/log` | What the command line has said: ?last=50 lines. |
<!-- /routes -->

## Notes

- Requests are done one after another. A long one holds up those behind it, not the window.
- Files that commands save by themselves (an `Export`, a `Print`) are kept until they are collected from `/v1/files/{id}`. Files that a command would ask for are handed in beforehand with `POST /v1/files`.
- Anyone who has the token can change the model that is open. The program never opens or writes a file of your computer because a request says so: files go in and out in the requests themselves.
- `POST /v1/quit` ends a program that was started with `serve`; a window you opened yourself stays.

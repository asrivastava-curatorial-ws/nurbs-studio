# Pictures and films

There are two ways to a picture of the model. **Rendered** is a way for a view to draw it, at once, with materials, lamps and shadows. **Render** traces rays with Cycles, the engine of Blender: slower, and right in reflections, glass and soft light. The desktop app has Cycles inside; nothing else needs installing.

![The Rendered view of the pair of gears](images/rendered-view.png)

The **Rendered** view shows the background, the sun and the floor that are set for **Render**, so it is also the place to try them out before a picture is traced.

## Materials

`Material` gives objects a colour, how much of metal they have and how rough they are. The panel **Properties** has the same, with a glow and a clearness (for glass). A layer can have a material, which objects on it wear when they have none of their own.

| | Metal | Rough |
|---|---|---|
| Printed plastic | 0 | 0.5 |
| Polished plastic | 0 | 0.15 |
| Brushed steel | 1 | 0.4 |
| Brass, polished | 1 | 0.15 |
| Wood, paper | 0 | 0.8 |

`Materials` keeps materials by name: change one, and everything that wears it changes. `MatchProperties` hands a look from one object to others.

### Pictures on objects

1. `Textures Add` brings a picture into the model; it is saved with it.
2. The panel **Properties > Pictures on it** (or `MaterialPictures`) lays it on as colour, as bumps, as clearness, or as surroundings to be mirrored.
3. `ApplyPlanarMapping`, `ApplyBoxMapping`, `ApplyCylindricalMapping` and `ApplySphericalMapping` say how the picture lies: thrown flat, from six sides, round like a label, or like a globe.
4. For a mesh of any shape, `Unwrap` cuts it open along edges you pick and lays it flat; `UVEditor` shows where each face falls on the picture.

![The texture editor](images/uv-editor.png)

## Light

- `Sun` sets where the sun stands, or takes it from a date, a time and a place on the Earth.
- `PointLight`, `Spotlight`, `DirectionalLight`, `RectangularLight` and `LinearLight` are lamps in the model. `Lights` lists them, switches them and changes how strong they are.
- `GroundPlane` puts a floor under the model to catch its shadow.

## Render

![The render window](images/render-dialog.png)

`Render` opens the window for a picture of the view worked in last: the size, the quality (more samples, less grain), the sun, the background, the light from all round, and what is drawn besides the shapes. A picture of 1920 × 1080 takes from half a minute to many minutes, by the computer and what is in the scene. **Stop** ends it.

- In **Blender’s place** you can name a Blender of your own instead, with its own version of Cycles.
- **Save a render kit** writes the scene and a script for Blender, to render on another computer. In a browser this is the only way.
- `RenderPreview` saves the view as **Rendered** shows it, at once.
- From a terminal: `nurbs-studio run --open exhibit.nurbs.json --render picture.png`.

## Films

| Command | Moves |
|---|---|
| `SetTurntableAnimation` | the eye once round the model |
| `SetPathAnimation`, `SetFlythroughAnimation` | the eye along a curve |
| `SetOneDaySunAnimation` | the sun through a day |

`PlayAnimation` shows it in the view. `RecordAnimation` saves it: as pictures, one to a frame; as one moving picture for a web page; as a film, each frame traced; or as a kit for Blender.

## For a museum label

Three settings that work for most exhibits: a floor, a background of one light grey, the sun 35° up from the left. Give each part its own colour, and `Snapshots` keeps the view, the layers and the light under a name, so that the same picture can be made again when the model has changed.

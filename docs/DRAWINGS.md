# Drawings on paper

A drawing for the workshop has three parts: views of the model on a sheet, dimensions, and lines of the right thickness.

## Dimensions and notes

![Dimensions, a leader and a hatch](images/drafting.png)

| Command | Draws |
|---|---|
| `Dim` | a dimension across, or up and down, as you pull its line |
| `DimAligned`, `DimRotated` | a dimension along two points, or at an angle |
| `DimRadius`, `DimDiameter`, `DimAngle` | on arcs, circles and corners |
| `DimArea`, `DimVolume`, `DimCurveLength` | what a shape measures |
| `DimOrdinate` | how far points are from one place, for lists of holes |
| `Leader`, `Text`, `Dot` | an arrow with words, words, and a label that stays the same size on the screen |
| `Hatch` | fills closed flat curves: `HatchPatterns` lists the patterns and reads others from `.pat` files |
| `Centermark` | a cross at the middle of a circle |
| `RevCloud` | a cloud round what has changed |

A dimension knows what it measures: `Dim` drawn between two points of an object follows when `History` is on. `DimRecenterText` puts moved text back.

### Annotation styles

`AnnotationStyles` keeps styles: the height of text, the arrowheads, the decimals, the unit, the font, words before and after, the scale. **Change** one and everything drawn by it follows. `SetCurrentAnnotationStyle` chooses the one for what you draw next, `MatchAnnotation` gives one annotation the look of another. Text is as high as it says on paper when its style has the scale of the drawing.

## Lines from the model

- `Make2D` draws objects flat as the view sees them, with what is hidden dashed on a layer of its own. The result is curves, to be dimensioned, changed and exported.
- `Section` and `Contour` cut objects and give the curves of the cut.
- `ClippingPlane` hides what is in front of it in the views; `ClippingSections` marks cuts, and `ClippingDrawings` draws them flat with the cut parts hatched. `UpdateClippingDrawings` draws them again when the model has changed.
- `Silhouette`, `DupEdge`, `DupBorder` and `ExtractWireframe` take single lines out of a shape.

![A block cut through, and the drawing of the cut beside it](images/sections.png)

## Sheets

`Layout "Sheet 1" A3 Landscape Four` makes a sheet with four views of the model. It is edited in the layouts’ window, which `Layouts` opens.

![A sheet with its views, notes and title block](images/layouts.png)

1. Drag a view to move it, its corner to size it. **Scale** sets how large it draws: `1:2`, `2:1`, or whatever fits.
2. A view draws the model as wires, shaded, or with hidden lines taken out.
3. `HideInDetail` and `HideLayersInDetail` leave things out of one view, so that a sheet can show an assembly beside its parts.
4. The title block takes its words from `LayoutProperties`: the title, the number, who drew it and when. `<Date>`, `<ModelUnits>` and other text fields fill themselves in.
5. `LayoutText` writes on the sheet itself, in millimetres of paper.

`CopyLayout` makes the next sheet from this one, `ImportLayout` takes sheets from another model.

## Pens

What is drawn on paper has an ink and a thickness of its own. `Pen` sets them for objects, the panel **Layers** for a whole layer (**Printed with**). `PrintDisplay` shows the model in the views with those pens, `SetLinetype` makes lines dashed or dotted.

| Usual thickness | For |
|---|---|
| 0.5 mm | outlines that count |
| 0.25 mm | other edges, text |
| 0.13 mm | dimensions, hatches, hidden lines |

## Printing

`Print` saves the sheets as one PDF: real lines at true size, not pictures of them, so they stay sharp however large they are printed. Print the PDF **at 100 %**, not “fitted to the page”, and measure one dimension on the paper.

- `Print` without a sheet draws the active view on a page that suits it, and `Print` with **SVG** gives one sheet as SVG for laser cutters and drawing programs.
- For laser cutting and engraving, export the curves themselves as DXF or SVG: see [Files](FILES.md).

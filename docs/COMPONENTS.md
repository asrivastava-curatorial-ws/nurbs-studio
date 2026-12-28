# Graph component reference

The graph has **923 components** in 13 categories. In the Graph workspace, double-click the canvas and type part of a name to place one. Inputs and outputs are shown by the short names they carry on the component; `[ ]` marks an input that takes a whole list at once and `{ }` one that takes a whole tree.

## Params (113)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Angular Dimension | A | A | Angular dimensions: those wired in, or set from the selection. |
| Annotation Dot | A | A | Annotation dots: those wired in, or set from the selection. |
| Atom Data | E | N, S, A, W, Pe, G, Rc, Rv, D, M, B, X, C | What is known of an element, by its symbol, name or number: its name, number and atomic weight, how large its atoms are (covalent and van der Waals radius, in ångströms), its density (g/cm³), where it melts and boils (kelvin), how strongly it draws electrons (Pauling) and the colour its atoms are drawn in. What nobody has measured is null. |
| Block Instance | I | I | Instances of blocks, each as a group of what it shows under the name of its block: those wired in, or set from the selection. |
| Boolean | B | B | True or false, passed on. |
| Boolean Toggle | - | B | True or false, with a click. |
| Box | B | B | Boxes: those wired in, or the boxes round what is set from the selection. |
| Brep | B | B | A solid or polysurface, passed on. |
| Button | - | B | True while it is held down, and false otherwise. |
| Calendar | - | T | A date, picked from a calendar. |
| Centermark | A | A | Centre marks: those wired in, or set from the selection. |
| Cherry Picker | D[ ] | P | Single things picked out of a tree by their place, one to a line in its settings, such as {0;1}[3]; without the brackets a whole branch. |
| Circular Arc | A | A | Arcs and circles: those wired in, or set from the selection. A curve that is none is refused. |
| Clock | - | T | A time of day, set on a clock. |
| Cluster Input | D[ ] | D | An input of a cluster: gathered into one, what is wired into the cluster at the input of this name comes out here. On the canvas it hands on what is wired in. |
| Cluster Output | D[ ] | D | An output of a cluster: gathered into one, what is wired in here comes out of the cluster at the output of this name. |
| Colour | C | C | A colour, passed on: #rrggbb, or r,g,b from 0 to 255. |
| Colour Picker | - | C | A colour set by its hue, its saturation and its brightness, each with a slider of its own (0 to 1). |
| Colour Swatch | - | C | A colour, picked with a click, and how solid it is. |
| Colour Wheel | - | C | Colours that go together: one is picked, and the rest follow from it by a rule. Shades of it, its Neighbours on the wheel, the one Opposite, the two beside that (Split), or Three or Four spaced evenly round. |
| Complex | C | C | A complex number, passed on. |
| Context Bake | G[ ] | G | What a graph gives when it is played as a command or from the command line: only what is wired into a Context Bake is added to the model. Without one, everything its last components make is. |
| Context Print | T[ ] | T | What a graph says when it is played as a command or from the command line. |
| Control Knob | - | N | A number set by turning a knob: once round is so much more, and it can be turned on and on. |
| Culture | C | C, N | A language and country whose way of writing numbers and dates other components follow, such as en-GB, de-DE or hi-IN; the name is checked and put in its usual form. |
| Curve | C | C | A curve, passed on. |
| Data | D | D | Anything, passed on unchanged: a relay to keep wires tidy. |
| Data Dam | D[ ] | D | Holds data back: what lies behind the dam goes on only when its button is pressed, or by itself once nothing has changed for a while. Until then what went on last stays. |
| Data Input | - | D | Reads the tree Data Output has kept under a name. |
| Data Output | D[ ] | S | Keeps a tree under a name, for Data Input to read in this graph, in another one, or tomorrow. |
| Data Path | P | P | The path of a branch of a tree, passed on: {0;1}. |
| Data Recorder | D[ ] | D | Remembers all the data that passes through it from one solution to the next, up to so many things a branch. While it is not recording it gives what it has. |
| Digit Scroller | - | N | A number set digit by digit: each is turned up and down by itself. |
| Domain | I | I | A range of numbers, passed on. |
| Domain² | I | I | A domain of two directions, passed on. |
| Earth Anchor Point | - | Lat, Lon, N | Where on the Earth the model stands: degrees north and east, and which way north lies, in degrees round from the y axis towards x. |
| Evolutionary Solver | G[ ], F[ ] | F | Moves the sliders wired to its Genome until the number wired to its Fitness is as large (or as small) as it can be found to be: by breeding, where sets of values are crossed and the best live on, or by cooling, where one set wanders widely at first and then less and less. Start it on the component; the sliders end where the best was. From the command line it is run by --evolve. |
| Extrusion | E | E | Extrusions, flat profiles pushed straight: those wired in, or set from the selection. The app keeps them as ordinary surfaces and solids; a shape that is not one is refused. |
| Field | F | F | A field of vectors, passed on. |
| File Path | P | P | The name of a file: of the file chosen in its settings, or passed on from what is wired in. |
| Fitness Landscape | V[ ], C, P, W, D, H | M, L, G | How good every mix of two settings is, as a coloured landscape: the values row by row, so many to a row, stand as heights on a plane, blue where they are least and yellow where they are greatest. The places of the least and the greatest are given too. |
| Gene Pool | - | G | Many numbers in one component, each with a slider of its own, all within the same limits: for lists set by hand, and for the solvers to change. |
| Geometry | G[ ] | G | Geometry of any kind: what is wired in, or else what is picked in the model (Set from selection). |
| Geometry Cache | G[ ] | G | Geometry kept under a name between graphs and sessions: what is wired in is kept and handed on; with nothing wired in, what is kept under the name is given back. |
| Geometry Pipeline | L, N, K, H, Lo | G, ID | All the objects of the model whose layer, name and kind fit, brought into the graph and kept up with as the model changes. In the filters * and ? stand for any letters, and several go with commas; kinds are points, curves, surfaces, solids, meshes, SubDs, notes and the rest. |
| Get Boolean | D[ ] | B | Asks for a yes or no when the graph is played as a command (GrasshopperPlayer) or from the command line, with the prompt in its settings. On the canvas it gives what is wired into it or typed in it. |
| Get File Path | D[ ] | F | Asks for a file when the graph is played as a command (GrasshopperPlayer) or from the command line, with the prompt in its settings. On the canvas it gives what is wired into it or typed in it. |
| Get Geometry | D[ ] | G | Asks for objects of the model when the graph is played as a command (GrasshopperPlayer) or from the command line, with the prompt in its settings. On the canvas it gives what is wired into it or typed in it. |
| Get Integer | D[ ] | N | Asks for a whole number when the graph is played as a command (GrasshopperPlayer) or from the command line, with the prompt in its settings. On the canvas it gives what is wired into it or typed in it. |
| Get Line | D[ ] | L | Asks for a line, by its two ends when the graph is played as a command (GrasshopperPlayer) or from the command line, with the prompt in its settings. On the canvas it gives what is wired into it or typed in it. |
| Get Number | D[ ] | N | Asks for a number when the graph is played as a command (GrasshopperPlayer) or from the command line, with the prompt in its settings. On the canvas it gives what is wired into it or typed in it. |
| Get Plane | D[ ] | P | Asks for a plane, by its origin (it lies as the construction plane does) when the graph is played as a command (GrasshopperPlayer) or from the command line, with the prompt in its settings. On the canvas it gives what is wired into it or typed in it. |
| Get Point | D[ ] | P | Asks for a point when the graph is played as a command (GrasshopperPlayer) or from the command line, with the prompt in its settings. On the canvas it gives what is wired into it or typed in it. |
| Get String | D[ ] | T | Asks for words when the graph is played as a command (GrasshopperPlayer) or from the command line, with the prompt in its settings. On the canvas it gives what is wired into it or typed in it. |
| Guid | ID | ID | The ids of objects of the model: of those set from the selection, or passed on from what is wired in. |
| Hatch | A | A | Hatches: those wired in, or set from the selection. |
| Image Resource | - | I, W, H | A picture kept in the component, for Image Gallery and scripts: handed on as text that holds the whole of it, with how many points it is wide and high. |
| Image Sampler | C | I | What a picture shows at a place: the picture is kept in the component and laid over a range of x and of y, and for each point wired in its colour there is given, or one channel of it from 0 to 1. |
| Import 3DM | L, N | G, Nm, La | The geometry of a model file kept in the component: Rhino .3dm, STEP, IGES, or a mesh, scan or drawing. The filters pick what is on some layers or has some names. |
| Import Coordinates | - | P, R | Points from a text file kept in the component: a row of numbers for each, of which the first three are x, y and z (a missing z is nought). The whole rows are given too. |
| Import Image | P, W, X | I | A picture kept in the component as a mesh coloured point by point: laid on a plane, so wide, with so many squares across (none more than the picture has points). |
| Import PDB | - | A, E, N, R, C, B | A molecule from a Protein Data Bank file kept in the component: where its atoms are (ångströms), the element of each, its name, residue and chain, and the bonds between them as lines. |
| Import SHP | - | G, F, R | A map from a shapefile kept in the component: a branch for each shape, of points, or of polylines for its lines or borders. From a .zip that holds the .shp and its .dbf the table comes too: the names of its columns, and a row for each shape. |
| Integer | N | I | A whole number: what comes in is rounded. |
| Jump | D[ ] | D | Takes data across the canvas without a wire: what is wired into one jump comes out of every other of the same name that nothing is wired into. |
| Leader | A | A | Leaders: those wired in, or set from the selection. |
| Light | F | N, K, L, T, C, P, O | The lights of the model: name, kind, where each stands and what it points at, its colour, how strong it is and whether it is on. The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |
| Linear Dimension | A | A | Linear and aligned dimensions: those wired in, or set from the selection. |
| Matrix | M | M | A matrix, passed on. |
| MD Slider | - | P | A point set by dragging a dot over a square: across for u, up for v, each within limits of its own. |
| Mesh | M | M | A mesh, passed on (a solid is taken as the triangles it is drawn with). |
| Mesh Face | F | F | Faces of meshes, as corner numbers: Q{0;1;2;3} or T{0;1;2}. |
| Model Annotation Style | F | N, H, F | The annotation styles of the model: name, height of the text, and font. The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |
| Model Attribute Key | K | K, V, Ok, Ov, ID | Text kept under keys: with the model as a whole, or with the objects that carry the key. The filter picks keys by name (* and ? stand for any letters). |
| Model Block Definition | F | N, O, D | The blocks the model defines: name, how many objects each holds, and what is said of it. The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |
| Model Display Mode | F | N | The ways a viewport can show the model, by name. The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |
| Model Environment | - | N, C | What a render shows behind the model: the choices there are, and the one the model is set to. |
| Model Hatch Pattern | F | N | The hatch patterns there are, by name, for Pattern Hatch. The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |
| Model Layer | F | N, C, H, L, T, W, M | The layers of the model: name, colour, whether each is hidden or locked, its linetype and print width (millimetres), and its material. The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |
| Model Linetype | F | N | The linetypes there are, by name. The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |
| Model Material | F | M, N, C, Me, R, Cl | The materials the model has by name: the material itself, its colour, and how metallic, rough and clear it is (0 to 1). The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |
| Model Object | N | G, N, L, C, K, ID, M, Ke, V | The objects of the model whose names fit: * and ? stand for any letters, several names go with commas, and nothing means all of them. For each its geometry, name, layer, colour, kind, id and material, and the text it carries under keys. |
| Model Print Width | W | W | How thick a line is printed, in millimetres: one of the usual widths, or any other wired in. Nought is as thin as the printer can. |
| Model Viewport | F | N, P, C, L, Pa | The model’s viewports and saved views: name, a plane that faces the camera at the place it looks at, where the camera stands, its lens (millimetres), and whether it is without perspective. The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |
| Number | N | N | A number, passed on: something to wire many things from. |
| Number Slider | - | N | A number to drag between a smallest and a largest value. |
| Object Details | ID[ ] | G, N, L, C, K, ID, M, Ke, V | What the model says of objects, set from the selection or given by id: the geometry, name, layer, colour, kind, id and material of each, and the text it carries under keys. |
| Ordinate Dimension | A | A | Ordinate dimensions: those wired in, or set from the selection. |
| Page Layout | F | N, W, H, D | The pages of the model: name, width and height (millimetres), and how many details each has. The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |
| Panel | in | out | Text typed in (one item a line), or shows what is wired into it. |
| Param Viewer | D[ ] | T | What a tree is made of, in words: how many branches and things it has, then the path of each branch and how many things lie in it. |
| Plane | P | P | A plane, passed on; left unwired it is the world’s XY plane. |
| Point | P | P | A point, passed on. |
| Point Cloud | P[ ] | C | Many points as one thing: the points, clouds and corners of meshes wired in, gathered into one cloud. It keeps their colours when all of them have colours. |
| Radial Dimension | A | A | Radius and diameter dimensions: those wired in, or set from the selection. |
| Read File | - | C | The text of a file kept in the component: line by line, by paragraphs, or all of it as one. |
| Relay | D[ ] | D | A joint in a wire: hands on what comes in, tree and all, so that wires can be led round things. |
| Scribble | - | - | Words written on the canvas, to say what a part of the graph is for. Nothing is wired to them. |
| Shader | S | S | A material, passed on; a colour becomes a plain material of that colour. |
| SubD | S | S | SubDs: those wired in, or set from the selection. A mesh is taken as the net of one. |
| Suirify | D[ ] | D | A tree with every nought taken out of its paths that all of them share, wherever it stands: {0;0;1} and {0;0;2} become {1} and {2}, and a lone {0;0} becomes {0}. Simplify Tree leaves a lone branch as it is. |
| Surface | S | S | A surface, passed on. |
| Text | D | T | Words, passed on; anything else is turned into words. |
| Text Entity | A | A | Text objects: those wired in, or set from the selection. |
| Text Label | T | T | Words, typed in here; a place to keep a name or a note in a definition. |
| Time | T | T | A date or a time of day, passed on: 2026-12-27, 2026-12-27 14:30 or 14:30:05. |
| Timer | - | N, T | Works the graph out again at even steps of time while it runs, and gives how many steps have gone by and how many seconds that is. |
| Transform | T | T | A transformation, passed on. |
| Trigger | - | F, N | Sets the graph off again: true each time its button is pressed or its time comes round, false in between, with how often that has been. |
| Unit System | U | U, M | A unit of length and how many metres it is: the one named, or the model’s own when none is. |
| Value List | - | V | One of a list of values (one a line in its settings). |
| Vector | V | V | A vector, passed on. |
| View | F | N, S, P | The model’s viewports and saved views: name, where the camera stands and what it looks at, as a line, and whether the view is without perspective. The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given. |

## Maths (112)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Absolute | x | y | &#124;x&#124;. |
| Addition | A, B | R | Values added up: A + B, and as many more as there are inputs. Numbers, points and vectors, complex numbers, matrices of one size; a number is added to both ends of a domain, and as days to a time. |
| ArcCosine | x | y | The angle whose cosine is x, in radians. |
| ArcSine | x | y | The angle whose sine is x, in radians. |
| ArcTangent | x | y | The angle whose tangent is x, in radians. |
| ArcTangent 2 | A, B | R | The angle of the point (B, A) seen from the origin, in radians: all the way round. |
| Average | I[ ] | AM | The arithmetic mean of a list of numbers, points or vectors. |
| Blend | A, B, t | R | A number between A and B: at factor 0 it is A, at 1 it is B. |
| Blur Numbers | N[ ], S, I, L, W | N | A list of numbers smoothed by moving each towards the mean of its two neighbours, so many times over. Lock keeps the first and last as they are; Wrap takes the list as a ring. |
| Bounds | N[ ] | I | The range a list of numbers spans. |
| Bounds 2D | C[ ] | I | The domain of two directions that a list of points spans in x and in y. |
| Centroid | A, B, C | C, AM, BM, CM | Where the three medians of a triangle meet, and the medians: each from a corner to the middle of the side across. |
| Circumcentre | A, B, C | C, AB, BC, CA | The centre of the circle through the three corners of a triangle, and the lines to it from the middle of each side: they stand square to the sides. |
| Clamp | V, I | R | A number kept within a domain: below it becomes the start, above it the end. |
| Combine Date & Time | D, T | R | The day of one with the time of day of another. |
| Complex Argument | C | A | The angle of a complex number, in radians, turned from the real axis. |
| Complex Components | C | R, i | The real and imaginary parts of a complex number. |
| Complex Conjugate | C | C | A complex number with its imaginary part turned over. |
| Complex Modulus | C | M | How far a complex number lies from nought. |
| Consecutive Domains | N[ ], A | D | Domains between each number of a list and the next (or, added up, between running totals). |
| Construct Date | Y, M, D, h, m, s | D | A date and time of day from its year, month, day, hour, minute and second. |
| Construct Domain | A, B | I | A range from A to B. |
| Construct Domain² | U, V | I² | A domain of two directions from a domain for each. |
| Construct Domain² (numbers) | U0, U1, V0, V1 | I² | A domain of two directions from where each starts and ends. |
| Construct Exotic Date | Y, M, D, C | T | A date given in another calendar, counted as that calendar counts its months and days: 0 Gregorian, 1 Julian, 2 Hebrew, 3 Islamic, 4 Persian, 5 Indian, 6 Buddhist, 7 Coptic, 8 Ethiopic, 9 Minguo. Hebrew months are counted from Tishri, a leap year having thirteen. |
| Construct Matrix | R, C, V[ ] | M | A matrix of so many rows and columns from its numbers, row after row; without numbers it is the identity. |
| Construct Smooth Time | D, H, M, S | T | A length of time from days, hours, minutes and seconds that need not be whole: a day and a half, 0.25 hours. |
| Construct Time | H, M, S | T | A time of day from its hour, minute and second. |
| CoSecant | x | y | The cosecant of x: 1 ÷ sin x. |
| Cosine | x | y | cos x (radians). |
| CoTangent | x | y | The cotangent of x: 1 ÷ tan x. |
| Create Complex | R, i | C | A complex number from its real and imaginary parts. |
| Cube | x | y | x times itself twice over: x³. |
| Cube Root | x | y | The cube root of x. |
| Date Range | A, B, N | R | So many dates from one to another, evenly apart, both ends among them. |
| Deconstruct Date | D | Y, M, D, h, m, s | The year, month, day, hour, minute and second of a date. |
| Deconstruct Domain | I | S, E | The start and the end of a domain. |
| Deconstruct Domain² | I | U, V | The two domains a domain of two directions is made of. |
| Deconstruct Domain² (numbers) | I | U0, U1, V0, V1 | Where each direction of a domain of two directions starts and ends. |
| Deconstruct Matrix | M | R, C, V | The rows, columns and numbers of a matrix. |
| Degrees | R | D | Radians to degrees. |
| Display Matrix | M | T | A matrix written out, a line of text for each row. |
| Divide Domain | I, C | S | A domain cut into equal parts. |
| Divide Domain² | I, U, V | S | A domain of two directions cut into equal parts each way: U parts by V parts, row after row along U. |
| Division | A, B | R | A ÷ B: numbers, or a vector, point, domain or matrix by a number. |
| Epsilon | N | y | The smallest step between numbers near 1, times a factor. |
| Equality | A, B | =, ≠ | Whether A and B are the same, and whether they differ. |
| Evaluate | F, x, y, z | r | A formula given as text, worked out for its inputs: + − * / ^ %, sin, cos, sqrt, min, max, pi and the rest of what Expression takes. The inputs can be more or fewer than x, y and z, and be given names of your own. |
| Expression | x, y, z | R | A formula of its inputs (its settings), with + − * / ^ % and sin, cos, sqrt, min, max, pi… The inputs can be more or fewer than x, y and z, and be given names of your own. |
| Factorial | x | y | x! : the product of every whole number up to x. |
| Find Domain | D[ ], N, S | I, N | Which of a list of domains a number falls in (−1 for none), and which comes nearest. Strict leaves the ends out. |
| Gate And | A, B | R | True when A and B both are. |
| Gate Majority | A, B, C | R | True when at least two of the three are true. |
| Gate Nand | A, B | R | False only when A and B both are true. |
| Gate Nor | A, B | R | True only when neither A nor B is. |
| Gate Not | A | R | The opposite: true for false, false for true. |
| Gate Or | A, B | R | True when A or B is, or both. |
| Gate Xnor | A, B | R | True when A and B are alike. |
| Gate Xor | A, B | R | True when just one of A and B is. |
| Golden Ratio | N | y | The golden ratio, 1.618…, times a factor. |
| Graph Mapper | x, G | y | A number from 0 to 1 bent along a curve, 0 to 1 out. Kinds: Linear, Parabola, SquareRoot, Sine, SineSummation, Bezier, Gaussian, Conic, Power, Sinc, Perlin. |
| Hyperbolic Cosine | x | y | The hyperbolic cosine of x. |
| Hyperbolic Sine | x | y | The hyperbolic sine of x. |
| Hyperbolic Tangent | x | y | The hyperbolic tangent of x. |
| Incentre | A, B, C | I, AB, BB, CB | The centre of the circle that touches all three sides of a triangle, and the lines from the corners that halve its angles, each run to the side across. |
| Includes | V, I | I, D | Whether a number lies within a domain, and how far outside it is. |
| Integer Division | A, B | R | How many whole times B goes into A. |
| Interpolate data | D[ ], t | V | A value part of the way along a list: 0 is the first, 1 the last, and between two neighbours their mix. Numbers, points, vectors, colours, domains and times can be mixed. |
| Interpolate Date | A, B, t | D | The time a part of the way from one to another: 0 is the first, 1 the second. |
| Invert Matrix | M, t | M, S | The inverse of a square matrix, and whether it has one. |
| Larger Than | A, B | >, >= | Whether A is larger than B, and whether it is at least B. |
| Log N | A, B | R | The power the base B must be raised to, to give A. |
| Logarithm | x | y | The power 10 must be raised to, to give x. |
| Mass Addition | I[ ] | R, Pr | The sum of a list of numbers, and the running total after each. |
| Mass Multiplication | I[ ] | R, Pr | The product of a list of numbers, and the running product after each. |
| Maximum | A, B | R | The larger of A and B. |
| Minimum | A, B | R | The smaller of A and B. |
| Modulus | A, B | R | The remainder of A ÷ B. |
| Multiplication | A, B | R | Values multiplied: A × B, and as many more as there are inputs. Numbers; a vector, point, domain or matrix by a number; matrices; two vectors give their dot product. |
| Natural Logarithm | N | y | The number e, 2.718…, times a factor. |
| Natural logarithm | x | y | The power e must be raised to, to give x. |
| Negative | x | y | −x: of a number, or of a vector, point, domain or matrix. |
| One Over X | x | y | One divided by x. |
| Orthocentre | A, B, C | O, AB, BC, CA | Where the three heights of a triangle meet, and the heights: each from a corner square onto the side across. |
| Pi | N | y | π times a factor. |
| Power | A, B | R | A to the power B. |
| Power of 10 | x | y | 10 to the power x. |
| Power of 2 | x | y | 2 to the power x. |
| Power of E | x | y | e to the power x. |
| Radians | D | R | Degrees to radians. |
| Relative Differences | V[ ] | D | The step from each number of a list to the next. |
| Remap Numbers | V, S, T | R, C | Numbers moved from one range to another; the second output keeps them inside it. |
| Right Trigonometry | α, β, P, Q, R | α, β, P, Q, R | A right-angled triangle from any two of its two sharp angles (α across from leg P, β across from leg Q), its legs and its long side R, a side among them. Angles are in radians. |
| Round | x | N, F, C | Nearest, floor and ceiling. |
| Secant | x | y | The secant of x: 1 ÷ cos x. |
| Sign | x | y | −1, 0 or 1, by whether x is below, at or above zero. |
| Similarity | A, B, T% | =, dt | Whether A and B are within a percentage of each other, and by how much they differ. |
| Sinc | x | y | sin x ÷ x, which is 1 where x is 0. |
| Sine | x | y | sin x (radians). |
| Smaller Than | A, B | <, <= | Whether A is smaller than B, and whether it is at most B. |
| Smooth Numbers | N[ ], S, P | N | A list of numbers with each drawn towards the mean of its neighbours. |
| Square | x | y | x times itself: x². |
| Square Root | x | y | √x. |
| Subtraction | A, B | R | A − B: numbers, and all that Addition takes. A point less a point is the vector from B to A. |
| Swap Columns | M, A, B | M | A matrix with two of its columns changed over. |
| Swap Rows | M, A, B | M | A matrix with two of its rows changed over. |
| Tangent | x | y | tan x (radians). |
| Transpose Matrix | M | M | A matrix with its rows and columns changed over. |
| Triangle Trigonometry | α, β, γ, A, B, C | α, β, γ, A, B, C | A triangle from any three of its angles and sides that pin it down, a side among them. Side A lies across from angle α, B from β, C from γ; angles are in radians. |
| Truncate | I[ ], t | T | A list of numbers without its extremes: so great a share of the smallest and as many of the greatest are left out (0.2 leaves out the lowest and the highest tenth). The rest keep their order. |
| Weighted Average | I[ ], W[ ] | AM | The mean of numbers, points or vectors, each counted by its weight. |
| Whole Part | x | N, F | A number without what stands after its point. |

## Sets (91)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Carthesian Product | A[ ], B[ ] | P | Every member of one set paired with every member of another: the pair of member i of A and member j of B is the branch {i;j}. |
| Char Sequence | L, P, F | S | So many words counted through an alphabet as the columns of a spreadsheet are: a, b … z, aa, ab … |
| Characters | T | C, U | A text as its letters, and each letter’s number in Unicode. |
| Clean Tree | N, X, E, T | T | A tree without its nulls, without values that are of no use (numbers that are not numbers, blank text) and without the branches left empty: each as asked. |
| Combine Data | 0[ ], 1[ ] | R, I | One list from several: each place takes its item from the first input that has one there. |
| Concatenate | A, B | R | Pieces of text joined end to end: as many as there are inputs. |
| Construct Path | I[ ] | B | The path of a branch from its indices. |
| Create Set | L[ ] | S, M | A list with every different item once, and for each item of the list its place in that set. |
| Cross Reference | A[ ], B[ ] | A, B | Every item of each list paired with every item of the others. |
| Cull Index | L[ ], I[ ], W | L | A list without the items at the places given. |
| Cull Nth | L[ ], N | L | A list without every Nth item. |
| Cull Pattern | L[ ], P[ ] | L | Keeps the items where the pattern (repeated) is true. |
| Deconstruct Path | B | I | The indices a path is made of. |
| Delete Consecutive | S[ ], W | S, N | A list without items that repeat the one before them, and how many were taken out. |
| Disjoint | A[ ], B[ ] | R | Whether A and B have nothing in common. |
| Dispatch | L[ ], P[ ] | A, B | Items split in two by a pattern. |
| Duplicate Data | D[ ], N, O | D | Data repeated a number of times: the whole list again and again, or each item in turn. |
| Entwine | {0}, {1}, {2} | R | Lists made the branches {0}, {1}, {2}… of one tree; without Flatten each keeps its own branches below its number. |
| Explode Tree | D | 0, 1, 2, 3 | The first branches of a tree, each from an output of its own. |
| Fibonacci | A, B, N | S | Numbers each the sum of the two before, from two seeds. |
| Find similar member | D, S[ ] | H, i | The member of a set most like something: numbers by their difference, points by their distance, text by the letters to change. |
| Flatten Tree | T[ ] | T | All items in one branch. |
| Flip Matrix | D | D | Rows made columns: the first items of every branch together, then the second, and so on. |
| Format | F, C, 0, 1 | T | A text with {0}, {1}, … replaced by its other inputs. {0:0.00} gives a number two places, {0:N1} one place and thousands apart, {0:P0} a percentage, {0:X} the hexadecimal form. |
| Graft Tree | T[ ] | T | Each item in a branch of its own. |
| Insert Items | L[ ], I[ ], i[ ], W | L | Items put into a list, each before the place given for it. |
| Item Index | L[ ], i | i | The first place an item stands in a list, or −1. |
| Jitter | L[ ], J, S | V, I | A list shuffled, wholly at strength 1 and less at lower strengths; and where each item came from. |
| Key/Value Search | K[ ], V[ ], S | R | The value that goes with a key: keys and values are two lists of one length. |
| List Item | L[ ], i, W | i | The item at an index, counted from 0; Wrap goes on round from the end to the start. More outputs give the items after it. |
| List Length | L[ ] | L | How many items. |
| Longest List | A[ ], B[ ] | A, B | Lists made as long as the longest by repeating the last item of the shorter ones. |
| Match Text | T, P, R, C | M | Whether a text fits a pattern, in which * stands for any letters and ? for any one letter, or a regular expression (or both). |
| Match Tree | T, G | T | A tree given the paths of a guide tree, branch for branch: both must have the same number of branches. |
| Member Index | S[ ], M | I, N | Every place an item stands in a list, and how many there are. |
| Merge | D1[ ], D2[ ] | R | Everything wired in, one input after another, in one list per branch. |
| Null Item | I | N, X, D | Whether an item is a null, or something that makes no sense (a number that is not one, an empty text), and what it is in words. |
| Partition List | L[ ], S | C | A list cut into lists of a size (as branches). |
| Path Compare | P, M | C | Whether a path fits a mask: a path with a number, ? for any one index, * for any run of them, !3, (1,2,5), (2 to 6), <4 or >=2 in each place. |
| Path Mapper | D | D | Gives the items of a tree new paths by a rule written in its settings, such as {A;B}(i) -> {B;A}(i): letters stand for the indices of a path, i for the place of an item, and the right side may reckon with them. |
| Pick'n'Choose | P[ ], 0[ ], 1[ ], 2[ ] | R | A list picked item by item from several: the pattern says which stream each place is taken from (0, 1 or 2), and the item is the one at that same place. |
| Prune Tree | T, N0, N1 | T | A tree without the branches that hold fewer items than a least number, or more than a most (0 for no limit). |
| Random | R, N, S | R | Random numbers in a range, the same ones for the same seed. |
| Random Reduce | L[ ], R, S | L | A list with a number of items taken out at random. |
| Range | D, N | R | A domain cut into steps (steps + 1 numbers). |
| Relative Item | T, O, Wp, Wi | A, B | Each item of a tree beside the one an offset away, such as {0;+1}[-1]: one branch on in the last index and one item back. Items with nothing at the offset are left out; Wrap goes round the ends instead. |
| Relative Items | A, B, O, Wp, Wi | A, B | Each item of one tree beside the item of another tree an offset away, such as {0;+1}[-1]. Items with nothing at the offset are left out; Wrap goes round the ends instead. |
| Repeat Data | D[ ], L | D | Data repeated until it reaches a length. |
| Replace Items | L[ ], I[ ], i[ ], W | L | Items of a list replaced at the places given. |
| Replace Members | S[ ], F[ ], R[ ] | R | Every item of a list that stands in Find, replaced by the item at the same place in Replace. |
| Replace Nulls | I[ ], R[ ] | I, N | A list with each null in it replaced: by the replacement at the same place, or the last replacement when there are fewer. |
| Replace Paths | D, S[ ], R[ ] | D | A tree with paths changed: each branch whose path fits a search mask takes the replacement path at the same place in its list. Branches that end up sharing a path are joined. |
| Replace Text | T, F, R | R | Every place a fragment stands in a text, replaced. |
| Reverse Data | D | D | The branches of a tree in the opposite order (the items in each stay as they are). |
| Reverse List | L[ ] | L | Last first. |
| Sequence | N, L, I[ ] | S | Numbers each worked out from the ones before by a formula: x is the last number, y the one before it, z the one before that, i the place of the new one. The first numbers are given. |
| Series | S, N, C | S | Numbers from a start, by a step, a count of them. |
| Set Difference | A[ ], B[ ] | D | What is in A and not in B. |
| Set Difference (S) | A[ ], B[ ] | X | What is in one set or the other but not in both. |
| Set Intersection | A[ ], B[ ] | I | What is in both A and B, each once. |
| Set Majority | A[ ], B[ ], C[ ] | R | What is in at least two of three sets. |
| Set Union | A[ ], B[ ] | U | Everything that is in A or in B, each once. |
| Shift List | L[ ], S, W | L | Items moved along: with Wrap those that leave one end come in at the other, without it they are left out. |
| Shift Paths | D, O | D | Paths shortened from the end (a negative offset) or from the start; branches that come to the same path are joined. |
| Shortest List | A[ ], B[ ] | A, B | Lists cut to the length of the shortest. |
| Sift Pattern | L[ ], P[ ] | 0, 1 | Items shared out between two outputs by a pattern of 0s and 1s, repeated along the list. |
| Simplify Tree | T[ ], F | T | Paths without the indices all branches share, wherever they stand, or only at the front. A lone branch keeps its path. |
| Sort By Keys | K[ ], A[ ] | K, A | A list put in the order of numbers given beside it, smallest first. |
| Sort List | K[ ], A[ ] | K, A | Numbers smallest first, and any lists beside them put in the same order. |
| Sort Text | K[ ], V[ ] | K, V | Texts in alphabetical order, with any values sorted along with them. |
| Split List | L[ ], i | A, B | A list cut in two at a place. |
| Split Tree | D, M[ ] | P, N | A tree in two: the branches whose paths fit one of the masks, and the rest. A mask is a path with a number, ? for any one index, * for any run of them, !3, (1,2,5), (2 to 6), <4 or >=2 in each place. |
| Stack Data | D[ ], S[ ] | D | Each item repeated as many times as the number given for it. |
| Stream Filter | G, 0[ ], 1[ ] | S | Lets one of several streams through: the one whose number the gate gives. |
| Stream Gate | S[ ], G | 0, 1 | Sends a stream out of one of several outputs: the one whose number the gate gives. |
| Sub List | L[ ], D, W | L, I | The items of a list whose places lie within a domain. |
| SubSet | A[ ], B[ ] | R | Whether everything in B is also in A. |
| Text Case | T | U, L | A text in capitals and in small letters. |
| Text Distance | A, B, C | D | How many single letters must change to turn one text into another. |
| Text Fragment | T, i, N | F | Part of a text: from a letter (counted from 0), so many letters. |
| Text Join | T[ ], J | R | A list of texts made one, with a joiner between them. |
| Text Length | T | L | How many letters a text has. |
| Text On Surface | T, H, S, uv | C, W | The outlines of text laid on a surface: it starts at a place on the surface (u and v from 0 to 1) and runs along u, as high as given where it starts. |
| Text Split | T, C | R | Text cut wherever any of the separator letters stands. |
| Text Trim | T, S, E | R | A text without the blanks at its start and end. |
| Tree Branch | T, P | B | One branch of a tree, by its path, written like {0;1}. |
| Tree Item | T, P, i, W | E | One item of a tree: the branch by its path, and the place in it. |
| Tree Statistics | T | P, L, C | What a tree holds: the path of every branch, how many items each has, and how many branches there are. |
| Trim Tree | T, D | T | A tree made simpler by dropping the last indices of its paths, so many of them, and joining the branches that then share a path. |
| Unflatten Tree | T, G | T | A flat list dealt out into the branches of a guide tree: each branch takes as many items as the guide has there. What is left over goes into the last. |
| Weave | P[ ], 0[ ], 1[ ] | W | Streams put together by a pattern of their numbers: 0, 1 takes them in turn. A stream that has run out is passed over. |

## Vector (79)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Adjust Plane | P, N | P | A plane turned to face a new normal, with as little other turning as may be. |
| Align Plane | P, D | P, A | A plane turned about its z axis so that its x axis points as nearly along a direction as it can; and the angle turned. |
| Align Planes | P[ ], M | P | Planes turned about their own normals so that each lies as the one before it does, as little twisted as can be; the first takes a master plane as its guide, when one is given. |
| Amplitude | V, A | V | A vector made a length. |
| Angle | A, B, P | A, R | The angle between two vectors in radians, and the rest of the turn. With a plane, measured anticlockwise in it. |
| Average Point | P[ ] | P | The middle of a set of points: the mean of their coordinates. |
| Barycentric | A, B, C, U, V, W | P | A point by its weights on the three corners of a triangle: U of A, V of B and W of C, added up. |
| Break Field | F | F | A field as its sources, each a field of its own. |
| Closest Point | P, C[ ] | P, i, D | The point of a cloud nearest to a point: the point, its place in the cloud, and how far it is. |
| Closest Points | P, C[ ], N | P, i, D | The points of a cloud nearest to a point, nearest first. |
| Construct Plane | O, X, Y | P | A plane from an origin and two directions. |
| Construct Point | X, Y, Z | Pt | A point from x, y and z. |
| Cross Product | A, B, U | V, L | A × B: the vector square to both, one long if Unitize says so, and its length. |
| Cull Duplicates | P[ ], T | P, I, V | Points with those that lie within a tolerance of an earlier one left out; which kept point each stands for, and how many each stands for. |
| Deconstruct | P | X, Y, Z | The x, y and z of a point. |
| Deconstruct Plane | P | O, X, Y, Z | A plane’s origin and its three axes. |
| Deconstruct Vector | V | X, Y, Z | The three numbers of a vector. |
| Direction Display | F, S, N | D | Which way a field points over a rectangle, as a mesh coloured by direction: red for x, green for y, blue for z, each from dark (against the axis) to bright (along it). |
| Distance | A, B | D | From A to B. |
| Divide | V, F | V, L | A vector divided by a number. |
| Dot Product | A, B, U | D | A · B; with Unitize, that of the two made one long (the cosine of the angle between them). |
| Evaluate Field | F, P | T, S | The force of a field at a point, and how strong it is there. |
| Field Line | F, P, N, A, M | C | The line a field leads along from a point: so many steps, each as long as the accuracy. The method is 1 for plain steps, 2 or 3 for steps that look half a step ahead, 4 for the most careful. It stops where the field does. |
| Flip Plane | P, X, Y, S | P | A plane with its x axis reversed, its y axis reversed, or the two swapped (each of which turns its z axis over). |
| Hexagonal | P, S, Ex, Ey | C, P | A honeycomb on a plane: the cells as outlines, and their middles, a branch for each column. |
| Line + Line | A, B | Pl | The plane two lines lie in: its origin at the start of the first, its x along it, and the second giving the way its y leans. |
| Line + Pt | L, P | Pl | The plane through a line and a point: its origin at the line’s start, its x axis along the line. |
| Line Charge | L, C, B | F | A field that pushes away from the nearest point of a line: the charge divided by the distance. A box of bounds keeps it within. |
| Merge Field | F[ ] | F | Several fields as one: their forces add up. |
| Multiply | V, F | V, L | A vector made a number of times as long. |
| Numbers to Points | N[ ], M | P | A list of numbers taken in turn as the coordinates of points; the mask says which each is (xyz, or yx, or x_z to pass one over). |
| Perpendicular Display | F, S, N, C+, C- | D | How strongly a field passes through a rectangle, as a mesh: one colour where it passes the way the rectangle faces, another where it passes the other way, each fading to black where nothing passes. |
| Plane 3Pt | A, B, C | Pl | The plane through three points: its origin at the first, its x axis towards the second. |
| Plane Closest Point | S, P | P, uv, D | The point of a plane nearest to a point: the point, its coordinates in the plane, and the distance (below the plane it is negative). |
| Plane Coordinates | P, S | X, Y, Z | A point’s coordinates in a plane. |
| Plane Fit | P[ ] | Pl, dx | The plane that lies closest to a set of points, and how far the furthest point is from it. |
| Plane Normal | O, Z | P | A plane through a point, square to a direction. |
| Plane Offset | P, O | Pl | A plane moved along its own z axis. |
| Plane Origin | B, O | Pl | A plane moved to a new origin, facing as before. |
| Point Charge | P, C, D, B | F | A field that pushes away from a point (or pulls towards it, when the charge is negative): the charge divided by the distance raised to the decay. A box of bounds keeps it within. |
| Point Cloud Attributes | C, P[ ], Col[ ] | C, P, Col | The points and colours of a cloud; and the cloud again with other points or colours, when they are given (one colour for all, or one for each point). |
| Point Cloud Closest Point | C, P | P, i, D | The point of a cloud nearest a point: the point, its place in the cloud, and how far it is. |
| Point Cylindrical | P, A, R, E | Pt | A point by its angle round a plane’s z axis, its distance from the axis, and its height. |
| Point Groups | P[ ], D | G, I | Points in groups: two are in one group when a chain of points no further apart than a distance joins them. Each group is a branch, and its points’ places in the list another. |
| Point Oriented | P, U, V, W | Pt | A point by its coordinates in a plane. |
| Point Polar | P, xy, z, d | Pt | A point by its angle in a plane, its angle above the plane, and its distance from the origin. |
| Points to Numbers | P[ ], M | N | The coordinates of points as one list of numbers; the mask says which, and in what order (xyz, or zx). |
| Populate 2D | R, N, S, P[ ] | P | Points spread evenly but at random within a region: any closed flat curve (a square of side 10 when none is given). The same seed gives the same points; points given beforehand are kept clear of. |
| Populate 3D | R, N, S, P[ ] | P | Points spread evenly but at random within a box (of side 10 when none is given). The same seed gives the same points; points given beforehand are kept clear of. |
| Populate Geometry | G, N, S, P[ ] | P | So many points spread evenly over a curve, a surface, a solid, a mesh or a SubD; the same ones for the same seed. Points given beforehand are kept clear of. |
| Project Point | P, D, G[ ] | P, I | A point sent along a direction onto shapes (planes among them): where it first meets one, and which. One that meets none gives a null and −1. |
| Pull Point | P, G[ ] | P, D | The point nearest a point on any of several things (points, curves, surfaces, solids, meshes), and how far it is. |
| Radial | P, S, Er, Ep | C, P | Points on rings round a plane’s origin, a branch for each ring, and the rings as circles. |
| Rectangular | P, Sx, Sy, Ex, Ey | C, P | A grid of rectangles on a plane: the cells as outlines, and their corners, a branch for each column. |
| Reduce Point Cloud | C, N, S | C | A cloud thinned to so many of its points, picked at random by a seed and kept in their order. |
| Reverse | V | V | A vector turned to point the other way. |
| Rotate | V, X, A | V | A vector turned about an axis by an angle in radians. |
| Rotate Plane | P, A | Pl | A plane turned about its own z axis by an angle in radians. |
| Scalar Display | F, S, N | D | How strong a field is over a rectangle, as a mesh coloured from black where it is weakest to white where it is strongest. |
| Sort Along Curve | P[ ], C | P, I | Points in the order they come along a curve. |
| Sort Points | P[ ] | P, I | Points in order of x, then y, then z; and where each came from. |
| Spin Force | P, S, R, D, B | F | A field that turns round the normal of a plane, anticlockwise: at full strength within a radius of its origin, and beyond it weaker by the radius over the distance, raised to the decay. A box of bounds keeps it within. |
| Square | P, S, Ex, Ey | C, P | A square grid on a plane: the cells as outlines, and their corners, a branch for each column. |
| Tensor Display | F, S, N | D | A field over a rectangle as short lines: each starts at a point of a grid and runs the way the field points there, longest where the field is strongest. |
| To Polar | P, S | P, T, R | A point as its angle in a plane, its angle above it and its distance from the origin. |
| Triangular | P, S, Ex, Ey | C, P | A grid of triangles on a plane: the cells as outlines, and their middles, a branch for each row. |
| Unit Vector | V | V | A vector made one long, keeping its direction. |
| Unit X | F | V | A vector along X, times a factor. |
| Unit Y | F | V | A vector along Y, times a factor. |
| Unit Z | F | V | A vector along Z, times a factor. |
| Vector 2Pt | A, B, U | V, L | The vector from A to B, one long if Unitize says so, and its length. |
| Vector Addition | A, B, U | V, L | A + B (points or vectors), one long if Unitize says so, and its length. |
| Vector Force | L, B | F | A field that is the same everywhere: the direction and length of a line. A box of bounds keeps it within. |
| Vector Length | V | L | How long a vector is. |
| Vector Subtraction | A, B, U | V, L | A − B, and optionally made one long. |
| Vector XYZ | X, Y, Z | V, L | A vector from x, y and z. |
| XY Plane | O | P | The XY plane through a point. |
| XZ Plane | O | P | The XZ plane through a point. |
| YZ Plane | O | P | The YZ plane through a point. |

## Curve (120)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Arc | P, R, A | A, L | An arc on a plane, by its radius and the angles it runs between, in radians. |
| Arc 3Pt | A, B, C | A, P, R | An arc through three points, the plane it lies in and its radius. |
| Arc SED | S, E, D | A, P, R | The arc from one point to another that leaves the first in a given direction. |
| Bezier Span | A, At, B, Bt | C, L, D | A cubic curve from a point and tangent to a point and tangent; its length. |
| BiArc | S, Ts, E, Te, R | A1, A2, B | Two arcs that join smoothly, from a point and direction to a point and direction; the ratio (between 0 and 1) gives more of the way to the one or to the other. |
| Blend Curve | A, B, Fa, Fb, C | B | A curve that joins the end of one curve to the start of another, keeping position (0), direction (1) or curvature (2). |
| Blend Curve Pt | A, B, P, C | B | A curve from the end of one curve through a point to the start of another. With continuity 0 it is two straight lines; with 1 or more it leaves the first and reaches the second in their own directions. |
| Catenary | A, B, L, G | C | The curve a chain of a given length hangs in between two points. |
| Circle | P, R | C | A circle on a plane. |
| Circle 3Pt | A, B, C | C, P, R | The circle through three points; its plane and its radius. |
| Circle CNR | C, N, R | C | A circle by centre, normal and radius. |
| Circle Fit | P[ ] | C, R, D | The circle that lies closest to a set of points, its radius, and how far the furthest point is from it. |
| Circle TanTan | A, B, P | C | A circle that touches two curves of one plane, its centre as near a guide point as can be. |
| Circle TanTanTan | A, B, C, P | C | A circle that touches three curves of one plane: the one found from a guide point for its centre. |
| Closed | C | C, P | Whether a curve ends where it starts, and whether it does so without a corner. |
| Connect Curves | C[ ], G, L, B | C | Curves joined into one by blends between each end and the next start. |
| Contour | C, P, N, D | C, t | Where a curve crosses planes a set distance apart, square to a direction, starting from a point: a branch for each plane. |
| Contour (ex) | C, P, O[ ], D[ ] | C, t | Where a curve passes through planes that lie level with a base plane: at given heights above it, or at heights that step up by given distances. A branch for each plane; parameters run 0 to 1. |
| Control Points | C | P, W, K | A curve’s control points, their weights, and its knots. |
| Control Polygon | C | C, P | The polyline through a curve’s control points. |
| Curvature | C, t | P, K, C | How sharply a curve bends at a parameter: the point, the curvature vector (towards the centre, 1 ÷ radius long), and the circle that fits the bend. |
| Curvature Graph | C, D, S | H, G | How a curve bends, drawn as hairs: each stands on the curve, pointing away from the centre of its bend, as long as the curvature there times a scale. The graph is the curve through their tips. |
| Curve Closest Point | P, C | P, t, D | The point on a curve nearest a point, how far along the curve it is (0 to 1), and how far away. |
| Curve Data | C[ ], D[ ] | C, O | A list of things kept only where a matching curve is closed (and, from the other output, where it is open). |
| Curve Domain | C, D | C, D | The parameters a curve runs between; with a domain given, the curve made to run between those. |
| Curve Frame | C, t | F | The plane that rides a curve at a parameter: x along the curve, y towards the inside of the bend. |
| Curve Frames | C, N | F, t | Planes riding a curve at equal steps of its length. |
| Curve Middle | C | M | The point half way along a curve, by its length. |
| Curve Nearest Object | C, G[ ] | A, B, I | Of several things, the one a curve comes nearest: the point of the curve, the point of the thing, and which thing it is. |
| Curve On Surface | S, uv[ ], C | C, L, D | A smooth curve on a surface through places given as u and v (the x and y of points); Closed brings it round to the first of them. |
| Curve Proximity | A, B | A, B, D | Where two curves come nearest to each other: the point on each, and the distance. |
| Curve Side | C, P, Pl | S, L, R | Which side of a curve a point is on, looking down a plane’s z axis along the curve’s direction. |
| Curve To Polyline | C, Td, Ta, E-, E+ | P, S | A curve as a polyline that strays from it no further than a tolerance and turns no more than an angle (radians) at each corner, its sides between a least and a greatest length where these are given; and how many sides it has. |
| Dash Pattern | C, Pt[ ] | D, G | A curve cut into dashes and gaps: lengths of dash, gap, dash, gap… repeated along it. |
| Deconstruct Arc | A | B, R, A | An arc or circle as its plane, its radius, and the angles it runs between. |
| Deconstruct Line | L | S, E, D, L | A line as its two ends, its direction and its length. |
| Deconstruct Rectangle | R | B, X, Y | A rectangle as the plane it lies in (its origin at the first corner) and its extent along the plane’s x and y. |
| Derivatives | C, t | P, 1 | The point of a curve at a parameter and its first derivative there: the direction and speed of travel. |
| Describe Curve | C | D | A curve in words: what it is, its degree and how many control points it has, and whether it is closed. |
| Discontinuity | C, L | P, t | Where a curve breaks off: at a corner (level 1), or also where only its bending changes at once (level 2). The points and the parameters. |
| Divide Curve | C, N, K | P, T, t | Points along a curve at equal steps of its length, with the directions and parameters there. A closed curve gives as many points as pieces, an open one one more. With Kinks its corners are among them. |
| Divide Distance | C, D | P, T, t | Points along a curve each a set distance from the last, measured straight across. |
| Divide Length | C, L | P, T, t | Points along a curve a set length apart, with the directions and parameters there. |
| Ellipse | P, R1, R2 | E, F1, F2 | An ellipse on a plane, by its two radii; and its two foci. |
| End Points | C | S, E | Where a curve starts and ends. |
| End Tangents | C | S, E | The direction a curve leaves its start in and arrives at its end in. |
| Evaluate Curve | C, t | P, T, A | The point and tangent at a fraction (0 to 1) along a curve, and the angle there between the way in and the way out, in radians: 0 except at a corner. |
| Evaluate Length | C, L, N | P, T, t | The point a length along a curve (or a fraction of its length), with the direction and parameter there. |
| Explode | C, R | S, V | A curve as its pieces between corners, and the corners. |
| Extend Curve | C, T, L0, L1 | C | A curve made longer at its start and its end, on as a line (0), an arc (1) or smoothly (2). |
| Extremes | C, P | H, L | The highest and lowest points of a curve, as measured up a plane’s z axis. |
| Fair Curve | C, T, P | C | A curve with its small wobbles smoothed out, no control point moving further than a tolerance. |
| Fillet | C, R | C | A polyline with every corner rounded by an arc of one radius. |
| Fillet at Parameter | C, t, R | C, t | A polyline with one corner, the one nearest a parameter (a fraction of the curve), rounded by an arc; and where along the new curve the middle of the arc lies. |
| Fillet Distance | C, D | C | A polyline with every corner rounded by the arc that leaves its two sides a set distance from the corner. |
| Fit Curve | C, D, Ft | C | A smooth curve of a given degree that follows another within a tolerance, with as few control points as will do. |
| Fit Line | P[ ] | L | The straight line that lies closest to a set of points, as long as the points reach. |
| Flip Curve | C, G | C, F | A curve turned round; with a guide, only if it runs against it. Whether it was turned. |
| Geodesic | S, A, B | G | The shortest way over a surface from one point to another. |
| Helix | C, R, P, T | H | A helix about the upright through a point: its radius, the rise of one turn, and the number of turns. |
| Horizontal Frame | C, t | F | A level plane at a parameter of a curve, with its x axis along the curve as seen from above. |
| Horizontal Frames | C, N | F, t | Level planes along a curve at equal steps of its length. |
| InCircle | A, B, C | C, P, R | The circle inside a triangle that touches all three sides; its plane and radius. |
| InEllipse | A, B, C | E, P | The largest ellipse that fits inside a triangle: it touches each side at its middle, and its centre is the triangle’s centroid. |
| Interpolate | V[ ], D, P, K | C, L, D | A smooth curve through points; Periodic runs on round to the first of them without a kink. The knots are spaced evenly (0), by the distance from point to point (1) or by the root of it (2). |
| Interpolate (t) | V[ ], Ts, Te, K | C, L, D | A smooth curve through points that sets out along one direction and arrives along another. The knots are spaced evenly (0), by the distance from point to point (1) or by the root of it (2). |
| Interpolate at Parameters | V[ ], t[ ], D | C | A curve through points, each reached at a parameter given for it. |
| Interpolate Closed | V[ ], D | C, L | A smooth closed curve through points. |
| Iso Curve | S, uv | U, V | The two curves of a surface that pass through a place on it: along u and along v. |
| Join Curves | C[ ], P, T | C | Curves that touch end to end, made into as few curves as may be; Preserve joins only those that run on the same way round. |
| Kinky Curve | V[ ], D, A | C, L, D | A curve through points that is smooth where they run on gently and has a corner wherever they turn by more than an angle (in radians). |
| Knot Vector | N, D, P | K | The knots of a curve of so many control points and a degree, as this app counts them (points + degree + 1 of them): held at the ends, or evenly spaced throughout for a periodic curve. |
| Length | C | L | The length of a curve. |
| Length Domain | C, D | L | The length of the part of a curve between two parameters (0 to 1). |
| Length Parameter | C, P | L-, L+ | How long a curve is up to a parameter, and from there on. |
| Line | A, B | L | A line from A to B. |
| Line 2Plane | L, A, B | L | The part of a line, run on as far as need be, that lies between two planes. |
| Line 2Pt Length | S, T, L | L | A line from a point towards another, of a set length. |
| Line 4Pt | L, A, B, C, D | L | The part of a line, run on as far as need be, that four points span when each is moved square onto it. |
| Line SDL | S, D, L | L | A line from a start, a direction and a length. |
| Modified Arc | B, R, A | A | An arc like another but with a different radius, or running between different angles (in radians, from its plane’s x), or both. |
| Nurbs Curve | V[ ], D, P | C, L, D | A curve with these control points; Periodic runs on round to the first of them without a kink. Its length and its domain. |
| Nurbs Curve PWK | P[ ], W[ ], K[ ] | C, L, D | A curve from its control points, their weights and its knots. The knots may be counted as this app does (points + degree + 1) or as Rhino does (two fewer); without knots it is of degree 3, held at its ends. |
| Offset Curve | C, D, P, K | C | A curve a set distance to one side of another, in a plane (a negative distance goes to the other side). |
| Offset Curve Loose | C, D, P | C | A curve offset by moving its control points sideways in a plane (to the right of the way the curve runs, seen against the plane’s normal): quick, with as many control points as before, and only roughly the distance away. |
| Offset on Srf | C, D, S | C | A curve on a surface offset sideways over the surface by a distance, measured along the surface. |
| Perp Frame | C, t | F | The plane square to a curve at a parameter. |
| Perp Frames | C, N | F | Planes square to a curve at equal steps of its length, turning as little as they can from one to the next. |
| Planar | C | p, P, D | Whether a curve lies flat; the plane it lies in (or nearest to), and how far it strays from it. |
| Point In Curve | P, C | R, P' | Whether a point lies inside a closed flat curve: 0 outside, 1 on it, 2 inside; and the point as laid on the curve’s plane. |
| Point In Curves | P, C[ ] | R, I, P' | Whether a point lies within any of several closed curves: 0 outside them all, 1 on one of them, 2 inside one; which curve that is (-1 for none); and the point moved onto its plane. |
| Point On Curve | C, t | P | The point a fraction of the way along a curve’s parameter: 0 at its start, 1 at its end. |
| PolyArc | V[ ], T, C | A | Arcs in a chain through points, each leaving its point the way the one before reached it; the first leaves the way a tangent says, or straight for the second point when none is given. Closed adds an arc back to the start. |
| Polygon | P, R, S, Rf | P, L | A regular polygon on a plane, its corners rounded if a radius is given; its length too. |
| Polygon Center | P | Cv, Ce, Ca | Three middles of a closed polyline: of its corners, of its sides (weighted by length), and of its area. |
| Polygon Edge | E0, E1, P, S | P, C | A polygon of equal sides with one side given by its two ends; a third point says which side of that edge the polygon lies on, and in which plane. |
| Polyline | V[ ], C | Pl | Straight segments through points. |
| Polyline Collapse | P, t | Pl, N | A polyline with its sides shorter than a tolerance taken out, each drawn together to its middle; and how many were. |
| Project | C, B, D | C | A curve sent along a direction onto a surface, a solid or a mesh, or laid flat on a plane: what it leaves there. |
| Pull Curve | C, S | C | A curve drawn onto a surface: each point of it moved to the nearest point of the surface. |
| Rebuild Curve | C, D, N, T | C | A curve with a set number of control points; Tangents keeps the way it sets out and arrives. |
| Rectangle | P, X, Y, R | R, L | A rectangle on a plane: centred on its origin when its size each way is a number, or between the two ends of a domain. A radius rounds its corners. Its length too. |
| Rectangle 2Pt | P, A, B, R | R, L | A rectangle on a plane between two opposite corners, with its corners rounded if a radius is given; and its length. |
| Rectangle 3Pt | A, B, C | R, L | A rectangle with one side from a first point to a second, reaching as far to the side as a third point lies from that line. |
| Reduce | P, T | P, R | A polyline with the corners that matter least left out, straying no further than a tolerance; and how many were left out. |
| Seam | C, t | C | A closed curve made to start and end at another parameter. |
| Segment Lengths | C | Sl, Sd, Ll, Ld | The shortest and the longest side of a polyline, and where they are. |
| Shatter | C, t[ ] | S | A curve cut into pieces at parameters. |
| Simplify Curve | C, t, a | C, S | A curve put more simply where it can be: a straight one as a line, a round one as a true arc, a polyline without the corners that turn by less than an angle. It says whether anything changed. |
| Smooth Polyline | P, S, T | P | A polyline with each corner drawn towards the middle of its neighbours, a number of times. |
| Spiral | P, R0, R1, H, T | S | A spiral on a plane, from one radius to another over a number of turns, rising to a height. |
| Star | P, R, r, N | S | A star on a plane: how many points, and how far the tips and the dents are from the middle. |
| Sub Curve | C, D | C | The part of a curve between two parameters. |
| Tangent Arcs | A, B, R | A, B | The two arcs of a given radius that touch two circles from outside, one on each side of the line between their centres. |
| Tangent Curve | V[ ], T[ ], B, D | C, L, D | A curve through points that passes each in a given direction. The blend says how far it holds to each direction, as a part of the distance to the next point; the degree is 3, or 5 for a curve that is also straight at the points. |
| Tangent Lines | P, C | T1, T2 | The two lines from a point that touch a circle; the point is moved onto the circle’s plane. |
| Tangent Lines (Ex) | A, B | T1, T2 | The two lines that touch two circles from outside, both circles on one side of each line. |
| Tangent Lines (In) | A, B | T1, T2 | The two lines that touch two circles and cross between them. |
| Torsion | C, t | P, T | How fast a curve twists out of its own plane at a parameter (0 to 1): nought for a flat curve. |
| Tween Curve | A, B, F | T | A curve between two curves: at factor 0 it is the first, at 1 the second. |

## Surface (67)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| 4Point Surface | A, B, C, D | S | A surface between four corners (or three: a triangle). |
| Area | G | A, C | The area of a surface, a solid, a mesh or a closed flat curve, and the middle of that area. |
| Box Corners | B | A, B, C, D, E, F, G, H | The eight corners of a box: round the foot from the lowest corner, then the four above them. Anything that is not a box is taken as the box round it. |
| Box Properties | B | C, D, A, V, d | The centre of a box, the diagonal from its lowest corner to its highest, the area of its six sides, its volume, and how many of its three sizes are nought. |
| Box Rectangle | R, H | B | A box standing on a rectangle, so high. |
| Control Point Loft | C[ ], D | S | A surface whose control points are those of the curves: it is drawn towards the curves without passing through any but the first and last. |
| Copy Trim | S, T | S | A surface trimmed as a face of another is: the borders of the face are carried over by their places in u and v, so a hole a third of the way across the one is a third of the way across the other. |
| Deconstruct Box | B | P, X, Y, Z | A box as the plane it stands on and its extent along the plane’s x, y and z. |
| Developable Loft | A, B | S | A surface between two curves that can be unrolled flat without stretching. |
| Dimensions | S | U, V | About how far a surface runs along u and along v: the lengths of its middle curves. |
| Divide Surface | S, U, V | P, N, uv | A grid of points on a surface, a branch for each row, with the way the surface faces at each and its place in u and v (shares from 0 to 1). |
| Domain Box | B, X, Y, Z | B | A box on a plane by its extent along the plane’s x, y and z. |
| Edge Surface | A, B, C, D | S | A surface from two, three or four edges. |
| Evaluate Box | B, U, V, W | Pl, I | A place in a box by fractions of its three sizes (0 to 1 lies within it): the box’s plane moved there, and whether the place is inside the box. |
| Evaluate Surface | S, uv | P, N, U, V, F | What a surface is like at a place on it, given as a point whose x and y are u and v (0 to 1): the point, the normal, the ways u and v run, and the frame of the three. |
| Extend Surface | S, E, L | S | A surface carried on beyond one of its four edges (0 and 1 where u starts and ends, 2 and 3 where v does). |
| Extrude | B, D | E | A curve pulled along a vector. |
| Extrude Along | B, C | E | A curve drawn out along another curve: the surface it sweeps as it is carried along the path without turning. |
| Extrude Linear | P, Po, A, Ao | E | A curve drawn out straight along a line. Given a plane for the curve and one for the line, the curve is first carried from the one to the other. |
| Extrude Point | B, P | E | A curve drawn in to a point: a cone on any base. |
| Fit Loft | C[ ], D, T | S | A surface through curves, then put more simply: with as few control points as keep it within a tolerance of the loft. |
| Fit Surface | S, T, D | S | A simpler surface that follows another within a tolerance. |
| Flip | S, G | S, R | A surface with its normals turned to point the other way; with a guide (another surface, or a direction), only if they point against it. Whether it was turned. |
| Fragment Patch | B | P | A closed polyline filled with flat three-sided faces, joined into one polysurface. |
| Is Planar | S | p, P | Whether a surface is flat, and the plane it lies in (or nearest to). |
| Iso Curves | S, U, V | U, V | Curves of a surface at equal steps of u and of v. |
| Isotrim | S, D | S | The part of a surface within a domain of its u and v (0 to 1 each way), as Divide Domain² gives them. |
| Loft | C[ ], S, O | L | A surface through curves. Loft Options, wired into Options, says more about how it is made. |
| Loft Options | Cl, Ad, Rb, Rf, T | O | How a loft is to be made, for the Options input of Loft: closed back to its first curve; rebuilt with so many control points across; refitted within a tolerance; and its type, 0 normal (through the curves), 1 loose (drawn towards them), 3 straight between them. Types 2 and 5 are made as 0. |
| Mesh from SubD | S, D | M | The smooth surface of a SubD as a mesh of four-sided faces: its cage divided so many times (the density). |
| MultiPipe | C[ ], N[ ], SP[ ], E, SS, S, KA, CF, Cp | P | A SubD of round pipes along a net of curves, with smooth joints where they meet. One size serves everywhere; with points, each place on the net takes the size of the point nearest to it. Offset: how far a pipe stops short of a joint, as a part of what the joint needs. Strut size: how thick a pipe is halfway, as a part of its ends. Segment: the length of a piece along a bent pipe (0 for a fitting one). Kink angle: how sharp a bend must be to be a joint (radians). Cube fit: how nearly in line (0 to 1) two pipes must be to run through a joint as one. Caps: 0 open, 1 flat, 2 round. |
| Network Surface | U[ ], V[ ] | S | A surface through curves that run one way and curves that cross them. |
| Offset Surface | S, D | S | A surface a set distance from another, along its normals. |
| Offset Surface Loose | S, D | S | A surface offset by moving its control points along the way it faces: quick, with as many control points as before, and only roughly the distance away. |
| Osculating Circles | S, uv | P, C1, C2 | The two circles that fit a surface best at a place (fractions of its u and v): one where it bends most, one where it bends least, each square to the other. Where it does not bend at all there is no circle. |
| Plane Surface | P, X, Y | S | A flat rectangle on a plane. |
| Plane Through Shape | P, S, I | S | A flat four-sided surface in a plane, large enough to reach past a shape on every side when the shape is seen square to the plane, and further by an inflation. |
| Point in Trim | S, P | I | Whether a place on a face, given by fractions of its u and v as the x and y of a point, lies on what is left of the face after its trims. |
| Principal Curvature | S, uv | F, C1, C2, K1, K2 | How a surface bends at a place (fractions of its u and v): a frame there, the greatest and the least curvature, and the directions they lie in. |
| Quad Sphere | B, R | S | A sphere made of six four-sided patches, as a box blown round. It is a true sphere: each patch lies on it exactly. |
| Rail Revolution | P, R, A, S | S | A curve turned round an axis while a rail leads it: at each place round, the curve stands as far from the axis as the rail does there. With Scale it grows and shrinks in height by as much. |
| Rebuild Surface | S, U, V | S | A surface with a set number of control points. |
| Retrim | S, T | S | A surface trimmed by the borders of a face of another, where they are in space: each border is pulled onto the surface and cuts it there. |
| Reverse Surface | S, U, V | S | A surface with its u direction, its v direction or both turned round. Turning one of them round turns the way the surface faces. |
| Revolution | C, A, D | S | A curve turned round an axis (a line). |
| Ruled Surface | A, B | S | The surface of straight lines between two curves. |
| SubD Control Polygon | S | M | The cage of a SubD as a mesh. |
| SubD Edge Tags | S, E[ ], T | S | A SubD with some edges of its cage made creases (tag 1) or smooth again (tag 0). Edges are named as SubD Edges names them, or by their place in its list. |
| SubD Edges | S | L, T, I | The edges of the cage of a SubD as lines, whether each is smooth or a crease, and the name of each: the numbers of its two corners. |
| SubD from Mesh | M, Cr, Co, I | S | A SubD with a mesh as its cage: the smooth surface the mesh’s faces pull towards. Creases: 0 none, 1 the open edges stay sharp, 2 also edges whose faces do not share their corners. Corners: 1 for the corners of an open sheet to stay pointed, 0 to round them off. Interpolate: the smooth surface runs through the corners of the mesh instead. |
| SubD Fuse | A, B, O, S | S | Two closed SubDs made one: joined (option 0), only what both hold (1), or the first less the second (2). They are joined as meshes of their smooth surfaces, and the result is the cage of a new SubD; smoothing divides them finer first. |
| SubD to Brep | S | B | The smooth surface of a SubD as a polysurface of NURBS patches, a solid when the SubD is closed. |
| SubD Vertex Tags | S, V[ ], T | S | A SubD with some corners of its cage made sharp corners (tag 2: every edge that meets there becomes a crease) or smooth again (tag 0: none of them is). Corners are numbered as SubD Vertices lists them. A crease through a corner is made with SubD Edge Tags. |
| SubD Vertices | S | P, L, T | The corners of the cage of a SubD, where each ends up on the smooth surface, and whether it is smooth, on a crease, or a corner (three creases or more meet there). |
| Sum Surface | A, B | S | One curve carried along another without turning. |
| Surface Closest Point | P, S | P, uvP, D | The point of a surface nearest to a point, its u and v there (as fractions), and the distance. |
| Surface Curvature | S, uv | F, G, M, K1, K2 | How a surface bends at fractions of its u and v: a frame there, the Gaussian curvature (the product of the two principal curvatures) and the mean (their average). |
| Surface Edges | S | E | The four edges of a surface, as curves. |
| Surface Frames | S, U, V | F, uv | Planes on a surface at a grid of places, each with its z along the surface’s normal: a branch for each row. |
| Surface From Points | P[ ], U, I | S | A surface through a grid of points, row by row; or, without Interpolate, one that has them for its control points. |
| Surface Normal | S, u, v | P, N | The point of a surface at fractions of its u and v, and the direction the surface faces there. |
| Surface Points | S | P, W, U, V | A surface’s control points row by row, their weights, and how many there are each way. |
| Sweep1 | R, S[ ] | S | Sections carried along a rail: each counts where it stands on the rail, and the surface goes smoothly from one to the next. |
| Sweep2 | R1, R2, S[ ], H | S | Sections carried between two rails, stretched to span them; with Same Height on, they are stretched across only. |
| Transpose Surface | S | S | A surface with its u and v directions changed over. |
| Unroll | S, P | S, C | A surface laid out flat on a plane, with its outline (true to size only for surfaces that bend one way). |
| Untrim | S | S | The whole surfaces under the faces of a polysurface, their trims taken off. |

## Solid (47)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Area Moments | G | A, C, I, S, G | The area of a surface, solid or mesh, its centre, its moments of inertia about the world’s axes through that centre, its products of inertia (xy, yz, zx), and its radii of gyration. |
| Boundary Surfaces | E[ ] | S | Flat faces filling closed flat curves; curves inside others become holes. |
| Bounding Box | C[ ], P | B, Min, Max, S | The box, square to a plane (the world’s when none is given), that just holds some geometry: the box (a flat sheet when all of it lies in one plane), its two opposite corners, and its size each way. |
| Box 2Pt | A, B, P | B | A box between two opposite corners, square to a plane (the world’s when none is given). |
| Brep &#124; Brep | A, B | C, P | Curves where two surfaces or solids meet, and points where curves cross them. |
| Brep Closest Point | P, B | P, N, D | The point of a polysurface nearest a point, the way its face looks there, and how far it is. |
| Brep Edges | B | En, Ei, Em | The edges of a polysurface by kind: open ones (on one face), those between two faces, and those shared by more. |
| Brep Join | S[ ] | B, C | Surfaces joined (and closed into a solid when they can be). |
| Brep Topology | B | FF, FE, EF | How the faces and edges of a polysurface hang together: for each face the faces it touches and the edges round it, for each edge the faces that use it (all by number). |
| Brep Wireframe | B, D | W | The wires a polysurface is drawn with: its edges, and across each face so many curves each way (the density), cut where the face ends to within a sixteenth of each curve. |
| Cap Holes | B | B | Flat openings of a polysurface filled, closing it into a solid where it can. |
| Cap Holes Ex | B | B, C, S | A polysurface with its flat openings filled: the result, how many caps were made, and whether it is now a solid. |
| Center Box | B, X, Y, Z | B | A box centred on a plane’s origin. |
| Chamfer Edges | B, D | B | A solid with every edge cut off flat to a distance. |
| Check Brep | B | V, S, F, E, N | What a polysurface is made of: whether it is sound and a closed solid, and how many faces, edges and open edges it has. |
| Cone | B, R, L | C, T | A cone on a plane. |
| Convex Edges | B | Cv, Cc, Mx | The edges of a polysurface between two faces, by how the faces meet there: bulging out (convex), folding in (concave), or one along part of the edge and the other along the rest (mixed). Edges where the faces run on smoothly are in none of the three. |
| Cylinder | B, R, L | C | A cylinder on a plane. |
| Deconstruct Brep | B | F, E, V | The faces of a surface or polysurface, its edges as curves, and its corners. |
| Edges from Directions | B, D[ ], R, t | E, I | The straight edges of a polysurface that run along any of some directions, to within an angle (radians). Reflex takes edges that run the opposite way as well. |
| Edges from Faces | B, P[ ] | E, I | The edges of the faces of a polysurface that lie nearest some points. |
| Edges from Length | B, L-, L+ | E, I | The edges of a polysurface whose length lies between a least and a most. |
| Edges from Linearity | B, L | E, I | The edges of a polysurface that are straight, or those that are not. |
| Edges from Points | B, P[ ], V, t | E, I | The edges of a polysurface that pass through some points: through at least so many of them (the valence), to within a tolerance. |
| Extrude Capped | B[ ], D | E | Closed flat curves pulled along a vector into solids. |
| Fillet Edges | S, R, E[ ] | B | The edges of a solid rounded: those whose numbers are given, or all of them. |
| Merge Faces | B | B, N0, N1 | Faces that lie on the same surface made one face again; and how many there were before and after. |
| Offset Brep | B, D, S | B | A surface or polysurface moved off along its normals; or, thickened, made a solid that deep. |
| Patch | C[ ], P[ ], S | P | A surface fitted to curves round its edge and to points it should pass through. |
| Pipe | C, R, E | P | A round tube along a curve. Its ends are left open (0 or None), closed flat (1 or Flat) or round (2 or Round). |
| Pipe Variable | C, t[ ], R[ ], E | P | A pipe along a curve whose radius changes: the radii are given at places along the curve (0 to 1), and the pipe swells and narrows smoothly between them. Caps closes its ends. |
| Point In Brep | B, P, S | I | Whether a point lies inside a closed solid (judged on the triangles the solid is drawn with); one on its skin is inside unless Strict says otherwise. |
| Point in Breps | B[ ], P, S | I, i | Whether a point lies within any of several solids, and the first it lies within (-1 for none). Strict leaves out points on the skin. |
| Region Difference | A[ ], B[ ], P | R | The outline of closed flat curves with others cut out of them. A plane given is what they are laid flat on first. |
| Region Intersection | A[ ], B[ ], P | R | The outline of what two sets of closed flat curves both cover. A plane given is what they are laid flat on first. |
| Region Union | C[ ], P | R | The outline of closed flat curves taken together. A plane given is what they are laid flat on first. |
| Shape in Brep | B, S | R | How a shape lies to a solid: 0 outside it, 1 crossing its skin, 2 inside it. |
| Solid Difference | A, B[ ] | R | A minus B. |
| Solid Intersection | A, B[ ] | R | Where A and B overlap. |
| Solid Union | B[ ] | R | Solids joined into one. |
| Sphere | B, R | S | A sphere standing round the origin of a plane (or round a point). |
| Sphere 4Pt | P1, P2, P3, P4 | C, R, S | The sphere through four points. |
| Sphere Fit | P[ ] | C, R, S | The sphere that fits a set of points best. |
| Split Brep | B, C | P | A surface, polysurface or curve cut into pieces by another (curves cut straight down, along Z). |
| Torus | B, R, r | T | A ring on a plane: the radius of the ring and of its tube. |
| Volume | G | V, C | The volume of a closed solid or mesh, and the middle of that volume. |
| Volume Moments | G | V, C, I, S, G | The volume of a solid or closed mesh, its centre, its moments of inertia about the world’s axes through that centre, its products of inertia (xy, yz, zx), and its radii of gyration. |

## Mesh (77)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Align Vertices | M, T | R, N | A mesh whose corners that lie within a distance of each other are moved to one place, without being joined; and how many were moved. |
| Blur Mesh | M, I | M | The colours of a mesh evened out: each corner moves to the mean of its own colour and its neighbours’, so many times over. |
| Construct Mesh | V[ ], F[ ], C[ ] | M | A mesh from its corners, its faces (from Mesh Triangle and Mesh Quad, or as corner numbers, three for each triangle) and, when given, colours for the corners. |
| Convex Hull | P[ ], Pl | H, Hz, I | The smallest shape without dents that holds a set of points as seen on a plane: as a polyline on the plane, as one through the points themselves, and the places of those points in the list. |
| Convex Hull 3D | P[ ] | H | The smallest shape without dents that holds a set of points in space, as a mesh. |
| Cull Faces | M, P[ ] | M | A mesh with triangles left out by a pattern of true (keep) and false, repeated along its faces. |
| Cull Vertices | M, P[ ], S | M | A mesh with corners left out by a pattern of true (keep) and false, repeated along them; the faces that used them go too. With Shrink a four-sided face that loses one corner becomes a triangle. |
| Deconstruct Face | F | A, B, C, D | The corners of a face of a mesh, as their numbers; the fourth is a null when the face has three. |
| Deconstruct Mesh | M | V, F, C, N | The corners of a mesh, its faces (for Deconstruct Face or Construct Mesh), the colours of its corners when it has any, and the way it faces at each of them. |
| Delaunay Edges | P[ ], Pl | C, E | The edges of the triangles joining points as seen on a plane, and for each point the places of those it is joined to, in a branch of its own. |
| Delaunay Mesh | P[ ], Pl | M | Triangles joining points as seen on a plane, none thinner than it need be. |
| Delete Faces | M, I[ ] | M | A mesh without some of its faces, given by their numbers. |
| Delete Vertices | M, I[ ], S | M | A mesh without some of its corners, given by their numbers; the faces that used them go too. With Shrink a four-sided face that loses one corner becomes a triangle. |
| Disjoint Mesh | M | M | A mesh as its separate pieces. |
| Exposure | S, R[ ], E[ ], L | E, R | How much light each corner of a mesh gets: the energies of the rays that reach it (each ray by the way it travels), the mesh standing in its own light. With Lambertian a ray counts for less the more it slants. |
| Face Boundaries | M | B | Each triangle of a mesh as a closed polyline. |
| Face Circles | M | C, R | The circle through the corners of each triangle of a mesh, and how far the triangle is from equal-sided: 1 for one that is, more the thinner it gets. |
| Face Normals | M | C, N | The middle of each triangle of a mesh, and the way it faces. |
| Facet Dome | P[ ], B, R | P, D | A dome of flat facets: one touches a sphere at each of some points, cut back to where its neighbours begin. The sphere is the one that fits the points best, unless its radius is given. A box cuts off what reaches past it. |
| Fill Mesh Holes | M | M | A mesh with its holes closed by triangles. |
| Flip Mesh | M | M | A mesh turned inside out. |
| Mesh Area | M | A | The area of all a mesh’s triangles. |
| Mesh Box | B, X, Y, Z | M | A box as a mesh of four-sided faces, so many along each of its sides. |
| Mesh Brep | B, T, S | M | A solid or polysurface as triangles that stray from it no further than a tolerance. Settings, from one of the Settings components, say more and go before it. |
| Mesh Closest Point | P, M | P, I, D, Pa | The point of a mesh nearest to a point, which triangle it is on, the distance, and the place on the mesh as Mesh Eval reads it. |
| Mesh Colours | M, C[ ] | M | A mesh with colours for its corners, given in their order and repeated when there are fewer; between corners the colours blend. |
| Mesh Cylinder | B, R0, R1, H, N, C | M | A cylinder (or cone, with two radii) of triangles. |
| Mesh Difference | A, B | R | A closed mesh with another cut out of it. |
| Mesh Edges | M | E1, E2, E3, E | The edges of a mesh by how many faces meet at each: one (its open border, as polylines round each opening), two, or more; and all of them. |
| Mesh Eval | M, P | P, N, C | A place on a mesh, as Mesh Closest Point gives it (12[0.2;0.3;0.5]: the triangle, and how much of each of its corners): the point, the way the mesh faces there, and its colour. |
| Mesh Extrude | M, D | M | A mesh pulled along a vector into a closed shape. |
| Mesh Icosphere | B, R, L | M | A ball of triangles all nearly alike, from an icosahedron divided a number of times. |
| Mesh Inclusion | M, P, S | I | Whether a point lies inside a closed mesh; one on its skin is inside unless Strict says otherwise. |
| Mesh Intersection | A, B | R | What two closed meshes both hold. |
| Mesh Join | M[ ] | M | Several meshes made one; their colours stay when all of them have some. |
| Mesh Plane | B, W, H | M, A | A rectangle as a mesh of four-sided faces, so many along its width and its height; and its area. A plane is taken as a rectangle of ten by ten round its origin. |
| Mesh Quad | A, B, C, D | F | A face of four corners, by their numbers, for Construct Mesh. |
| Mesh Shadow | M, L, P | O | The outline of the shadow a mesh throws on a plane, holes and all, the light falling along a direction. |
| Mesh Sphere | B, R, U, V | M | A ball of triangles in rows and columns, like a globe. |
| Mesh Sphere Ex | B, R, C | M | A sphere as a mesh of four-sided faces, so many across each of the six sides of a box blown round. |
| Mesh Split Plane | M, P | A, B | A mesh cut in two by a plane: what lies on the side its normal points to, and what lies on the other. The cut is left open. |
| Mesh Spray | M, P[ ], C[ ] | M | A mesh coloured from coloured points: each corner takes the mix of their colours, each point counting for one over its distance squared. |
| Mesh Surface | S, U, V, H, Q | M | A surface as a mesh of four-sided faces, so many each way. With Equalize they are spread to be about as long as each other along the surface, instead of by its own u and v. |
| Mesh Torus | B, R, r, N, n | M | A ring of triangles. |
| Mesh Triangle | A, B, C | F | A face of three corners, by their numbers, for Construct Mesh. |
| Mesh Union | A, B | R | Two closed meshes made one, with what was inside both taken out. |
| Mesh Volume | M | V, C, c | The volume a closed mesh holds, the middle of that volume, and whether the mesh is closed. |
| MetaBall | P[ ], Pl, X, A | I | Drops that run together where they come near: the closed curves on a plane where the pull of all the points, each weakening with the square of the distance, is as strong as it is at a given point. The accuracy is the size of the grid they are looked for on. |
| MetaBall(t) | P[ ], Pl, T, A | I | Drops that run together where they come near: the closed curves on a plane where the pull of all the points, each weakening with the square of the distance, comes to a threshold. |
| MetaBall(t) Custom | P[ ], C[ ], Pl, T, A | I | Drops that run together where they come near, each point pulling with a charge of its own: the closed curves on a plane where the pulls, each weakening with the square of the distance, come to a threshold. A negative charge pushes the others back. Accuracy is the size of the squares the curves are looked for in; without it they fit the size of the whole. |
| Occlusion | S[ ], O[ ], R[ ] | H, O | What stands in the way of looking out from some points: along how many of the directions given the view is blocked, and, a branch for each point, whether it is for each direction. |
| OcTree | P[ ], S, G | B, P | Points shared out among boxes: a box with more than so many points (the group) is cut into eight, and so on down. With Square the boxes are cubes. The points of each box are a branch; boxes without points are left out. |
| Offset Mesh | M, D, S | M | A mesh moved off along its normals; or, as a solid, with the space between closed. |
| Proximity 2D | P[ ], Pl, G, R-, R+ | L, T | For each point, lines to the points nearest it as seen on a plane: no more than so many (the group), and only those between a least and a most distance. A branch for each point, and beside it the places of those points in the list. |
| Proximity 3D | P[ ], G, R-, R+ | L, T | For each point, lines to the points nearest it: no more than so many (the group), and only those between a least and a most distance. A branch for each point, and beside it the places of those points in the list. |
| Quad Remesh | G, S | M | A surface, polysurface, mesh or SubD made again as a mesh of four-sided faces, about a thousand unless the settings say otherwise. A single surface is cut along its own lines; a closed shape by a grid, its sharp edges kept; an open one is made of even triangles first, which are paired and cut. |
| Quad Remesh Settings | T, L | S | How Quad Remesh is to work: for about so many faces, or for faces of a size (which goes before the number when it is more than nought). |
| Quadrangulate | M, A, R | M, N | A mesh whose triangles are paired into four-sided faces where two lie nearly flat together (within an angle, in radians); the squarest pairs come first, and none more oblong than the ratio of its two diagonals allows (0 for any). And how many pairs were made. |
| QuadTree | P[ ], Pl, S, G | Q, P | Points, seen on a plane, shared out among rectangles: one with more than so many points (the group) is cut into four, and so on down. With Square they are squares. The points of each are a branch; rectangles without points are left out. |
| Reduce Mesh | M, K | M | A mesh with fewer triangles: the share to keep, from 0 to 1. |
| Settings (Custom) | D, A, E-, E+ | S | How a solid is to be made a mesh, for Mesh Brep: how far the triangles may stray from it, the angle between neighbours on round faces (radians; 0 leaves it to go with the distance), and the shortest and longest edges allowed (0 for no limit). |
| Settings (Quality) | - | S | Settings for a smooth mesh, for Mesh Brep: triangles that stray no further than a four-thousandth of the shape’s size, five degrees between neighbours on round faces. |
| Settings (Speed) | - | S | Settings for a rough mesh made quickly, for Mesh Brep: triangles that stray up to a hundredth of the shape’s size, thirty degrees between neighbours on round faces. |
| ShrinkWrap | G[ ], L, O, S | M | One closed mesh wrapped round everything given (surfaces, solids, meshes even when open or in pieces, SubDs, points and clouds): its faces of a size, its skin a distance outside them, smoothed so many times. |
| Simple Mesh | B | M | A solid or polysurface of flat faces with straight edges as a mesh with as few faces as will do: one for each face of three or four corners, triangles for the rest. |
| Smooth Mesh | M, S, N, I, L | M | A mesh with each corner drawn towards the middle of its neighbours, a number of times; none further than a limit, if one is given. |
| Subdivide Mesh | M, N | M | A mesh with every triangle cut into four. |
| Substrate | B, N, A[ ], D, S | S | The pattern of cracks in drying ground: lines that grow within a flat border, each from somewhere on an earlier one and square to it give or take a deviation (radians), until it meets another line or the border. The first lines take the angles given. The same seed gives the same pattern. |
| Triangulate | M | M, N | A mesh whose faces of four and more corners are cut into triangles, and how many were. |
| TriRemesh | G, L, I, A | M, D | A surface, solid, mesh or SubD made again as a mesh of nearly equal-sided triangles with edges of a length. Open edges, and edges where the shape turns by more than an angle (radians), stay where they are. The dual is the mesh with a corner in the middle of every triangle. |
| Unify Mesh | M | M | A mesh with all its triangles facing the same way as their neighbours. |
| Unweld Mesh | M, A | M | A mesh whose faces no longer share corners where they meet at more than an angle (radians), so that its creases show sharp; at 0 every face stands by itself. |
| Voronoi | P[ ], R, B, Pl | C | The cell of each point: all of a plane that is nearer to it than to any other, within a boundary (a closed flat curve, or a rectangle well round the points when none is given) and within a radius of the point, if one is given. |
| Voronoi 3D | P[ ], B | C, B | The cell of each point in space: all of a box that is nearer to it than to any other; and whether the cell reaches the sides of the box. Without a box, one a little larger than the points is taken. |
| Voronoi Cell | P, N[ ], B | C | The cell of one point among its neighbours: all of a box that is nearer to it than to any of them. Without a box, one a little larger than the points is taken. |
| Voronoi Groups | B, G1[ ], G2[ ], G3[ ] | D1, D2, D3 | Cells within cells: a flat border without inward corners is shared out among a first group of points, each of those cells among the points of a second group that lie in it, and each of those among a third. |
| Weld Mesh | M, A | R | A mesh whose faces share their corners again wherever they meet at no more than an angle (in radians): shaded as one smooth surface there. |

## Intersect (42)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Boundary Volume | B[ ] | S | The solid that surfaces and polysurfaces shut in between them; what sticks out beyond it is trimmed away. |
| Box Slits | B[ ], G | B, T | Plates that cross made to slot together: where two boxes meet, a slit is cut half way through each, from opposite ends. The gap makes the slits so much wider and deeper. The second answer says which boxes each one meets. |
| Brep &#124; Curve | B, C | C, P | Where a curve passes through a solid or surface: the points, and any stretches where it runs along it. |
| Brep &#124; Line | B, L | C, P | Where a line, carried on without end, goes through a solid or surface: the points, and any stretches where it runs along it. |
| Brep &#124; Plane | B, P | C, P | The curves in which a plane cuts a solid or surface. |
| Clash | A[ ], B[ ], D, L | P, R, i, j | Where things of one set come nearer to things of another than a distance: a place between them, half the gap there (nought where they meet), and which two they are. |
| Collision Many&#124;Many | C[ ] | C, I | Which of several things meet any of the rest, and for each the first it meets (-1 for none). Solids count as filled, and touching counts. |
| Collision One&#124;Many | C, O[ ] | C, I | Whether a thing meets any of several others, and the first it meets (-1 for none). Solids count as filled, and touching counts. |
| Contour | S, P, N, D | C | Curves cut through a solid, surface or mesh by planes a set distance apart, square to a direction, starting from a point: a branch for each plane. |
| Contour (ex) | S, P, O[ ], D[ ] | C | Curves cut through a solid, surface or mesh by planes that lie level with a base plane: at given heights above it, or at heights that step up by given distances. A branch for each plane. |
| Curve &#124; Curve | A, B | P, tA, tB | Where two curves cross: the points, and the parameter of each curve there. |
| Curve &#124; Line | C, L, F | P, t, N | Where a curve meets a line that is carried on without end: the points, the curve’s parameters there, and how many there are. |
| Curve &#124; Plane | C, P | P, t, uv | Where a curve passes through a plane: the points, the curve’s parameters, and the points’ coordinates in the plane. |
| Curve &#124; Self | C | P, t | Where a curve crosses itself: the points, and the two parameters at each. |
| IsoVist | P, N, R, O[ ] | P, D, I | What can be seen from a place: rays sent out evenly round the origin of a plane, each as far as the first obstacle in its way or as the radius. Obstacles are outlines in the plane, or solids and meshes it cuts through. |
| IsoVist Ray | S, R, O[ ] | P, D, I | How far one ray goes: from the start of a line the way it points, to the first obstacle in its way or as far as the radius. |
| Line &#124; Line | A, B | tA, tB, pA, pB | Where two lines (carried on without end) come nearest: how far along each, and the points; they cross if the points are the same. |
| Line &#124; Plane | L, P | P, t, uv | Where a line (carried on without end) meets a plane: the point, how far along the line it is, and its coordinates in the plane. |
| Mesh &#124; Curve | M, C | X, F | Where a curve goes through a mesh: the points, and the triangle each lies on. |
| Mesh &#124; Mesh | A, B | X | The polylines in which two meshes cut each other. |
| Mesh &#124; Plane | M, P | S | The polylines in which a plane cuts a mesh. |
| Mesh &#124; Ray | M, P, D | X, H, d | Where a ray from a point in a direction first strikes a mesh: the point, whether it struck, and how far it went. |
| Mesh Contour | M, P, N, D | C | Polylines cut through a mesh by planes a set distance apart, square to a direction, starting from a point: a branch for each plane. |
| Mesh Split | M, S[ ] | R | A mesh cut into pieces by other meshes. |
| Multiple Curves | C[ ] | P, iA, iB, tA, tB | Where any two of a set of curves cross: the points, and which two curves meet at each. |
| Plane &#124; Plane | A, B | L | The line in which two planes meet. |
| Plane &#124; Plane &#124; Plane | A, B, C | Pt | The point where three planes meet. |
| Plane Region | P, B[ ] | R | The part of a plane round its origin that other planes shut in: the outline of the region. |
| Point Cloud Contour | C, P, N, D, T, G | C | Sections through a point cloud by planes a set distance apart, square to a direction, starting from a point: a branch for each plane. |
| Point Cloud Section | C, P, T, D | C | Curves drawn through the points of a cloud that lie near a plane: a section through a scan. Points further apart than the gap are not joined (0: they always are). |
| Region Slits | R[ ], W, G | R, T | Flat regions that cross in space made to slot together: along the line where two of them meet, a slit so wide is cut half way into each, from opposite ends. The gap makes the slits so much deeper. The second answer says which regions each one meets. |
| Split Brep Multiple | B, C[ ] | R | A solid or surface cut into pieces by several others. |
| Split with Brep | C, B | C, P | A curve cut where it goes through the skin of a solid or surface: the pieces, and the points. |
| Split with Breps | C, B[ ] | C, P | A curve cut where it goes through the skins of several solids or surfaces: the pieces, and the points. |
| Surface &#124; Curve | S, C | C, P, uv, N, t, T | Where a curve goes through a surface: the points, their places on the surface (shares of u and v), the way it faces there, the curve’s parameters and directions, and any stretches where the curve runs along it. |
| Surface &#124; Line | S, L, F | C, P, uv, N | Where a line, carried on without end, goes through a surface: the points, their places on the surface (shares of u and v) and the way it faces there, and any stretches where the line runs along it. |
| Surface Split | S, C[ ] | F | A surface cut into pieces by curves that lie on it. |
| Trim Solid | S, T[ ] | R | Holes cut into the skin of a shape: every part of it that lies within one of the solid cutters is taken away, and the openings are left open. (Solid Difference closes them.) |
| Trim with Brep | C, B | Ci, Co | A curve trimmed by a solid: the pieces inside it, and the pieces outside. |
| Trim with Breps | C, B[ ] | Ci, Co | A curve trimmed by several solids: the pieces inside any of them, and the pieces outside them all. |
| Trim with Region | C, R, P | Ci, Co | A curve trimmed by a closed flat curve: the pieces inside it, and the pieces outside, as seen square to a plane (the region’s own when none is given). |
| Trim with Regions | C, R[ ], P | Ci, Co | A curve trimmed by several closed flat curves: the pieces inside any of them, and the pieces outside them all, as seen square to a plane (the first region’s own when none is given). |

## Transform (56)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Bend Deform | G, B | G | Geometry bent: the straight line between the ends of an arc is curved into that arc, and the geometry goes with it. |
| Blend Box | Sa, Da, Sb, Db | B | A twisted box between two surfaces: its foot is a part of the one (a domain of two directions, by shares from 0 to 1) and its top a part of the other. |
| Box Array | G, C, X, Y, Z | G, X | Copies of geometry in rows, columns and layers, as far apart as the sides of a box (the cell). |
| Box Mapping | G, S, T | G, X | Geometry carried from one box to another: moved, turned and stretched each way as the one box would be to become the other. |
| Box Morph | G, R, T | G | Geometry bent from a box into a twisted one: every point keeps its place, by shares of the box, from corner to corner. |
| Camera Obscura | G, P, F | G, X | Geometry turned upside down and back to front through a point, as a pinhole throws a picture, and sized by a factor. |
| Compound | T[ ] | X | Several transformations made one: the first in the list is done first. |
| Curve Array | G, C, N | G, X | Copies of geometry set out along a curve at equal steps of its length, each moved as the curve’s start moves to that place. |
| Flow | G, C0, C1, R0, R1, S | G | Geometry carried from along one curve to along another; either can be taken from its other end, and Stretch makes the one curve’s length fill the other’s. |
| Group | O[ ] | G | Several things as one: a group is moved, copied and baked together. |
| Inverse Transform | T | T | The transformation that undoes another. |
| Kaleidoscope | G, P, S | G, X | Geometry repeated round a plane’s z axis, every other copy mirrored, as in a kaleidoscope. |
| Linear Array | G, D, N | G, X | Copies in a row. |
| Maelstrom | G, P, R0, R1, A | G | Geometry swirled about the origin of a plane: by the whole angle (radians) within the first radius, less and less from there to the second, and not at all beyond it. |
| Map to Surface | C, S, T | C | A curve that lies on one surface drawn on another at the same places of u and v. |
| Merge Group | A, B | G | Two groups made one. |
| Mirror | G, P | G, X | Geometry mirrored in a plane. |
| Mirror Curve | G, C | G | Geometry mirrored in a curve: each point goes as far to the other side of the nearest point of the curve. |
| Mirror Surface | G, S | G | Geometry mirrored in a surface, as in a curved mirror: each point goes as far to the other side of the nearest point of the surface. |
| Morph to Mesh | G, R, M, H | G | Geometry repeated on every face of a mesh: from its reference box (the box round it when none is given) into a twisted box standing on the face, so high along the way the mesh faces at each corner. A face of three corners is taken as one of four with the last two in one place. |
| Move | G, T | G, X | Geometry moved by a vector. |
| Move Away From | G, E, D | G, X | Geometry moved straight away from something: from the point of it nearest the middle of the geometry, by a distance. |
| Move To Plane | G, P, A, B | G, X | Geometry moved straight towards a plane until it touches it: down onto it when it lies above (unless Above is off), up to it when it lies below (unless Below is off). What already touches the plane stays. |
| Named Group | O[ ], N | G | Several things as one, under a name that the objects keep when they are baked. |
| Orient | G, A, B | G, X | Geometry carried from one plane to another, as if the first plane were laid on the second. |
| Orient Direction | G, pA, dA, pB, dB | G, X | Geometry moved so that one point goes to another, and turned, by the shortest way, so that one direction comes to point as another does. |
| Point Deform | G, P[ ], M[ ] | G | Geometry changed by moving some of its control points (of curves, surfaces and SubDs) or corners (of meshes): each point given picks the ones at its place, and is moved as its vector says. |
| Polar Array | G, P, N, A | G, X | Copies round a plane’s origin. |
| Project | G, P | G, X | Geometry laid flat on a plane. |
| Project Along | G, P, D | G, X | Geometry moved along a direction until it lies on a plane. |
| Rectangle Mapping | G, S, T | G, X | Geometry carried from one rectangle to another: moved, turned and stretched along the two sides as the one would be to become the other. Heights off the rectangle stay as they are. |
| Rectangular Array | G, C, X, Y | G, X | Copies of geometry in rows and columns, as far apart as the sides of a rectangle (the cell). |
| Rotate | G, A, P | G, X | Geometry turned about a plane’s origin and normal. |
| Rotate 3D | G, A, C, X | G, X | Geometry turned about an axis through a point, by an angle in radians. |
| Rotate Axis | G, A, X | G, X | Geometry turned about a line, by an angle in radians. |
| Rotate Direction | G, C, F, T | G, X | Geometry turned about a point so that one direction comes to lie along another. |
| Scale | G, C, F | G, X | Geometry scaled about a centre. |
| Scale NU | G, P, X, Y, Z | G, X | Geometry stretched by a different factor along each axis of a plane (solids only by the same factor every way). |
| Shear | G, P, Gr, T | G, X | Geometry leaned over: a plane stays put, a point off it (the grip) goes to another (the target) as far from the plane, and everything goes with it. |
| Shear Angle | G, P, Ax, Ay | G, X | Geometry sheared by tilting: what stands square on a plane comes to lean by one angle about the plane’s x axis and by another about its y axis (radians); the plane itself stays. |
| Spatial Deform | G, S[ ], F[ ] | G | Geometry pulled about by points in space: each says how it is to move, and every place moves as the points do, those nearest counting for most (one over the distance squared). |
| Spatial Deform (custom) | G, S[ ], F[ ], f | G | Geometry pulled about by points in space: each says how it is to move, and every place moves as the points do, each counting for as much as a formula of the distance x gives, such as 1/x^4 or exp(-x). |
| Split | X | F | A transformation taken apart into a stretch, a turn and a move, in the order they are done: Compound makes it again. Parts that do nothing are left out. |
| Split Group | G, I[ ], W | A, B | A group in two: the things at the places given, and the rest. With Wrap places past the end count on from the start. |
| Splop | G, P, S, L, A, F | G | Geometry wrapped onto a surface: the origin of a plane goes to a place of the surface (shares of u and v from 0 to 1), what lies round it is laid over the surface as far each way, and heights stand off it. The angle (radians) turns it, the scale sizes it. |
| Sporph | G, S0, P0, S1, P1 | G | Geometry that lies along one surface laid along another, a place of the first (shares of u and v from 0 to 1) going to a place of the second: from there it runs as far over the second as it did over the first, and stands as high off it. |
| Stretch | G, X, L | G | Geometry stretched along a line: the part of it that lies along the line is made as long as asked, and what lies beyond the line’s end is moved on by the difference. |
| Surface Box | S, D, H | B | A twisted box standing on a part of a surface (a domain of two directions, by shares from 0 to 1), so high along the way the surface faces. |
| Surface Morph | G, R, S, U, V, W | G | Geometry carried from a reference box onto a surface: the box’s width and depth become a part of the surface’s u and v (domains of shares from 0 to 1), its height a range of heights off the surface. |
| Taper | G, X, R0, R1, F, I | G | Geometry narrowed or widened along an axis, by its size round the axis at the start and at the end. Flat does it one way only, across the axis; with Infinite it goes on beyond the ends. |
| Transform | G, T | G | Geometry carried by a transformation. |
| Transform Matrix | T | M, Tx | The sixteen numbers of a transformation, as a matrix and written out in four lines. |
| Triangle Mapping | G, S, T | G, X | Geometry carried from one triangle to another, corner to corner. Heights off the triangle stay as they are. |
| Twist | G, X, A, I | G | Geometry twisted about an axis: nothing at the axis’s start, the whole angle (in radians) at its end. What lies beyond the ends goes with them, or with Infinite twists on. |
| Twisted Box | A, B, C, D, E, F, G, H | B | A box of eight free corners: four round the foot, then the four above them. Anything square can be bent into it with Box Morph. |
| Ungroup | G | O | The things in a group, one by one. |

## Display (51)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Aligned Dimension | P, A, B, O, T, S | D | The distance between two points, written along a line beside them on a plane. The text may have <> in it, which stands for the measure. |
| Angular Dimension | C, A, B, R, T, S | D | The angle at a point between the directions of two others, written on an arc. With Reflex the angle the long way round. |
| Angular Dimensions (Mesh) | M, G, S | D, A | The angle at every corner of every face of a mesh. With Guides the sides measured are drawn too, a little way. |
| Arc Dimension | A, O, T, S | D | The angle an arc covers, written on an arc beside it, so far out. |
| Bar Graph | V[ ], P, W, H, C[ ] | G | Numbers as bars on a plane, side by side in a chart so wide and so high, each with its number over it; those below nought hang down. |
| Blend Colours | A, B, F | C | A colour between two others: at factor 0 the first, at 1 the second. |
| Circular Dimension | C, A, B, R, T, S | D | The angle between two points as seen from the middle of a circle, written along the circle. With Reflex the long way round. |
| Cloud Display | P[ ], C[ ], S | G, Cl | Points as grains of colour, each so large in the model, and as a point cloud with those colours. |
| Colour CMYK | C, M, Y, K | C | A colour from the four printing inks, cyan, magenta, yellow and black, each from 0 to 1. |
| Colour HSL | A, H, S, L | C | A colour from its hue, saturation and lightness, and how solid it is (alpha), each from 0 to 1. |
| Colour HSV | A, H, S, V | C | A colour from its hue, saturation and value (how bright it is), each from 0 to 1, and how solid it is (alpha). |
| Colour L*ab | Al, L, A, B | C | A colour by how the eye sees it (CIE L*a*b*, daylight): lightness 0 to 1, then green to red and blue to yellow, about -1 to 1. Each is a hundredth of the usual figures. |
| Colour LCH | A, L, C, H | C | A colour by how the eye sees it, as lightness and chroma (how strong it is), 0 to 1, and hue, 0 to 1 round the wheel (CIE L*C*h, daylight). |
| Colour RGB | A, R, G, B | C | A colour from red, green and blue, and how solid it is (alpha), each from 0 to 255. |
| Colour RGB (f) | A, R, G, B | C | A colour from red, green and blue, and how solid it is (alpha), each from 0 to 1. |
| Colour XYZ | A, X, Y, Z | C | A colour from its CIE X, Y and Z (daylight, white at Y = 1). |
| Create Material | Kd, Ks, Ke, T, S | M | A material: the colour it scatters, the colour of its highlights (white to black says how strongly it shines), the light it gives off, how clear it is (0 to 1) and how small and sharp its highlights are (0 to 100). |
| Custom Curve Preview | G, M, T | G | Curves shown in a colour or material of their own and so many pixels thick. What is handed on keeps both, and is baked with them. |
| Custom Preview | G, M | G | Geometry shown in a colour or a material of its own. What is handed on keeps it, and is baked with it. |
| Deconstruct Material | M | Kd, Ks, Ke, T, S | What a material is made of, as Create Material takes it. |
| Describe | D | T | Anything, in words: what a panel would show for it. |
| Dot Display | P[ ], C[ ], S | G | Points as small coloured balls, each so large in the model. |
| Gradient | L0, L1, t | C | A colour for a number between two limits: from blue at the lower through green and yellow to red at the upper. |
| Gradient Hatch | B[ ], A, Cb, L, R | H | Closed flat curves filled with a colour that runs into another along a line, from its start to its end; or, when Radial is set, out from its start in rings. Answers with a coloured mesh. |
| Image Gallery | I[ ], P, W, C, N | P | Pictures laid out side by side on a plane, each so wide, in rows of so many. The pictures come from Image Resource; each is drawn as a mesh coloured point by point. |
| Legend | C[ ], T[ ], P, S | G | A legend: a square of each colour with its words beside it, one under another on a plane. |
| Line Dimension | L, T, S | D | The length of a line, written along it. |
| Linear Dimension | L, A, B, T, S | D | The distance between two points as measured along a line, written on it. |
| Make2D | G[ ], V, Te | V, Vi, Vt, H, Hi, Ht | A drawing of geometry as a view shows it, with hidden lines found; things hide what lies behind them. For every line which thing it belongs to and what it is: an edge, a tangent edge (when asked for) or an outline. The drawing lies on the world’s XY plane. |
| Make2D Parallel View | P | V | A view for Make2D without perspective: what is seen looking square at a plane, or at a rectangle. |
| Make2D Perspective View | C, F | V | A view for Make2D in perspective: from a camera point through a frame, a rectangle the drawing is made on. What lies at the frame is drawn at its true size. |
| Make2D Rhino View | V | V | A view for Make2D as one of the model’s viewports or saved views shows it, by its name. |
| Marker Dimension | L, T, S | D | Words at the end of a line, with an arrow at its start. |
| Pattern Hatch | B[ ], P, S, R | H | Closed flat curves filled with a pattern, by its name: Solid, Lines, Cross, Dots, Hatch1, Grid, Plus, Bricks and the others Model Hatch Pattern lists. The scale is how far apart its lines are, the rotation (radians) how they are turned. A curve inside another is a hole. |
| Pie Chart | D[ ], P, R | G, N, S | A round chart: numbers as slices as large as they are, or words as slices for how often each comes. Answers with the chart, what each slice stands for, and its share of the whole. |
| Point List | P[ ], S | G | A list of points with the number of each beside it, joined by a line in their order. |
| Point Order | P[ ] | A | The order of a list of points: an arrow from each to the next. |
| Quick Graph | V[ ], P, W, H | G | A row of numbers as a line in a frame on a plane, with the greatest and the least written beside it. |
| Serial Dimension | L, P[ ], T, S | D | The distances between one point and the next of a row, as measured along a line and written on it. |
| Split AHSL | C | A, H, S, L | A colour as its alpha, hue, saturation and lightness, each from 0 to 1. |
| Split AHSV | C | A, H, S, V | A colour as its alpha, hue, saturation and value, each from 0 to 1. |
| Split ARGB | C | A, R, G, B | A colour as its alpha, red, green and blue, each from 0 to 255. |
| Split RGB | C | R, G, B | A colour as its red, green and blue, each from 0 to 255. |
| Symbol (Advanced) | X, S1, S2, R, Cf, Ce, W, V | S | A flat symbol with every setting of its own: Circle, Square, Triangle, Diamond, Pentagon, Hexagon, Star, Plus, Cross, Ring, Arrow; its size, its second size as a share of the first (how deep a star is cut, how thick a ring or a cross is), its turn (radians), the colours of its fill and its edge, how many pixels thick the edge is, and how far it is shifted from its place. |
| Symbol (Simple) | X, S, R, F | S | A flat symbol: Circle, Square, Triangle, Diamond, Pentagon, Hexagon, Star, Plus, Cross, Ring, Arrow; how large it is across, how it is turned (radians), and the colour it is filled with. |
| Symbol Display | P, S | G | A symbol at a place: at a point it lies level, on a plane it lies in the plane. |
| Text Tag | L, T, C | Ta | Words at a point, one size on the screen however near they are. |
| Text Tag 3D | L, T, S, C, J | G | Words written on a plane as flat letters, so large in the model. Justification says which point of the words lies at the plane’s origin: B, M or T (bottom, middle, top) with L, C or R (left, centre, right), such as MC. |
| Value Tracker | V[ ], P, W, H, N, R | G, Hi | How numbers change from one solution to the next: it remembers the last so many values of each number given and draws them as lines in a frame. Reset begins again. |
| Vector Display | A, V | G | A vector as an arrow that starts at a point. |
| Vector Display Ex | P, V, C, W | G | A vector as an arrow in a colour of its own, so many pixels thick. |

## Script (8)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| C# Script | x, y | out, A | Your own code in C#, on RhinoCommon’s names for geometry. The first line of RunScript says what comes in and goes out. It is run by the app itself, not by .NET, so only what the manual lists is at hand. |
| GhPython Script | x, y | out, a | Your own code in Python 2.7 as Rhino 6 and 7 have it, run by Python 3 with its older ways put right. What comes in and goes out is set below the code. |
| IronPython 2 Script | x, y | out, a | Your own code in Python 2.7 as Rhino 8 still takes it, run by Python 3 with its older ways put right. What comes in and goes out is set below the code. |
| JavaScript | x[ ], y[ ], z[ ] | a | Your own code: x, y and z come in, whatever you put in "a" goes out (points as [x, y, z]). |
| Python | x[ ], y[ ], z[ ] | a, out | Runs Python on its inputs. x, y and z arrive as lists; leave the result in a. What the code prints comes out of out. |
| Python 3 Script | x, y | out, a | Your own code in Python 3. What comes in and goes out is set below the code. |
| Script | x, y | out, A | Your own code in C#, Visual Basic or Python: in the language chosen, or the one its first line names (// #! csharp, #! python 3). |
| VB Script | x, y | out, A | Your own code in Visual Basic, on RhinoCommon’s names for geometry. The first line of RunScript says what comes in and goes out. It is run by the app itself, not by .NET, so only what the manual lists is at hand. |

## Physics (60)

| Component | Inputs | Outputs | What it does |
|---|---|---|---|
| Anchor | P, T, S | G | Holds a point where it is, or pulls it to a target. The strength decides how far it gives. |
| Anchor by Axis | P, X, Y, Z, S, T | G | Holds a point along some of the world’s directions and leaves it free along the others. |
| Angle Goal | A, B, RA, S | G | Brings the angle between two lines to one that is given (in radians), or keeps the one they start with: a bending spring. |
| Angle Snap | A, B, F, S | G | Draws the angle between two lines to the nearest whole number of steps (in radians): right angles, unless another step is given. |
| Bouncy Solver | GO[ ], R, Da, St, To, On, M | I, V, O, S | Lets the model move as things do in time: it swings, bounces and only slowly comes to rest. Damping is how much of its speed it loses at each step; Steps, how many are taken before it is drawn again; Mass, how heavy each point is (0 for one that fits the strengths). |
| Catenary by Goals | A, B, LF, N, G | G, L | A chain of so many links between two points, longer than the way between them by a factor, hung up at its ends: the goals to wire to a solver, and the chain it starts as. |
| Clamp Angle | A, B, Lo, Up, S | G | Lets the angle between two lines be anything between two angles (in radians). |
| Clamp Length | L, Lo, Up, S | G | Lets a line be as long as it likes between two lengths, and no shorter or longer. |
| Cocircular | P[ ], S | G | Brings points onto one circle, the one that fits them best. |
| Coincident | A, B, S | G | Brings two points together. |
| Collinear | P[ ], S | G | Brings points onto one straight line, the one that fits them best. |
| Combine and Clean | M[ ], T | M | Several meshes made one, with corners in the same place joined, faces that have shrunk to nothing left out, and corners nothing uses dropped. |
| Constant Tension | L, S | G | Pulls the ends of a line together with the same force however long it is, as a cable over a pulley does. |
| Coplanar | P[ ], S | G | Brings points onto one plane, the one that fits them best. |
| Cospherical | P[ ], S | G | Brings points onto one ball, the one that fits them best. |
| Cyclic Faces | M, S | G | Brings the corners of every face of a mesh with four corners or more onto a circle. |
| Direction | L, D, S | G | Turns a line to run along a direction; with none given, along the nearest of the world’s x, y and z. |
| Equal Angle | A[ ], B[ ], S | G | Makes angles as wide as each other: each of the lines A with the line of the same place in B. |
| Equal Length | L[ ], S | G | Makes lines as long as each other: all go towards their mean length. |
| Flat Faces | M, S | G | Makes every face of a mesh with four corners or more lie flat, as panels of glass or board must. |
| Floor | P[ ], Pl, S | G | Keeps points from going below a plane. With no points given it holds up every point of the model. |
| Hinge | FS, FE, TA, TB, RA, S | G | A fold between two triangles that share an edge, to an angle (radians; 0 is flat): the edge from its start to its end, and the far corner on either side. |
| Hinge Points | M | FS, FE, TA, TB | For every edge between two triangles of a mesh, the points Hinge asks for: the two ends of the edge and the far corner on either side. |
| Interconnect Points | P[ ], R | L | A line between every two of some points, or only between those no farther apart than a reach. |
| Length | L, Le, S | G | A spring along a line: it wants the length given, or its own, and pulls with its strength for every unit it is off. |
| Length Snap | L, F, S | G | Draws a line to the nearest length that is a whole number of steps. |
| Line Collide | L[ ], R[ ], S | G | Lines with a thickness that push each other away where they would touch. Lines that share an end are joined there. |
| Load | P, FV | G | A force on a point: its weight, or a pull. The vector says which way and how strong. |
| Magnet Snap | P[ ], R, S | G | Points that come nearer to each other than a range are drawn together. |
| Mesh Corners | M, A | C | The corners of a mesh’s open edges: where the edge turns by more than an angle (radians). |
| Mesh Edge Lengths | M, LF, S | G | Springs along every edge of a mesh, each wanting its own first length times a factor: under one for a net in tension, one for cloth. |
| Mesh Hinges | M, RA, S | G | Bending stiffness over every edge between two triangles of a mesh: each fold keeps the angle it starts with, or goes to one that is given (radians; 0 is flat). |
| Mesh Loads | M, FV | G | The weight of a sheet: a force on every corner of a mesh for the area round it. The vector says which way, and how strong for each unit of area. |
| Naked Vertices | M | N, C | The corners of a mesh that lie on an open edge, and those that do not. |
| On Curve | P[ ], C, S | G | Keeps points on a curve, free to slide along it. |
| On Mesh | P[ ], M, S | G | Keeps points on a mesh, free to slide over it. A surface or a solid is taken as the triangles it is drawn with. |
| On Plane | P[ ], Pl, S | G | Keeps points on a plane, free to slide in it. |
| Outline Collide | C[ ], Pl, S | G | Closed outlines in a plane that push each other apart where they would overlap. Give each something that keeps its shape as well: a rod, or rigid points. |
| Physics Solver | GO[ ], R, Th, To, On | I, V, O, S | Brings goals to rest while you watch: the model moves in the viewport, and answers at once when a slider changes. Outputs come in the branches the goals came in. Played from the command line it goes straight to the end. |
| Plastic Anchor | P, L, S | G | Holds a point, but comes along once it is dragged further than a limit, and stays there. |
| Plastic Length | L, Li, S | G | A spring that gives for good when it is stretched or pressed by more than a limit. |
| Points on Curve Ends | P[ ], C, T | A, B | Which of some points lie on a curve (within a tolerance), and which do not: for picking what to hold. |
| Polygon Area | C, A, S | G | Brings the area inside a closed polyline to one that is given, or keeps the one it starts with. |
| Pressure | M, S | G | Pushes on every face of a mesh, outwards along its own way up, as air inside does: the wider the face, the harder. |
| Remove Duplicate Lines | L[ ], t | Q | Lines without those that have both ends where another has them, whichever way they run. |
| Remove Duplicate Points | P[ ], t | Q, i | Points without those that lie within a tolerance of one before them. |
| Rigid Points | P[ ], S | G | Keeps points as they lie to each other, however they move and turn together. What comes out of the solver for it is the transformation from the start: wire it to Transform to take a solid along. |
| Rod | C, LF, A, B, K | G | A springy rod along a polyline: it keeps its lengths and wants to be straight, or to keep the bends it starts with. |
| Settled Solver | GO[ ], Th, To, Mi | I, V, O, S | Brings goals to rest and gives only the result: for graphs that go on to make solids from it. |
| Show | Ge | G | Takes geometry along: points, lines, curves, surfaces, meshes and SubDs whose corners or control points are the model’s own points come out of the solver as they lie there. |
| Smooth Goal | M, S | G | Draws every corner of a mesh to the middle of its neighbours; corners on an open edge only along the edge. |
| Soap Film | M, S | G | Draws a mesh into the surface of least area between what holds it, as a soap film in a frame. |
| Solid Collide | M, P[ ], S | G | Keeps points out of a solid or a closed mesh. With no points given it keeps out every point of the model. |
| Sphere Collide | P[ ], R[ ], S | G | Balls that push each other away where they would overlap. One radius for all, or one for each point. |
| Step Solver | GO[ ], St, To | I, V, O, S | Takes exactly so many steps from the beginning: with a slider on Steps the way to rest can be run forwards and back, or filmed. |
| Tangent Incircles | M, S | G | Shapes a mesh of triangles until the circles inside neighbouring ones touch: a packing of circles over the surface. |
| Transform Pairs | A[ ], B[ ], T, S | G | Keeps every second point where a transformation takes the first (A to B): for shapes that repeat or mirror. |
| Volume Goal | M, V, S | G | Brings the space inside a closed mesh to a volume, or keeps the one it starts with. |
| Warp and Weft | M | A, B, NA, NB | The edges of a mesh of four-sided faces in its two directions, as the threads of a cloth run; the open edges apart from the others. |
| Wind | M, W | G | Wind on a mesh: it pushes on every face as much as the face stands across it. |


// A Grasshopper plugin for the tests, written the way such plugins are: what it is given and
// gives, what it keeps in a file, its menu, inputs that come and go, and lines of its own.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Windows.Forms;
using GH_IO.Serialization;
using Grasshopper.Kernel;
using Grasshopper.Kernel.Data;
using Grasshopper.Kernel.Parameters;
using Grasshopper.Kernel.Types;
using Rhino;
using Rhino.Geometry;
using Exhibits.Shapes;

namespace Exhibits
{
    public class Info : GH_AssemblyInfo
    {
        public override string Name => "Exhibits";
        public override string Version => "1.2";
        public override string Description => "Small parts of exhibits, for the tests.";
        public override string AuthorName => "NURBS Studio";
        public override Guid Id => new Guid("5a0b7f0e-0001-4c1e-9f00-000000000001");
    }

    /// <summary>One thing at a time, with values of its own, a warning and a word below it.</summary>
    public class GearOutline : GH_Component
    {
        public GearOutline() : base("Gear Outline", "Gear", "The outline of a gear with straight teeth.", "Exhibits", "Shapes") { }
        public override Guid ComponentGuid => new Guid("5a0b7f0e-0001-4c1e-9f00-00000000000a");
        protected override void RegisterInputParams(GH_InputParamManager p)
        {
            p.AddPlaneParameter("Plane", "P", "Where it lies", GH_ParamAccess.item, Plane.WorldXY);
            p.AddIntegerParameter("Teeth", "N", "How many teeth", GH_ParamAccess.item, 12);
            p.AddNumberParameter("Module", "M", "How large a tooth is", GH_ParamAccess.item, 1.0);
        }
        protected override void RegisterOutputParams(GH_OutputParamManager p)
        {
            p.AddCurveParameter("Outline", "C", "The outline", GH_ParamAccess.item);
            p.AddNumberParameter("Pitch", "R", "The radius it rolls on", GH_ParamAccess.item);
        }
        protected override void SolveInstance(IGH_DataAccess DA)
        {
            Plane plane = Plane.Unset; int teeth = 0; double module = 0;
            if (!DA.GetData(0, ref plane) || !DA.GetData("Teeth", ref teeth) || !DA.GetData(2, ref module)) return;
            if (teeth < 3) { AddRuntimeMessage(GH_RuntimeMessageLevel.Error, "A gear has at least three teeth."); return; }
            if (teeth < 8) AddRuntimeMessage(GH_RuntimeMessageLevel.Warning, "So few teeth will catch.");
            var gear = new Gear(teeth, module);
            var corners = gear.Corners().Select(q => plane.PointAt(q.X, q.Y)).ToList();
            corners.Add(corners[0]);
            DA.SetData(0, new PolylineCurve(corners));
            DA.SetData("Pitch", gear.Pitch);
            Message = $"{teeth} × {module:0.0}";
        }
    }

    /// <summary>Lists in and out.</summary>
    public class SortAlong : GH_Component
    {
        public SortAlong() : base("Sort Along", "Along", "Points in the order in which a curve passes them.", "Exhibits", "Lists") { }
        public override Guid ComponentGuid => new Guid("5a0b7f0e-0001-4c1e-9f00-00000000000b");
        protected override void RegisterInputParams(GH_InputParamManager p)
        {
            p.AddPointParameter("Points", "P", "The points", GH_ParamAccess.list);
            p.AddCurveParameter("Curve", "C", "The curve", GH_ParamAccess.item);
        }
        protected override void RegisterOutputParams(GH_OutputParamManager p)
        {
            p.AddPointParameter("Points", "P", "The points in order", GH_ParamAccess.list);
            p.AddIntegerParameter("Index", "i", "Which each was", GH_ParamAccess.list);
        }
        protected override void SolveInstance(IGH_DataAccess DA)
        {
            var points = new List<Point3d>(); Curve curve = null;
            if (!DA.GetDataList(0, points) || !DA.GetData(1, ref curve)) return;
            var order = points.Select((q, i) => { curve.ClosestPoint(q, out double t); return new { t, i }; }).OrderBy(x => x.t).Select(x => x.i).ToArray();
            DA.SetDataList(0, order.Select(i => points[i]));
            DA.SetDataList(1, order);
        }
    }

    /// <summary>Whole trees.</summary>
    public class BranchSums : GH_Component
    {
        public BranchSums() : base("Branch Sums", "Sums", "The sum of each branch, and how many numbers there are.", "Exhibits", "Lists") { }
        public override Guid ComponentGuid => new Guid("5a0b7f0e-0001-4c1e-9f00-00000000000c");
        public override GH_Exposure Exposure => GH_Exposure.secondary;
        protected override void RegisterInputParams(GH_InputParamManager p) => p.AddNumberParameter("Numbers", "N", "A tree of numbers", GH_ParamAccess.tree);
        protected override void RegisterOutputParams(GH_OutputParamManager p)
        {
            p.AddNumberParameter("Sums", "S", "One to a branch", GH_ParamAccess.tree);
            p.AddIntegerParameter("Count", "C", "How many there are", GH_ParamAccess.item);
        }
        protected override void SolveInstance(IGH_DataAccess DA)
        {
            if (!DA.GetDataTree(0, out GH_Structure<GH_Number> tree)) return;
            var sums = new GH_Structure<GH_Number>();
            for (int i = 0; i < tree.Paths.Count; i++) sums.Append(new GH_Number(tree.Branches[i].Where(x => x != null).Sum(x => x.Value)), tree.Paths[i]);
            DA.SetDataTree(0, sums);
            DA.SetData(1, tree.DataCount);
        }
    }

    /// <summary>What it is set to by its menu is kept with the graph.</summary>
    public class Steps : GH_Component
    {
        private int step = 1;
        private bool back;
        public Steps() : base("Steps", "Steps", "Counts to a number by steps chosen in its menu.", "Exhibits", "Lists") { }
        public override Guid ComponentGuid => new Guid("5a0b7f0e-0001-4c1e-9f00-00000000000d");
        protected override void RegisterInputParams(GH_InputParamManager p) => p.AddIntegerParameter("To", "N", "Where to stop", GH_ParamAccess.item, 6);
        protected override void RegisterOutputParams(GH_OutputParamManager p) => p.AddIntegerParameter("Numbers", "N", "The numbers", GH_ParamAccess.list);
        protected override void SolveInstance(IGH_DataAccess DA)
        {
            int to = 0;
            if (!DA.GetData(0, ref to)) return;
            var list = Count(to).ToList();
            if (back) list.Reverse();
            DA.SetDataList(0, list);
            Message = "by " + step;
        }
        private IEnumerable<int> Count(int to) { for (int i = 0; i <= to; i += step) yield return i; }
        protected override void AppendAdditionalComponentMenuItems(ToolStripDropDown menu)
        {
            Menu_AppendSeparator(menu);
            foreach (int n in new[] { 1, 2, 3 }) Menu_AppendItem(menu, $"By {n}", (s, e) => { RecordUndoEvent("Step"); step = n; ExpireSolution(true); }, true, step == n);
            Menu_AppendItem(menu, "Backwards", Turn, true, back);
        }
        private void Turn(object sender, EventArgs e) { back = !back; ExpireSolution(true); }
        public override bool Write(GH_IWriter w) { w.SetInt32("Step", step); w.SetBoolean("Back", back); return base.Write(w); }
        public override bool Read(GH_IReader r) { if (r.ItemExists("Step")) step = r.GetInt32("Step"); r.TryGetBoolean("Back", ref back); return base.Read(r); }
    }

    /// <summary>Inputs that can be added and taken away.</summary>
    public class Product : GH_Component, IGH_VariableParameterComponent
    {
        public Product() : base("Product", "Prod", "All of its inputs multiplied.", "Exhibits", "Lists") { }
        public override Guid ComponentGuid => new Guid("5a0b7f0e-0001-4c1e-9f00-00000000000e");
        protected override void RegisterInputParams(GH_InputParamManager p)
        {
            p.AddNumberParameter("Number 1", "A", "A number", GH_ParamAccess.item);
            p.AddNumberParameter("Number 2", "B", "A number", GH_ParamAccess.item);
            p[1].Optional = true;
        }
        protected override void RegisterOutputParams(GH_OutputParamManager p) => p.AddNumberParameter("Product", "R", "The product", GH_ParamAccess.item);
        protected override void SolveInstance(IGH_DataAccess DA)
        {
            double all = 1;
            for (int i = 0; i < Params.Input.Count; i++) { double x = 1; if (DA.GetData(i, ref x)) all *= x; }
            DA.SetData(0, all);
        }
        public bool CanInsertParameter(GH_ParameterSide side, int index) => side == GH_ParameterSide.Input && index == Params.Input.Count;
        public bool CanRemoveParameter(GH_ParameterSide side, int index) => side == GH_ParameterSide.Input && Params.Input.Count > 2 && index == Params.Input.Count - 1;
        public IGH_Param CreateParameter(GH_ParameterSide side, int index) => new Param_Number { Name = $"Number {index + 1}", NickName = ((char)('A' + index)).ToString(), Description = "A number", Access = GH_ParamAccess.item, Optional = true };
        public bool DestroyParameter(GH_ParameterSide side, int index) => true;
        public void VariableParameterMaintenance() { }
    }

    /// <summary>The model it stands in, and lines drawn by itself.</summary>
    public class ModelCross : GH_Component
    {
        private readonly List<Line> lines = new List<Line>();
        public ModelCross() : base("Model Cross", "Cross", "Names the layers of the model, and draws a cross through all of its curves.", "Exhibits", "Model") { }
        public override Guid ComponentGuid => new Guid("5a0b7f0e-0001-4c1e-9f00-00000000000f");
        protected override void RegisterInputParams(GH_InputParamManager p) => p.AddNumberParameter("Reach", "R", "How far it reaches past them", GH_ParamAccess.item, 1.0);
        protected override void RegisterOutputParams(GH_OutputParamManager p)
        {
            p.AddTextParameter("Layers", "L", "The layers", GH_ParamAccess.list);
            p.AddIntegerParameter("Curves", "C", "How many curves there are", GH_ParamAccess.item);
        }
        protected override void SolveInstance(IGH_DataAccess DA)
        {
            double reach = 0;
            DA.GetData(0, ref reach);
            var doc = RhinoDoc.ActiveDoc;
            var curves = doc.Objects.Where(o => o.Geometry is Curve).Select(o => (Curve)o.Geometry).ToList();
            DA.SetDataList(0, doc.Layers.Select(l => l.Name));
            DA.SetData(1, curves.Count);
            lines.Clear();
            if (curves.Count == 0) return;
            var box = BoundingBox.Empty;
            foreach (var c in curves) box.Union(c.GetBoundingBox(true));
            box.Inflate(reach);
            lines.Add(new Line(box.Min, box.Max));
            lines.Add(new Line(new Point3d(box.Min.X, box.Max.Y, box.Min.Z), new Point3d(box.Max.X, box.Min.Y, box.Max.Z)));
        }
        public override void DrawViewportWires(IGH_PreviewArgs args) { foreach (var l in lines) args.Display.DrawLine(l, Color.Red, 3); }
    }

    /// <summary>Reads a file and one that came with the plugin, and writes another.</summary>
    public class HeightsFile : GH_Component
    {
        public HeightsFile() : base("Heights File", "Heights", "Reads heights from a file, one to a line, and writes a program that visits them.", "Exhibits", "Files") { }
        public override Guid ComponentGuid => new Guid("5a0b7f0e-0001-4c1e-9f00-000000000010");
        protected override void RegisterInputParams(GH_InputParamManager p) => p.AddTextParameter("Path", "P", "The file", GH_ParamAccess.item);
        protected override void RegisterOutputParams(GH_OutputParamManager p)
        {
            p.AddNumberParameter("Heights", "H", "The heights", GH_ParamAccess.list);
            p.AddTextParameter("Written", "W", "The program's file", GH_ParamAccess.item);
            p.AddTextParameter("Machine", "M", "What the file beside the plugin says", GH_ParamAccess.item);
        }
        protected override void SolveInstance(IGH_DataAccess DA)
        {
            string path = null;
            if (!DA.GetData(0, ref path)) return;
            if (!File.Exists(path)) { AddRuntimeMessage(GH_RuntimeMessageLevel.Error, $"There is no {Path.GetFileName(path)}."); return; }
            var heights = File.ReadAllLines(path).Where(l => l.Length > 0 && l[0] != '#').Select(l => double.Parse(l, CultureInfo.InvariantCulture)).ToList();
            string to = Path.ChangeExtension(path, ".nc");
            using (var w = new StreamWriter(to))
            {
                w.WriteLine("G21");
                foreach (double h in heights) w.WriteLine($"G1 Z{h.ToString("0.000", CultureInfo.InvariantCulture)}");
            }
            File.AppendAllText(to, "M30\n");
            string beside = Path.Combine(Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location), "data", "machine.txt");
            DA.SetDataList(0, heights);
            DA.SetData(1, to);
            DA.SetData(2, File.Exists(beside) ? File.ReadAllText(beside).Trim() : "none");
        }
    }

    /// <summary>Looks into a picture.</summary>
    public class PictureRow : GH_Component
    {
        public PictureRow() : base("Picture Row", "Row", "How bright the middle row of a picture is, from left to right.", "Exhibits", "Files") { }
        public override Guid ComponentGuid => new Guid("5a0b7f0e-0001-4c1e-9f00-000000000011");
        protected override void RegisterInputParams(GH_InputParamManager p) => p.AddTextParameter("Path", "P", "The picture's file", GH_ParamAccess.item);
        protected override void RegisterOutputParams(GH_OutputParamManager p) => p.AddNumberParameter("Brightness", "B", "From 0 to 1", GH_ParamAccess.list);
        protected override void SolveInstance(IGH_DataAccess DA)
        {
            string path = null;
            if (!DA.GetData(0, ref path)) return;
            using (var b = new Bitmap(path))
                DA.SetDataList(0, Enumerable.Range(0, b.Width).Select(x => (double)b.GetPixel(x, b.Height / 2).GetBrightness()).ToList());
        }
    }

    /// <summary>Which objects of the model a thing is.</summary>
    public class ObjectNames : GH_Component
    {
        public ObjectNames() : base("Object Names", "Names", "What the model's objects are called; nothing for what was made in the graph.", "Exhibits", "Model") { }
        public override Guid ComponentGuid => new Guid("5a0b7f0e-0001-4c1e-9f00-000000000012");
        protected override void RegisterInputParams(GH_InputParamManager p) => p.AddGeometryParameter("Geometry", "G", "The things", GH_ParamAccess.list);
        protected override void RegisterOutputParams(GH_OutputParamManager p) => p.AddTextParameter("Names", "N", "Their names", GH_ParamAccess.list);
        protected override void SolveInstance(IGH_DataAccess DA)
        {
            var things = new List<IGH_GeometricGoo>();
            if (!DA.GetDataList(0, things)) return;
            var doc = RhinoDoc.ActiveDoc;
            DA.SetDataList(0, things.Select(g => g.IsReferencedGeometry ? doc.Objects.Find(g.ReferenceID).Attributes.Name : null));
        }
    }
}

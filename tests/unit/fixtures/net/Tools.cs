// A Rhino plugin for the tests: commands that ask, add, read, remember, and fail.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using Rhino;
using Rhino.Commands;
using Rhino.DocObjects;
using Rhino.Geometry;
using Rhino.Input;
using Rhino.Input.Custom;
using Rhino.PlugIns;

namespace Tools
{
    public class ToolsPlugIn : PlugIn
    {
        public ToolsPlugIn() { Instance = this; }
        public static ToolsPlugIn Instance { get; private set; }
    }

    /// <summary>Asks for a point and a size with choices beside it, and adds a ring with looks of its own.</summary>
    public class ExhibitRing : Command
    {
        public override string EnglishName => "ExhibitRing";
        protected override Result RunCommand(RhinoDoc doc, RunMode mode)
        {
            var gp = new GetPoint();
            gp.SetCommandPrompt("Centre of the ring");
            if (gp.Get() != GetResult.Point) return gp.CommandResult();
            var centre = gp.Point();

            double tube = 1;
            var solid = new OptionToggle(true, "Curve", "Solid");
            var sides = new OptionInteger(6, 3, 24);
            var gn = new GetNumber();
            gn.SetCommandPrompt("Radius");
            gn.AcceptNothing(true);
            gn.SetDefaultNumber(10);
            gn.AddOptionToggle("As", ref solid);
            gn.AddOptionInteger("Marks", ref sides);
            while (true)
            {
                var got = gn.Get();
                if (got == GetResult.Option) continue;
                if (got != GetResult.Number && got != GetResult.Nothing) return gn.CommandResult();
                break;
            }
            double radius = gn.Number();
            if (radius <= tube) { RhinoApp.WriteLine("The ring would have no hole."); return Result.Failure; }

            int layer = doc.Layers.FindByFullPath("Rings", true);
            if (layer < 0) layer = doc.Layers.Add("Rings", Color.Orange);
            var look = new ObjectAttributes { Name = "ring", LayerIndex = layer, ColorSource = ObjectColorSource.ColorFromObject, ObjectColor = Color.FromArgb(200, 30, 60) };
            look.SetUserString("made by", "Tools");
            Guid id = solid.CurrentValue
                ? doc.Objects.AddBrep(new Torus(new Plane(centre, Vector3d.ZAxis), radius, tube).ToRevSurface().ToBrep(), look)
                : doc.Objects.AddCircle(new Circle(centre, radius), look);
            if (id == Guid.Empty) return Result.Failure;
            for (int i = 0; i < sides.CurrentValue; i++)
            {
                double a = 2 * Math.PI * i / sides.CurrentValue;
                doc.Objects.AddPoint(centre + new Vector3d(radius * Math.Cos(a), radius * Math.Sin(a), 0));
            }
            doc.Views.Redraw();
            RhinoApp.WriteLine("A ring of {0} with {1} marks.", radius, sides.CurrentValue);
            return Result.Success;
        }
    }

    /// <summary>Things already there, chosen by their kind, and a number remembered from one time to the next.</summary>
    public class ExhibitLengths : Command
    {
        public override string EnglishName => "ExhibitLengths";
        protected override Result RunCommand(RhinoDoc doc, RunMode mode)
        {
            var go = new GetObject();
            go.SetCommandPrompt("Curves to measure");
            go.GeometryFilter = ObjectType.Curve;
            go.GetMultiple(1, 0);
            if (go.CommandResult() != Result.Success) return go.CommandResult();
            double sum = go.Objects().Sum(r => r.Curve().GetLength());
            var kept = ToolsPlugIn.Instance.Settings;
            int times = kept.GetInteger("Times", 0) + 1;
            kept.SetInteger("Times", times);
            RhinoApp.WriteLine($"{go.ObjectCount} curves, {sum:0.00} long together (time {times}).");
            return Result.Success;
        }
    }

    /// <summary>A block and two of it, and a text beside them that can be found again.</summary>
    public class ExhibitPegs : Command
    {
        public override string EnglishName => "ExhibitPegs";
        protected override Result RunCommand(RhinoDoc doc, RunMode mode)
        {
            var peg = new Cylinder(new Circle(Plane.WorldXY, 2), 5).ToBrep(true, true);
            int index = doc.InstanceDefinitions.Find("Peg", true)?.Index ?? doc.InstanceDefinitions.Add("Peg", "A peg", Point3d.Origin, new GeometryBase[] { peg });
            if (index < 0) return Result.Failure;
            doc.Objects.AddInstanceObject(index, Transform.Translation(10, 0, 0));
            doc.Objects.AddInstanceObject(index, Transform.Translation(20, 0, 0) * Transform.Scale(Point3d.Origin, 2));
            doc.Objects.AddTextDot(new TextDot("pegs", new Point3d(15, 0, 10)));
            return Result.Success;
        }
    }

    /// <summary>Looks at every object, and turns each curve round where it stands.</summary>
    public class ExhibitFlip : Command
    {
        public override string EnglishName => "ExhibitFlip";
        protected override Result RunCommand(RhinoDoc doc, RunMode mode)
        {
            int flipped = 0;
            foreach (var o in doc.Objects.GetObjectList(ObjectType.Curve).ToList())
            {
                var c = ((Curve)o.Geometry).DuplicateCurve();
                if (c.Reverse() && doc.Objects.Replace(o.Id, c)) flipped++;
            }
            RhinoApp.WriteLine($"{flipped} flipped.");
            return flipped > 0 ? Result.Success : Result.Nothing;
        }
    }

    /// <summary>One that goes wrong.</summary>
    public class ExhibitBreaks : Command
    {
        public override string EnglishName => "ExhibitBreaks";
        protected override Result RunCommand(RhinoDoc doc, RunMode mode)
        {
            doc.Objects.AddPoint(Point3d.Origin);
            var list = new List<int>();
            return list[3] > 0 ? Result.Success : Result.Failure;
        }
    }
}

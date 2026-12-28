// The library that lies beside the test plugin, as many plugins have one.
using System;
using System.Collections.Generic;
using Rhino.Geometry;

namespace Exhibits.Shapes
{
    public class Gear
    {
        public int Teeth { get; }
        public double Module { get; }
        public double Pitch => Teeth * Module / 2;
        public Gear(int teeth, double module) { Teeth = teeth; Module = module; }
        public IEnumerable<Point2d> Corners()
        {
            double[] at = { 0, 0.2, 0.3, 0.7 };
            for (int i = 0; i < Teeth; i++)
                for (int k = 0; k < 4; k++)
                {
                    double r = Pitch + (k < 2 ? Module : -1.25 * Module), a = 2 * Math.PI * (i + at[k]) / Teeth;
                    yield return new Point2d(r * Math.Cos(a), r * Math.Sin(a));
                }
        }
    }
}

using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public interface IShape { double Area(); string Name { get; } }
public abstract class Shape : IShape {
  public abstract double Area();
  public virtual string Name { get { return "shape"; } }
  public override string ToString() { return Name + " " + Area().ToString("F3"); }
}
public class Circle : Shape {
  double r; public Circle(double r) { this.r = r; }
  public override double Area() { return Math.PI * r * r; }
  public override string Name { get { return "circle"; } }
}
public class Rect : Shape {
  protected double w, h; public Rect(double w, double h) { this.w = w; this.h = h; }
  public override double Area() { return w * h; }
}
public class Square : Rect {
  public Square(double s) : base(s, s) { }
  public override string Name { get { return base.Name + "/square"; } }
  public new string ToString() { return "hidden"; }
}
public struct Vec {
  public double x, y; public int n;
  public Vec(double x, double y) { this.x = x; this.y = y; n = 1; }
  public static Vec operator +(Vec a, Vec b) { return new Vec(a.x + b.x, a.y + b.y); }
  public static Vec operator *(Vec a, double k) { return new Vec(a.x * k, a.y * k); }
  public double Length { get { return Math.Sqrt(x * x + y * y); } }
  public void Grow(double k) { x *= k; y *= k; n++; }
  public override string ToString() { return "(" + x + ", " + y + ")#" + n; }
}
public enum Kind { None, Small = 2, Large = 5 }
[Flags] public enum Bits { A = 1, B = 2, C = 4 }
public class Node<T> where T : IComparable<T> {
  public T Value; public Node<T> Left, Right; public static int Made;
  public Node(T v) { Value = v; Made++; }
  public void Add(T v) {
    if (v.CompareTo(Value) < 0) { if (Left == null) Left = new Node<T>(v); else Left.Add(v); }
    else { if (Right == null) Right = new Node<T>(v); else Right.Add(v); }
  }
  public IEnumerable<T> Walk() {
    if (Left != null) foreach (T x in Left.Walk()) yield return x;
    yield return Value;
    if (Right != null) foreach (T x in Right.Walk()) yield return x;
  }
}
public class Fault : Exception { public int Code; public Fault(string m, int c) : base(m) { Code = c; } }
public class Pt : IEquatable<Pt> {
  public int X, Y; public Pt(int x, int y) { X = x; Y = y; }
  public bool Equals(Pt o) { return o != null && o.X == X && o.Y == Y; }
  public override bool Equals(object o) { return Equals(o as Pt); }
  public override int GetHashCode() { return X * 31 + Y; }
}
public static class Program {
  static int counter = Start(); static int Start() { Console.WriteLine("static begin"); return 10; }
  delegate int Op(int a, int b);
  static int Twice(Func<int, int> f, int x) { return f(f(x)); }
  static void Swap<T>(ref T a, ref T b) { T c = a; a = b; b = c; }
  static bool TryHalf(int n, out int half) { half = n / 2; return n % 2 == 0; }
  static double Dbl(double d) { return d; } static int Int(int d) { return d; }
  static int Deep(int n) { return n == 0 ? 0 : 1 + Deep(n - 1); }
  static int Finally(int k) {
    int r = 0;
    try { try { if (k == 1) throw new Fault("one", 41); if (k == 2) return 100; r += 1; } finally { r += 10; Console.WriteLine("inner finally " + k); } r += 100; }
    catch (Fault f) { r += f.Code; Console.WriteLine("caught " + f.Message); }
    finally { Console.WriteLine("outer finally " + r); }
    return r;
  }
  static long Hash(string s) { long h = 1125899906842597L; foreach (char c in s) h = 31 * h + c; return h; }
  static uint Fnv(byte[] b) { uint h = 2166136261; foreach (byte x in b) { h ^= x; h *= 16777619; } return h; }
  public static void Main() {
    Console.WriteLine("hello " + counter);
    var shapes = new List<IShape> { new Circle(1.5), new Rect(2, 3), new Square(4) };
    foreach (IShape s in shapes) Console.WriteLine(s.Name + ": " + s.Area() + " " + s.ToString());
    Console.WriteLine(((Square)shapes[2]).ToString());
    Vec a = new Vec(1, 2), b = a; b.Grow(3); a.x = 7;
    Console.WriteLine(a + " " + b + " " + (a + b * 2) + " " + (a + b).Length.ToString("0.0000"));
    var vs = new Vec[3]; vs[1].x = 5; vs[1].Grow(2); vs[2] = vs[1]; vs[2].y = 9; Console.WriteLine(vs[0] + " " + vs[1] + " " + vs[2]);
    var lv = new List<Vec> { a, b }; Vec t = lv[0]; t.x = 100; Console.WriteLine(lv[0].x + " " + t.x);
    Kind k = Kind.Small; Console.WriteLine(k + " " + (int)k + " " + (Kind)5 + " " + (Kind)9 + " " + (Bits.A | Bits.C) + " " + (k == Kind.Small));
    object o = 5; object d = 5.0; object e = Kind.Large; object z = 'q'; object tr = true;
    Console.WriteLine((o is int) + " " + (o is double) + " " + (d is int) + " " + (d is double) + " " + (e is Kind) + " " + e + " " + z + " " + tr + " " + (int)o + " " + (double)d);
    Console.WriteLine(o.Equals(5) + " " + o.Equals(5.0) + " " + d.Equals(5.0) + " " + o.GetType().Name + " " + e.GetType().Name + " " + shapes[0].GetType().Name);
    var tree = new Node<int>(50); foreach (int i in new[] { 30, 70, 20, 40, 60, 80 }) tree.Add(i);
    Console.WriteLine(string.Join(",", tree.Walk().Select(x => x.ToString()).ToArray()) + " " + Node<int>.Made + " " + Node<string>.Made);
    var words = new Node<string>("m"); foreach (var w in "the quick brown fox jumps over the lazy dog".Split(' ')) words.Add(w);
    Console.WriteLine(string.Join(" ", words.Walk()));
    int p = 1, q = 2; Swap(ref p, ref q); Console.WriteLine(p + " " + q); string s1 = "x", s2 = "y"; Swap(ref s1, ref s2); Console.WriteLine(s1 + s2); Swap(ref a, ref b); Console.WriteLine(a + " " + b);
    int half; Console.WriteLine(TryHalf(9, out half) + " " + half + " " + TryHalf(8, out half) + " " + half);
    int captured = 3; Func<int, int> f = x => x * captured + 1; captured = 5; Console.WriteLine(Twice(f, 2) + " " + new Op((m, n) => m - n)(9, 4));
    Action act = () => Console.Write("a "); act += () => Console.Write("b "); act(); Console.WriteLine();
    Console.WriteLine(Finally(0) + " " + Finally(1) + " " + Finally(2));
    try { object n = null; n.ToString(); } catch (NullReferenceException) { Console.WriteLine("null!"); }
    try { int[] arr = new int[2]; arr[2] = 1; } catch (IndexOutOfRangeException) { Console.WriteLine("range!"); }
    try { int zero = 0; Console.WriteLine(1 / zero); } catch (DivideByZeroException ex) { Console.WriteLine("zero! " + ex.GetType().Name); }
    try { object str = "a"; int bad = (int)str; } catch (InvalidCastException) { Console.WriteLine("cast!"); }
    try { throw new ArgumentNullException("me"); } catch (ArgumentException ex) { Console.WriteLine(ex is ArgumentNullException); }
    try { checked { int big = int.MaxValue; big += captured; } } catch (OverflowException) { Console.WriteLine("over!"); }
    unchecked { int big = int.MaxValue; big += captured; Console.WriteLine(big); }
    Console.WriteLine(Hash("hello world") + " " + Fnv(new byte[] { 1, 2, 3, 250 }) + " " + (uint)4000000000 / 7 + " " + (-7 / 2) + " " + (-7 % 3) + " " + (7 >> 1) + " " + (-7 >> 1) + " " + ((uint)4000000000 >> 3));
    Console.WriteLine((int)3.99 + " " + (int)-3.99 + " " + (byte)Dbl(300.5) + " " + (long)1e15 + " " + (char)66 + " " + (int)'C' + " " + (short)Int(70000) + " " + (float)0.1 + " " + (double)(float)0.1);
    var dict = new Dictionary<string, int>(); foreach (var w in "a b a c b a".Split(' ')) { int c; dict.TryGetValue(w, out c); dict[w] = c + 1; }
    foreach (var kv in dict.OrderBy(x => x.Key)) Console.Write(kv.Key + "=" + kv.Value + " "); Console.WriteLine(dict.Count);
    var pts = new Dictionary<Pt, string>(); pts[new Pt(1, 2)] = "p"; Console.WriteLine(pts.ContainsKey(new Pt(1, 2)) + " " + pts.ContainsKey(new Pt(2, 1)) + " " + pts[new Pt(1, 2)]);
    var set = new HashSet<Vec> { new Vec(1, 1), new Vec(1, 1), new Vec(2, 1) }; Console.WriteLine(set.Count);
    int? maybe = null; int? sure = 4; Console.WriteLine((maybe ?? 9) + " " + (sure + 1) + " " + maybe.HasValue + " " + sure.Value + " " + (maybe == null) + " " + (sure > 3));
    int[,] grid = new int[3, 4]; for (int i = 0; i < 3; i++) for (int j = 0; j < 4; j++) grid[i, j] = i * j; int sum = 0; foreach (int g in grid) sum += g; Console.WriteLine(sum + " " + grid.GetLength(0) + " " + grid.GetLength(1) + " " + grid[2, 3]);
    int[][] jag = { new[] { 1 }, new[] { 2, 3 } }; Console.WriteLine(jag.Sum(r => r.Sum()) + " " + jag[1].Length);
    var sb = new StringBuilder(); for (int i = 0; i < 5; i++) sb.Append(i).Append(i % 2 == 0 ? 'e' : 'o').AppendFormat("[{0:0.0}]", i / 2.0); Console.WriteLine(sb.ToString());
    var sorted = shapes.OrderByDescending(s => s.Area()).Select(s => s.Name).ToList(); Console.WriteLine(string.Join("|", sorted.ToArray()));
    var list = new List<int> { 5, 3, 9, 1 }; list.Sort(); Console.WriteLine(string.Join(",", list.Select(i => i.ToString()).ToArray())); list.Sort((x, y) => y - x); Console.WriteLine(string.Join(",", list.Select(i => i.ToString()).ToArray()));
    switch (list.Count) { case 1: Console.WriteLine("one"); break; case 4: Console.WriteLine("four"); break; default: Console.WriteLine("?"); break; }
    switch ("beta") { case "alpha": Console.WriteLine(1); break; case "beta": Console.WriteLine(2); break; case "gamma": Console.WriteLine(3); break; case "d": case "e": case "f": case "g": Console.WriteLine(4); break; }
    Console.WriteLine(Deep(3000)); double acc = 0; for (int i = 1; i <= 1000; i++) acc += 1.0 / (i * (double)i); Console.WriteLine(acc);
    var gen = Evens().Take(5).ToArray(); Console.WriteLine(gen.Length + " " + gen[4]);
    IEnumerable<object> objs = new List<string> { "u", "v" }; foreach (object x in objs) Console.Write(x); Console.WriteLine();
    using (var th = new Thing()) Console.WriteLine("using"); long big2 = 1L << 40; ulong ub = ulong.MaxValue; Console.WriteLine(big2 + " " + ub + " " + (ub >> 60) + " " + (big2 % 1000) + " " + (int)big2);
    decimal m1 = 1.1m, m2 = 2.2m; Console.WriteLine(m1 + m2 > 3); char ch = 'a'; ch++; Console.WriteLine(ch + " " + char.IsLetter(ch) + " " + (ch + 1));
    Console.WriteLine(string.Format("{0,6}|{1,-6}|{2:N2}|{3:X4}", 42, "ab", 12345.678, 255)); Console.WriteLine(double.NaN > 1 ? "nan>" : "nan"); Console.WriteLine(!(double.NaN < 1) ? "ok" : "bad");
  }
  static IEnumerable<int> Evens() { for (int i = 0; i < 12; i += 2) yield return i; }
}
public class Thing : IDisposable { public void Dispose() { Console.WriteLine("disposed"); } }
/// Never comes to an end by itself.
public static class Endless { public static int Spin() { int i = 0; while (true) i++; } }

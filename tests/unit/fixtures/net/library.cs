using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Deep.Er;

namespace Deep.Er {
  public interface IMove { void Move(double d); double At { get; set; } }
  public struct Car : IMove, IComparable<Car> {
    public double At { get; set; } public string Tag;
    public void Move(double d) { At += d; }
    public int CompareTo(Car o) { return At.CompareTo(o.At); }
    public static implicit operator Car(string s) { return new Car { Tag = s, At = s.Length }; }
    public static explicit operator double(Car c) { return c.At; }
    public static bool operator ==(Car a, Car b) { return a.At == b.At; }
    public static bool operator !=(Car a, Car b) { return !(a == b); }
    public override bool Equals(object o) { return o is Car && ((Car)o) == this; }
    public override int GetHashCode() { return At.GetHashCode(); }
  }
  public class Bag<T> : IEnumerable<T> {
    T[] items = new T[2]; int n;
    public int Count { get { return n; } }
    public T this[int i] { get { return items[i]; } set { items[i] = value; } }
    public ref T Ref(int i) { return ref items[i]; }
    public void Add(T x) { if (n == items.Length) Array.Resize(ref items, n * 2); items[n++] = x; }
    public IEnumerator<T> GetEnumerator() { for (int i = 0; i < n; i++) yield return items[i]; }
    IEnumerator IEnumerable.GetEnumerator() { return GetEnumerator(); }
  }
  public class Clock {
    public event EventHandler<TickArgs> Tick; public event Action Done;
    public void Run(int n) { for (int i = 0; i < n; i++) if (Tick != null) Tick(this, new TickArgs { N = i }); Done?.Invoke(); }
  }
  public class TickArgs : EventArgs { public int N; }
  public abstract class Animal { public virtual string Say() { return "..."; } public string Twice() { return Say() + Say(); } }
  public class Dog : Animal { public override string Say() { return "wuf"; } }
  public class Puppy : Dog { public new string Say() { return "wif"; } }
  public class Loud : Puppy { public string Base() { return base.Say(); } }
  public class Tree { public List<Tree> Kids = new List<Tree>(); public int V; public int Sum { get { return V + Kids.Sum(k => k.Sum); } } }
  public class Holder<T> where T : new() { public static readonly T Zero = new T(); public T Make() { return new T(); } }
  public class Point { public int X = 3; public override string ToString() { return "P" + X; } }
  [Flags] public enum Dir : byte { None = 0, Up = 1, Down = 2, Left = 4, Right = 8, All = 15 }
  public class ByLen : IComparer<string>, IEqualityComparer<string> {
    public int Compare(string a, string b) { return a.Length != b.Length ? a.Length - b.Length : string.CompareOrdinal(a, b); }
    public bool Equals(string a, string b) { return a.Length == b.Length; } public int GetHashCode(string a) { return a.Length; }
  }
  public class Res : IDisposable { string n; public Res(string n) { this.n = n; Console.WriteLine("+" + n); } public void Dispose() { Console.WriteLine("-" + n); } }
  public static class Ext { public static string Shout(this string s, int n = 1) { return s.ToUpper() + new string('!', n); } public static T Second<T>(this IEnumerable<T> l) { return l.Skip(1).First(); } }
}
public static class Program {
  static string J<T>(IEnumerable<T> l) { return "[" + string.Join(",", l.Select(x => x == null ? "null" : x.ToString()).ToArray()) + "]"; }
  static int Params(string head, params int[] rest) { return head.Length + rest.Sum(); }
  static async Task<int> Slow(int n) { await Task.Delay(1); if (n < 0) throw new InvalidOperationException("neg"); return n * 2; }
  static async Task<string> Chain() { int a = await Slow(3); int b = await Slow(a); var all = await Task.WhenAll(Slow(1), Slow(2)); return a + "," + b + "," + all.Sum(); }
  static async Task<string> Bad() { try { await Slow(-1); return "no"; } catch (InvalidOperationException e) { return "caught " + e.Message; } finally { Console.WriteLine("async finally"); } }
  static IEnumerable<long> Fib() { long a = 0, b = 1; while (true) { yield return a; long t = a + b; a = b; b = t; } }
  static bool Filter(Exception e, string w) { Console.WriteLine("filter " + w); return e.Message == w; }
  static (int min, int max) Range(int[] a) { return (a.Min(), a.Max()); }
  static int Nest(int d) { try { if (d == 0) throw new Exception("deep"); return Nest(d - 1); } finally { if (d % 2 == 0) Console.Write("f" + d + " "); } }
  static double Num(object o) { switch (o) { case int i when i > 10: return 1; case int i: return i / 2.0; case string s: return s.Length; case double[] a: return a.Length * 100; case null: return -1; default: return -2; } }
  public static void Main() {
    Deep.Er.IMove m = new Deep.Er.Car(); m.Move(2); m.Move(3); Console.WriteLine(m.At); Deep.Er.Car c = (Deep.Er.Car)m; c.Move(10); Console.WriteLine(m.At + " " + c.At);
    Deep.Er.Car w = "hello"; Console.WriteLine(w.Tag + (double)w + (w == c) + w.Equals("five5") + w.Equals((Deep.Er.Car)"other"));
    var bag = new Deep.Er.Bag<Deep.Er.Car>(); bag.Add("a"); bag.Add("bbb"); bag.Add("cc"); bag.Ref(0).Move(9); Console.WriteLine(J(bag.Select(x => x.At)) + " " + bag.Max().Tag + bag.OrderBy(x => x).First().Tag + " " + bag.Count);
    var ints = new Deep.Er.Bag<int> { 4, 5, 6 }; ref int r5 = ref ints.Ref(1); r5 *= 10; ints[2]++; Console.WriteLine(J(ints)); foreach (var q in ints) Console.Write(q + ";"); Console.WriteLine();
    var clock = new Deep.Er.Clock(); int ticks = 0; EventHandler<Deep.Er.TickArgs> h = (s, e) => ticks += e.N; clock.Tick += h; clock.Tick += (s, e) => Console.Write("t" + e.N + " "); clock.Done += () => Console.WriteLine("done"); clock.Run(4); clock.Tick -= h; clock.Run(2); Console.WriteLine(ticks);
    Deep.Er.Animal an = new Deep.Er.Loud(); Console.WriteLine(an.Say() + an.Twice() + ((Deep.Er.Puppy)an).Say() + ((Deep.Er.Loud)an).Base());
    var tree = new Deep.Er.Tree { V = 1, Kids = { new Deep.Er.Tree { V = 2 }, new Deep.Er.Tree { V = 3, Kids = { new Deep.Er.Tree { V = 4 } } } } }; Console.WriteLine(tree.Sum);
    Console.WriteLine(Deep.Er.Holder<Deep.Er.Point>.Zero + " " + new Deep.Er.Holder<Deep.Er.Point>().Make().X + " " + Deep.Er.Holder<int>.Zero);
    var d = Deep.Er.Dir.Up | Deep.Er.Dir.Left; Console.WriteLine(d + " " + d.HasFlag(Deep.Er.Dir.Up) + " " + (d & Deep.Er.Dir.Down) + " " + (Deep.Er.Dir)15 + " " + Enum.Parse(typeof(Deep.Er.Dir), "Down") + " " + J(Enum.GetNames(typeof(Deep.Er.Dir))) + " " + (byte)d + " " + Enum.GetValues(typeof(Deep.Er.Dir)).Length); Deep.Er.Dir pd; Console.WriteLine(Enum.TryParse("up", true, out pd) + " " + pd);
    var names = new[] { "pear", "fig", "banana", "kiwi", "apple" }; Array.Sort(names, new Deep.Er.ByLen()); Console.WriteLine(J(names)); Console.WriteLine(J(names.Distinct(new Deep.Er.ByLen())) + J(names.OrderByDescending(n => n.Length).ThenBy(n => n)) + J(names.GroupBy(n => n.Length).Select(g => g.Key + ":" + g.Count())));
    var sd = new SortedDictionary<string, int>(new Deep.Er.ByLen()) { { "zzz", 1 }, { "a", 2 }, { "mm", 3 } }; Console.WriteLine(J(sd.Select(k => k.Key + k.Value)) + J(sd.Keys)); var ci = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase) { { "Key", 1 } }; Console.WriteLine(ci["KEY"] + " " + ci.ContainsKey("kEy"));
    using (new Deep.Er.Res("one")) using (new Deep.Er.Res("two")) Console.WriteLine("body"); Console.WriteLine("quiet".Shout(3) + names.Second() + Params("abc", 1, 2, 3) + Params("abc"));
    Console.WriteLine(Chain().Result); Console.WriteLine(Bad().Result); try { Slow(-1).Wait(); } catch (AggregateException e) { Console.WriteLine("agg"); } catch (InvalidOperationException) { Console.WriteLine("agg"); }
    Console.WriteLine(J(Fib().Skip(5).Take(8)) + " " + Fib().First(x => x > 1000) + " " + J(Fib().TakeWhile(x => x < 30)));
    try { throw new Exception("b"); } catch (Exception e) when (Filter(e, "a")) { Console.WriteLine("A"); } catch (Exception e) when (Filter(e, "b")) { Console.WriteLine("B"); } try { Nest(5); } catch (Exception e) { Console.WriteLine(e.Message); }
    var (lo, hi) = Range(new[] { 5, 2, 9 }); var tup = (a: 1, b: "x"); tup.a += 5; var copy = tup; copy.b = "y"; Console.WriteLine(lo + " " + hi + " " + tup + " " + copy.b + tup.Item2 + " " + tup.Equals((6, "x")));
    Console.WriteLine(Num(4) + " " + Num(40) + " " + Num("four") + " " + Num(new double[3]) + " " + Num(null) + " " + Num(4.5)); int Local(int x) { return x <= 1 ? 1 : x * Local(x - 1); } Console.WriteLine(Local(10));
    var anon = new { Name = "n", Size = 3 }; var anon2 = new { Name = "n", Size = 3 }; Console.WriteLine(anon + " " + anon.Equals(anon2) + " " + (anon == anon2) + " " + (anon.GetHashCode() == anon2.GetHashCode()));
    var rx = new Regex(@"(?<y>\d{4})-(?<m>\d\d)"); var mt = rx.Match("on 2026-12 and 2027-01"); Console.WriteLine(mt.Success + mt.Value + mt.Groups["m"].Value + mt.Index + rx.Matches("2026-12 2027-01").Count + rx.Replace("2026-12", "${m}/$1") + " " + Regex.Replace("abc", "[ac]", x => x.Value.ToUpper()) + " " + J(Regex.Split("a1b22c", @"\d+")) + Regex.IsMatch("ABC", "abc", RegexOptions.IgnoreCase));
    var sb = new StringBuilder("abc"); sb.Insert(1, "XY").Replace("c", "cc").Remove(0, 1).Append('z', 3).AppendLine(); sb[0] = 'Q'; Console.Write(sb); Console.WriteLine(sb.Length);
    var ms = new MemoryStream(); var bw = new BinaryWriter(ms); bw.Write(3); bw.Write(2.5); bw.Write("hé"); bw.Write(true); bw.Write((byte)7); bw.Write(1.5f); bw.Write(5L); bw.Flush(); ms.Position = 0; var br = new BinaryReader(ms); Console.WriteLine(ms.Length + " " + br.ReadInt32() + br.ReadDouble() + br.ReadString() + br.ReadBoolean() + br.ReadByte() + br.ReadSingle() + br.ReadInt64());
    var sr = new StringReader("l1\nl2\r\nl3"); string line; int cnt = 0; while ((line = sr.ReadLine()) != null) Console.Write(line + "/" + ++cnt + " "); Console.WriteLine(); Console.WriteLine(Encoding.UTF8.GetString(Encoding.UTF8.GetBytes("añ€")) + Encoding.UTF8.GetBytes("añ€").Length + BitConverter.ToString(BitConverter.GetBytes(1.0)) + BitConverter.ToInt32(BitConverter.GetBytes(-5), 0));
    int total = 0; Parallel.For(0, 10, i => Interlocked.Add(ref total, i)); object gate = new object(); Parallel.ForEach(names, n => { lock (gate) total += n.Length; }); Console.WriteLine(total); var th = new Thread(() => total = -1); th.Start(); th.Join(); Console.WriteLine(total);
    double[] da = { 3, 1, 2 }; string[] sa = { "c", "a", "b" }; Array.Sort(da, sa); Console.WriteLine(J(da) + J(sa) + Array.IndexOf(sa, "c") + Array.BinarySearch(da, 2.0) + J(Array.ConvertAll(da, x => x * 2)) + Array.Exists(da, x => x > 2)); Array.Reverse(da); Array.Clear(da, 0, 1); var da2 = (double[])da.Clone(); da2[1] = 9; Array.Copy(da, 1, da2, 0, 2); Console.WriteLine(J(da) + J(da2));
    bool[] flags = new bool[4]; flags[2] = true; char[] cs = "hello".ToCharArray(); Array.Reverse(cs); cs[0]++; Console.WriteLine(J(flags) + new string(cs) + cs.Length + (cs[1] == 'l') + (char)(cs[2] + 1) + char.ToUpper(cs[3])); long[] ls = { 1L << 60, 5 }; ls[0] += 1; Console.WriteLine(ls[0] + ls[1]); uint[] us = { 4000000000 }; us[0] += 500000000; Console.WriteLine(us[0]); byte[] bs = { 250 }; bs[0] += 10; Console.WriteLine(bs[0]); sbyte sby = -128; sby--; Console.WriteLine(sby); ushort ush = 65535; ush++; Console.WriteLine(ush); float fl = 0.1f + 0.2f; Console.WriteLine(fl == 0.3f); Console.WriteLine((double)fl); float third = 1f / 3; Console.WriteLine(third + " " + (third * 3 == 1f));
    int[,,] cube = new int[2, 3, 4]; cube[1, 2, 3] = 7; cube[1, 2, 3] += 1; Console.WriteLine(cube.Length + " " + cube[1, 2, 3] + " " + cube.Rank); var cars = new Deep.Er.Car[2, 2]; cars[1, 1].Move(4); cars[1, 1].Tag = "g"; Console.WriteLine(cars[1, 1].At + cars[1, 1].Tag + cars[0, 0].At);
    Console.WriteLine(typeof(Deep.Er.Car).Name + " " + typeof(Deep.Er.Car).FullName + " " + typeof(int).FullName + " " + typeof(List<int>).Name + " " + (typeof(string) == "x".GetType()) + " " + new int[0].GetType().Name + " " + typeof(Deep.Er.Dir).IsEnum + typeof(Deep.Er.Animal).IsAssignableFrom(typeof(Deep.Er.Dog)));
    Console.WriteLine(5 / 2.0 + " " + 1e20 + " " + 1e-7 + " " + 123456789.123 + " " + double.MaxValue + " " + double.PositiveInfinity + " " + -0.0 + " " + 100.0 + " " + 0.1f + " " + 1e10f); Console.WriteLine(1234.5678.ToString("F2") + " " + 0.5.ToString("P0", CultureInfo.InvariantCulture) + " " + 42.ToString("D5") + " " + 255.ToString("x") + " " + 1e6.ToString("N0") + " " + 3.14159.ToString("#.##") + " " + 12.0.ToString("000.0") + " " + (-5).ToString("+0;-0") + " " + 1234.5.ToString("E2") + " " + 0.000123.ToString("G2"));
    Console.WriteLine(Math.Round(2.5) + " " + Math.Round(3.5) + " " + Math.Round(-2.5) + " " + Math.Round(2.345, 2) + " " + Math.Round(2.5, MidpointRounding.AwayFromZero) + " " + Math.Floor(-1.5) + " " + Math.Ceiling(-1.5) + " " + Math.Truncate(-1.5) + " " + Math.Sign(-3) + " " + Math.Max(3, 7L) + " " + Math.Abs(-7) + " " + Math.Pow(2, 10) + " " + Math.Atan2(1, 1) + " " + Math.IEEERemainder(5, 3));
    int? n1 = null, n2 = 5; Console.WriteLine((n1 + n2).HasValue + " " + (n1 < n2) + " " + (n2 * 2) + " " + (n1 ?? n2) + " " + n1.GetValueOrDefault(8) + " " + n2.GetValueOrDefault() + " [" + n1 + "] " + n2.ToString() + " " + n2.Equals(5)); bool? b3 = null; Console.WriteLine((b3 | true) + " " + (b3 & false) + " " + (b3 == true)); DateTime t0 = new DateTime(2026, 12, 28, 10, 30, 0); Console.WriteLine(t0.AddDays(5).ToString("yyyy-MM-dd HH:mm") + " " + t0.DayOfWeek + " " + (t0.AddHours(30) - t0).TotalDays + " " + (t0 < t0.AddDays(1)) + " " + t0.DayOfYear + " " + TimeSpan.FromMinutes(90) + " " + new DateTime(2024, 2, 29).AddYears(1).ToString("d.M.yyyy"));
    var ll = new LinkedList<int>(new[] { 1, 2, 3 }); ll.AddAfter(ll.First, 9); ll.Remove(2); ll.AddFirst(0); Console.WriteLine(J(ll) + ll.Last.Previous.Value); var qu = new Queue<string>(); qu.Enqueue("a"); qu.Enqueue("b"); qu.Dequeue(); qu.Enqueue("c"); Console.WriteLine(J(qu) + qu.Peek() + qu.Count); var st = new Stack<int>(new[] { 1, 2, 3 }); st.Push(4); st.Pop(); Console.WriteLine(J(st) + st.Peek()); var hs = new HashSet<int> { 1, 2, 3 }; hs.IntersectWith(new[] { 2, 3, 4 }); hs.UnionWith(new[] { 9 }); Console.WriteLine(J(hs.OrderBy(x => x)) + hs.Add(9) + hs.IsSubsetOf(new[] { 2, 3, 9, 10 })); var ba = new BitArray(10); ba[3] = true; ba.Set(5, true); Console.WriteLine(ba.Cast<bool>().Count(x => x) + " " + ba.Length);
    Console.WriteLine(J(from x in Enumerable.Range(1, 5) from y in Enumerable.Range(x, 2) where (x + y) % 2 == 1 let z = x * y orderby z descending select z) + J(names.Zip(da, (a, b) => a + b)) + J(names.Select((n, i) => i + n[0].ToString())) + names.Aggregate("", (a, b) => a + b[0]) + names.Any(n => n.StartsWith("k")) + names.All(n => n.Length > 3) + J(new[] { 1, 2, 3, 4, 5 }.Reverse().Skip(1).TakeWhile(x => x > 1)) + new[] { 1.5, 2.5 }.Average() + J(new object[] { 1, "a", 2.5, 3 }.OfType<int>()) + J(names.ToDictionary(n => n[0], n => n.Length).Select(k => k.Key.ToString() + k.Value)) + J(new[] { 1, 2 }.Concat(new[] { 2, 3 }).Union(new[] { 7 }).Except(new[] { 1 })) + new List<int>().FirstOrDefault() + names.Last() + J(names.ToLookup(n => n.Length)[4]) + new[] { 3, 1, 2 }.OrderBy(x => x).ElementAt(1));
    object ob = 3; ob = (int)ob + 1; IComparable cmp = 5; Console.WriteLine(ob + " " + cmp.CompareTo(3) + " " + (ob is IComparable) + " " + ((IFormattable)3.14159).ToString("0.0", CultureInfo.InvariantCulture)); ArrayList al = new ArrayList { 1, "two", 3.0 }; al.Add('4'); Console.WriteLine(al.Count + " " + al[1] + (al[0] is int) + (al[2] is double) + (al[3] is char)); Hashtable ht = new Hashtable(); ht["k"] = 5; ht[3] = "v"; Console.WriteLine((int)ht["k"] + (string)ht[3] + (ht["none"] == null)); foreach (DictionaryEntry de in new Hashtable { { "a", 1 } }) Console.WriteLine(de.Key + "=" + de.Value);
    long l1 = -1; Console.WriteLine((ulong)l1 + " " + (uint)l1 + " " + (l1 >> 8) + " " + (long)((ulong)l1 >> 60) + " " + (0xFFFFFFFFL & l1) + " " + unchecked((int)0x80000000) + " " + (5 ^ 3) + (~5) + (6 & 3 | 8) + " " + (long)3.7e10 + " " + unchecked((int)(uint)3000000000) + " " + (1 << 33) + " " + (1L << 33) + " " + long.MaxValue / 3 + " " + long.MinValue % 7 + " " + (ulong.MaxValue / 3) + " " + (double)ulong.MaxValue + " " + (float)long.MaxValue); string sn = null; Console.WriteLine("[" + sn + "]" + (sn?.Length ?? -1) + string.IsNullOrEmpty(sn) + "a,b,,c".Split(',').Length + "a,b,,c".Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries).Length + " x ".Trim() + "abc".IndexOf("c") + "abc".Substring(1, 1) + "a".PadLeft(3, '*') + string.Compare("a", "B", true) + "abcabc".LastIndexOf('b') + "AbC".ToLower() + "x{0}y{1}".Replace("{", "<") + string.Concat("a", 1, 'c', 2.5) + "é".Normalize().Length + "a-b_c".Split('-', '_').Length);
    var rnd = new Random(42); Console.WriteLine(rnd.Next(100) + " " + rnd.Next(5, 10) + " " + rnd.NextDouble()); Console.WriteLine(new Guid("{D3C4A5B6-0001-0002-0304-05060708090A}") + " " + Guid.Empty + " " + (new Guid("d3c4a5b6-0001-0002-0304-05060708090a") == new Guid("{D3C4A5B6-0001-0002-0304-05060708090A}")) + " " + new Guid("d3c4a5b6-0001-0002-0304-05060708090a").ToString("N"));
    try { var dd = new Dictionary<string, int>(); Console.WriteLine(dd["no"]); } catch (KeyNotFoundException) { Console.WriteLine("nokey"); } try { new List<int>()[0]++; } catch (ArgumentOutOfRangeException) { Console.WriteLine("norange"); } try { int.Parse("x1"); } catch (FormatException) { Console.WriteLine("noformat"); } int pi; double pf; Console.WriteLine(int.TryParse("12", out pi) + " " + pi + " " + int.TryParse("1.5", out pi) + pi + double.TryParse("1.5e3", NumberStyles.Any, CultureInfo.InvariantCulture, out pf) + pf); try { ((object)"s").GetHashCode(); Deep.Er.Animal na = null; na.Say(); } catch (NullReferenceException) { Console.WriteLine("nullref"); } try { try { throw new ArgumentException("inner"); } catch (Exception e) { throw new InvalidOperationException("outer", e); } } catch (Exception e) { Console.WriteLine(e.Message + "<" + e.InnerException.Message + " " + e.InnerException.GetType().Name); } try { try { throw new Exception("again"); } catch { throw; } } catch (Exception e) { Console.WriteLine(e.Message); }
    Func<int, Func<int, int>> add = x => y => x + y; Console.WriteLine(add(3)(4)); var fs = new List<Func<int>>(); for (int i = 0; i < 3; i++) { int k = i; fs.Add(() => k * k + i); } Console.WriteLine(J(fs.Select(f => f()))); Comparison<int> cmpi = (x, y) => y.CompareTo(x); var li = new List<int> { 1, 3, 2 }; li.Sort(cmpi); Console.WriteLine(J(li) + li.FindIndex(x => x == 2) + J(li.GetRange(1, 2)) + li.RemoveAll(x => x > 2) + li.Count); li.InsertRange(1, new[] { 7, 8 }); li.Reverse(0, 2); Console.WriteLine(J(li) + li.Contains(8) + li.TrueForAll(x => x > 0)); goto end; end: Console.WriteLine("end");
  }
}

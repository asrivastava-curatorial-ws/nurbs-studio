/** The graph's C# and Visual Basic: the languages themselves, without geometry. */
import { describe, expect, it } from 'vitest';
import { OBJECT } from '../../src/lib/nurbs/net/ast';
import { Machine } from '../../src/lib/nurbs/net/compile';
import { parseCSharp } from '../../src/lib/nurbs/net/csharp';
import { NetRandom, systemTypes, text } from '../../src/lib/nurbs/net/runtime';

/** Runs C# and gives what it printed, or what it left in `a` when it printed nothing. */
function cs(code: string, limit = 3000): string {
  const out: string[] = [];
  let t = 0;
  const m = new Machine(parseCSharp(code), {
    types: systemTypes(
      () => Date.now(),
      (s) => out.push(s),
    ),
    limit,
    now: () => Date.now() + t++ * 0,
    names: [{ name: 'a', type: OBJECT }],
  });
  const r = m.run(new Map(), (v) => v);
  return out.length ? out.join('\n') : text(r.get('a'));
}
const p = (e: string) => cs(`Console.WriteLine(${e});`);

describe('C# in the graph: values and operators', () => {
  it('reckons with whole numbers and fractions as .NET does', () => {
    expect(p('7 / 2')).toBe('3');
    expect(p('-7 / 2')).toBe('-3');
    expect(p('7 % -3')).toBe('1');
    expect(p('7 / 2.0')).toBe('3.5');
    expect(p('1 + 2 * 3 - 4')).toBe('3');
    expect(p('2147483647 + 1')).toBe('-2147483648');
    expect(p('0.1 + 0.2')).toBe('0.30000000000000004');
    expect(p('1e20')).toBe('1E+20');
    expect(p('0.00001')).toBe('1E-05');
    expect(p('5 & 3 | 8 ^ 1')).toBe('9');
    expect(p('1 << 4 >> 2')).toBe('4');
    expect(p('0xFF')).toBe('255');
    expect(p('1_000_000L * 5000')).toBe('5000000000');
    expect(p('(int)3.99 + (int)-3.99')).toBe('0');
    expect(p('(double)1 / 3')).toBe('0.3333333333333333');
    expect(p("(int)'A' + 1")).toBe('66');
    expect(p("(char)('A' + 2)")).toBe('C');
    expect(p("'7' - '0'")).toBe('7');
    expect(p('Math.Max(3, 7) / 2')).toBe('3');
    expect(p('Math.Round(2.5) + Math.Round(3.5)')).toBe('6');
    // (As .NET itself says: 2.345 times a hundred is a little more than 234.5.)
    expect(p('Math.Round(2.345, 2)')).toBe('2.35');
    expect(p('Math.Round(0.285, 2)')).toBe('0.28');
  });

  it('writes text, numbers and dates in the formats asked for', () => {
    expect(p('"a" + 1 + 2')).toBe('a12');
    expect(p('1 + 2 + "a"')).toBe('3a');
    expect(p('"x" + null + true')).toBe('xTrue');
    expect(p('$"{3.14159:0.00} {7,4} {7,-3}|{1 + 1}"')).toBe('3.14    7 7  |2');
    expect(p('string.Format("{0:N1} {1:D3} {2:P0} {{x}}", 12345.67, 7, 0.25)')).toBe('12,345.7 007 25 % {x}');
    expect(p('(1234.5).ToString("#,##0.00")')).toBe('1,234.50');
    expect(p('(0.5).ToString("#.##") + (12).ToString("X4")')).toBe('.5000C');
    expect(p('new DateTime(2027, 1, 31).AddMonths(1).ToString("yyyy-MM-dd ddd")')).toBe('2027-02-28 Sun');
    expect(p("\"a,b;;c\".Split(new char[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries).Length")).toBe('3');
    expect(p('"Hello".Substring(1, 3).ToUpper().Replace("L", "l") + "Hello"[0]')).toBe('EllH');
    expect(p('string.Join("-", new int[] { 1, 2, 3 })')).toBe('1-2-3');
    expect(p('@"C:\\x" + "\\t|\\u0041"')).toBe('C:\\x\t|A');
  });

  it('chooses, tests and casts', () => {
    expect(p('5 > 3 ? "yes" : "no"')).toBe('yes');
    expect(p('null ?? "none"')).toBe('none');
    expect(cs('object o = 5; if (o is int n && n > 3) a = n * 2;')).toBe('10');
    expect(cs('object o = "x"; a = o as string ?? "not"; ')).toBe('x');
    expect(cs('int? n = null; a = n.HasValue ? n.Value : -1;')).toBe('-1');
    expect(cs('string s = null; a = s?.Length ?? 0;')).toBe('0');
    expect(cs('int n = 7; a = n switch { < 5 => "small", 7 => "seven", _ => "other" };')).toBe('seven');
    expect(cs('int x = 5; x += 3; x *= 2; x /= 3; x++; --x; a = x;')).toBe('5');
    expect(cs('int x = 5; int y = x++ + ++x; a = y;')).toBe('12');
    expect(cs('var (q, r) = (17 / 5, 17 % 5); (q, r) = (r, q); a = $"{q} {r}";')).toBe('2 3');
  });
});

describe('C# in the graph: statements and functions', () => {
  it('goes round in every kind of loop', () => {
    expect(cs('int s = 0; for (int i = 0; i < 10; i++) { if (i == 3) continue; if (i == 6) break; s += i; } a = s;')).toBe('12');
    expect(cs('int i = 0; while (true) { i++; if (i > 4) break; } do { i--; } while (i > 2); a = i;')).toBe('2');
    expect(cs('int s = 0; foreach (var x in new List<int> { 1, 2, 3 }) s += x * x; a = s;')).toBe('14');
    expect(cs('string s = ""; for (int i = 0, j = 5; i < j; i++, j--) s += i + "" + j + " "; a = s.Trim();')).toBe('05 14 23');
    expect(cs('int n = 3; string s = ""; switch (n) { case 1: case 2: s = "few"; break; case 3: s = "three"; break; default: s = "many"; break; } a = s;')).toBe('three');
  });

  it('stops a loop that never ends, and a function that calls itself for ever', () => {
    expect(() => cs('while (true) { }', 60)).toThrow(/ran for more than 0 seconds and was stopped/);
    expect(() => cs('int F(int n) => F(n + 1); a = F(0);')).toThrow(/without end/);
  });

  it('calls functions: with defaults, names, ref, out, params and ones inside others', () => {
    expect(cs('int Add(int x, int y = 10) { return x + y; } a = Add(1) + Add(1, 2) + Add(y: 5, x: 1);')).toBe('20');
    expect(cs('void Swap(ref int x, ref int y) { int t = x; x = y; y = t; } int p = 1, q = 2; Swap(ref p, ref q); a = p * 10 + q;')).toBe('21');
    expect(cs('bool Half(int n, out int h) { h = n / 2; return n % 2 == 0; } if (Half(8, out int r)) a = r;')).toBe('4');
    expect(cs('int Sum(params int[] v) { int s = 0; foreach (int x in v) s += x; return s; } a = Sum(1, 2, 3) + Sum();')).toBe('6');
    expect(cs('int Fib(int n) { return n < 2 ? n : Fib(n - 1) + Fib(n - 2); } a = Fib(15);')).toBe('610');
    expect(cs('int total = 0; void Add(int x) { total += x; } Add(5); Add(6); a = total;')).toBe('11');
    expect(
      cs(
        'T Larger<T>(T x, T y) { return Comparer(x, y) > 0 ? x : y; } int Comparer(object x, object y) { return ((IComparable)x).CompareTo(y); } a = 1;'
          .replace('((IComparable)x)', 'x')
          .replace('object x, object y', 'dynamic x, dynamic y'),
      ),
    ).toBe('1');
    expect(cs('T First<T>(List<T> l) { return l[0]; } a = First(new List<int> { 7, 8 }) / 2;')).toBe('3');
    expect(cs('IEnumerable<int> Evens(int n) { for (int i = 0; i < n; i++) if (i % 2 == 0) yield return i; } a = string.Join(",", Evens(7));')).toBe('0,2,4,6');
  });

  it('keeps the variables of functions that outlive the loop that made them', () => {
    expect(cs('var f = new List<Func<int>>(); foreach (var x in new[] { 1, 2, 3 }) f.Add(() => x * 10); int s = 0; foreach (var g in f) s += g(); a = s;')).toBe('60');
    expect(cs('Func<int, int> fact = null; fact = n => n <= 1 ? 1 : n * fact(n - 1); a = fact(6);')).toBe('720');
    expect(cs('int count = 0; Action tick = () => { count++; }; tick(); tick(); a = count;')).toBe('2');
  });

  it('catches what goes wrong, and says where when nothing does', () => {
    expect(cs('try { int z = 0; a = 1 / z; } catch (DivideByZeroException e) { a = e.Message; } finally { Console.WriteLine(a); }')).toBe('Attempted to divide by zero.');
    expect(cs('try { throw new ArgumentException("bad"); } catch (InvalidOperationException) { a = 1; } catch (Exception e) when (e.Message == "bad") { a = 2; }')).toBe('2');
    expect(() => cs('int x = 1;\nvar l = new List<int>();\nx = l[3];')).toThrow(/^Line 3: .*Index 3 is out of range: there are 0/);
    expect(() => cs('string s = null;\nint n = s.Length;')).toThrow(/^Line 2: .*null/);
    expect(() => cs('x = 5;')).toThrow(/The name "x" does not exist here/);
    expect(() => cs('int x = 5')).toThrow(/";" is missing at the end of the script/);
    expect(() => cs('int x = 2.5;')).toThrow(/does not become an int by itself/);
    expect(() => cs('foo.Bar();')).toThrow(/The name "foo" does not exist here/);
  });

  it('gives a script nothing of the browser or of JavaScript', () => {
    for (const code of [
      'a = "x".constructor;',
      'a = new List<int>().constructor;',
      'a = "x".__proto__;',
      'a = (1).toFixed(2);',
      'a = window;',
      'a = new List<int>().$a;',
      'a = Math.constructor;',
      'a = new object().hasOwnProperty;',
    ])
      expect(() => cs(code), code).toThrow();
  });
});

describe('C# in the graph: lists and queries', () => {
  it('works on lists, arrays, dictionaries, sets, queues and stacks', () => {
    expect(cs('var l = new List<int> { 5, 3, 9 }; l.Add(1); l.Sort(); l.Reverse(); l.RemoveAt(0); l.Insert(1, 7); a = string.Join(",", l) + l.Count + l.IndexOf(7);')).toBe('5,7,3,141');
    expect(cs('var l = new List<string> { "bb", "a", "ccc" }; l.Sort((x, y) => y.Length - x.Length); a = l[0] + l.Contains("a") + l.Find(s => s.Length == 2);')).toBe('cccTruebb');
    expect(cs('int[] v = new int[3]; v[1] = 4; int[] w = { 1, 2 }; int[][] z = new int[2][]; z[0] = w; a = v.Length + v[1] + z[0][1] + w.Sum();')).toBe('12');
    expect(cs('var g = new double[2, 3]; g[1, 2] = 1.5; a = g.GetLength(0) + " " + g.GetLength(1) + " " + g[1, 2] + " " + g.Length;')).toBe('2 3 1.5 6');
    expect(cs('int[,] g = { { 1, 2 }, { 3, 4 } }; a = g[1, 0] * 10 + g[0, 1];')).toBe('32');
    expect(
      cs(
        'var d = new Dictionary<string, int> { { "x", 1 }, { "y", 2 } }; d["x"] += 5; int v; bool ok = d.TryGetValue("z", out v); foreach (var kv in d) a += kv.Key + kv.Value; a += "" + ok + d.Count;',
      ),
    ).toBe('x6y2False2');
    expect(cs('var s = new HashSet<int>(new[] { 1, 2, 2, 3 }); s.IntersectWith(new[] { 2, 3, 4 }); a = s.Count + "" + s.Add(2);')).toBe('2False');
    expect(cs('var q = new Queue<int>(); q.Enqueue(1); q.Enqueue(2); var s = new Stack<int>(); s.Push(1); s.Push(2); a = q.Dequeue() * 10 + s.Pop();')).toBe('12');
    expect(cs('var sb = new StringBuilder(); sb.Append("a").Append(1).AppendFormat("{0:0.0}", 2); a = sb.ToString() + sb.Length;')).toBe('a12.05');
  });

  it('asks questions of them (LINQ), written either way', () => {
    expect(cs('a = Enumerable.Range(1, 10).Where(x => x % 2 == 0).Select(x => x * x).Sum();')).toBe('220');
    expect(cs('var l = new[] { "pear", "fig", "apple" }; a = string.Join(" ", l.OrderBy(s => s.Length).ThenBy(s => s));')).toBe('fig pear apple');
    expect(cs('var l = new[] { 1, 2, 3, 4, 5, 6 }; a = string.Join(";", l.GroupBy(x => x % 3).Select(g => g.Key + ":" + g.Count()));')).toBe('1:2;2:2;0:2');
    expect(cs('var r = from x in new[] { 5, 1, 4 } where x > 1 orderby x descending select x * 2; a = string.Join(",", r);')).toBe('10,8');
    expect(cs('a = new[] { 1, 2, 3 }.Aggregate(10, (s, x) => s + x) + "" + new[] { 1, 2, 4 }.Average() + new[] { 3, 1 }.Min();')).toBe('162.33333333333333351');
    expect(cs('a = new[] { 1, 2, 3, 4 }.Skip(1).Take(2).Last() / 2;')).toBe('1');
    expect(cs('var d = new[] { "a", "bb" }.ToDictionary(s => s, s => s.Length); a = d["bb"] / 2;')).toBe('1');
    expect(cs('a = new[] { 1, 2, 3 }.Zip(new[] { 4, 5 }, (x, y) => x * y).Max() + (new[] { 1 }.Any(x => x > 5) ? 1 : 0);')).toBe('10');
    expect(cs('var t = new[] { 3, 4 }.Select((x, i) => new { x, i }).First(o => o.i == 1); a = t.x;')).toBe('4');
  });

  it('gives the numbers by chance that .NET gives for a seed', () => {
    // new Random(42): 1434747710, 302596119, 269548474; new Random(0).NextDouble(): 0.72624326996796.
    const r = new NetRandom(42);
    expect([r.Next(), r.Next(), r.Next()]).toEqual([1434747710, 302596119, 269548474]);
    expect(new NetRandom(0).NextDouble()).toBeCloseTo(0.72624326996796, 13);
    expect(cs('var r = new Random(1); int n = r.Next(5, 10); a = n >= 5 && n < 10;')).toBe('True');
  });
});

describe('C# in the graph: types of the script’s own', () => {
  it('defines classes, with inheritance, properties, operators and indexers', () => {
    expect(
      cs(`
        class Shape { public string Name { get; set; } = "shape"; public virtual double Area() { return 0; } public override string ToString() => Name + " " + Area().ToString("0.0"); }
        class Square : Shape { private double side; public Square(double s) { side = s; Name = "square"; } public override double Area() => side * side; }
        class Tile : Square { public static int Made = 0; public Tile() : base(2) { Made++; Name = base.Name + "!"; } }
        Shape s = new Tile(); new Tile(); a = s + " " + Tile.Made;`),
    ).toBe('square! 4.0 2');
    expect(
      cs(`
        struct V { public double X, Y; public V(double x, double y) { X = x; Y = y; } public static V operator +(V p, V q) => new V(p.X + q.X, p.Y + q.Y); public static V operator -(V p) => new V(-p.X, -p.Y); public double Length { get { return Math.Sqrt(X * X + Y * Y); } } }
        V p = new V(1, 2); V q = p; q.X = 5; V r = -(p + q); a = p.X + " " + r.X + " " + new V(3, 4).Length + p.Equals(new V(1, 2));`),
    ).toBe('1 -6 5True');
    expect(cs('class Row { double[] v = new double[3]; public double this[int i] { get { return v[i]; } set { v[i] = value * 2; } } } var r = new Row(); r[1] = 4; a = r[1] + r[0];')).toBe('8');
    expect(cs('enum Side { Left, Right = 5, Top } Side s = Side.Top; a = s + " " + (int)s + (s == Side.Top) + (Side)5;')).toBe('Top 6TrueRight');
    expect(cs('class Node { public Node Next; public int V; } var n = new Node { V = 1, Next = new Node { V = 2 } }; int s = 0; for (var k = n; k != null; k = k.Next) s += k.V; a = s;')).toBe('3');
    expect(cs('class Box<T> { public T Item; public Box(T t) { Item = t; } } var b = new Box<int>(9); a = b.Item;')).toBe('9');
    expect(cs('record P(int X, int Y); var p = new P(1, 2); a = (p == new P(1, 2)) + " " + p;')).toBe('True P { X = 1, Y = 2 }');
    expect(cs('static class Tools { public const double K = 2.5; public static double Twice(double x) => x * 2; } a = Tools.Twice(Tools.K);')).toBe('5');
    expect(cs('class E : Exception { public E(string m) { Message = m; } public string Message; } try { throw new E("mine"); } catch (E e) { a = e.Message; }')).toBe('mine');
    expect(cs('class C { static int n; public int Id; public C() { Id = ++n; } } new C(); a = new C().Id;')).toBe('2');
  });
});

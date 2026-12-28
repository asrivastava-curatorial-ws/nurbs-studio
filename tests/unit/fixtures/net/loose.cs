using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

public enum Finish { Raw, Sanded, Painted }
public class Part
{
    public string Name { get; set; }
    public double Weight { get; set; }
    public int Count { get; set; }
    public Finish Finish { get; set; }
    public List<double> Sizes { get; set; } = new List<double>();
    public Dictionary<string, string> Notes { get; set; } = new Dictionary<string, string>();
    public Part Inner { get; set; }
    public double Total() => Weight * Count;
    public string Say(string to) => $"{to}: {Name}";
}
public class Mover
{
    public int Steps;
    public int this[int i] { get => i * 10 + Steps; set => Steps = value - i; }
    public static Mover operator +(Mover a, Mover b) => new Mover { Steps = a.Steps + b.Steps };
}
public static class Program
{
    static void Line(object o) => Console.WriteLine(o);
    static string Kind(int x) => "int " + x;
    static string Kind(double x) => "double " + x;
    static string Kind(string x) => "text " + x;
    static string Kind(object x) => "object";
    static dynamic Twice(dynamic x) => x + x;
    public static void Main()
    {
        // ------------------------------------------------ dynamic
        dynamic a = 3, b = 4.5, s = "ab";
        Line(a + b); Line(a * 2); Line(s + a); Line(a < b); Line(a == 3); Line(a != 3); Line(-a); Line(a - 1);
        Line(Kind(a)); Line(Kind(b)); Line(Kind(s)); Line(Kind((dynamic)new Mover()));
        Line(Twice(21)); Line(Twice("no")); Line(Twice(1.25));
        dynamic p = new Part { Name = "Gear", Weight = 1.5, Count = 4 };
        Line(p.Name); Line(p.Total()); Line(p.Say("part"));
        p.Name = "Wheel"; p.Count = p.Count + 1;
        Line(p.Name + " " + p.Count + " " + p.Total());
        dynamic m = new Mover { Steps = 2 };
        Line(m[3]); m[1] = 8; Line(m.Steps);
        dynamic n = m + new Mover { Steps = 5 };
        Line(n.Steps);
        dynamic list = new List<int> { 1, 2, 3 };
        list.Add(4); Line(list.Count); Line(list[2]);
        int whole = a; double real = b; string word = s;
        Line(whole + 1); Line(real + 1); Line(word.Length);
        foreach (dynamic q in new object[] { 1, "two", 3.5 }) Line(q + "!");
        if (a > 2 && a < 10) Line("between");
        Line(a > 2 ? "more" : "less");
        try { Line(p.Nothing); } catch (Microsoft.CSharp.RuntimeBinder.RuntimeBinderException) { Line("no such member"); }
        dynamic arr = new[] { 5, 6, 7 };
        Line(arr.Length); Line(arr[1]);
        dynamic x = null;
        Line(x == null);
        Func<int, int> f = v => v * v;
        dynamic g = f;
        Line(g(7));
        // ------------------------------------------------ JSON
        var part = new Part { Name = "Arm", Weight = 2.25, Count = 2, Finish = Finish.Painted, Sizes = { 1, 2.5 }, Notes = { ["a"] = "one", ["b"] = "two" }, Inner = new Part { Name = "Pin" } };
        string json = JsonConvert.SerializeObject(part);
        Line(json);
        var back = JsonConvert.DeserializeObject<Part>(json);
        Line(back.Name + " " + back.Finish + " " + back.Sizes.Sum() + " " + back.Notes["b"] + " " + back.Inner.Name + " " + (back.Inner.Inner == null));
        Line(JsonConvert.SerializeObject(new { x = 1, y = new[] { 1.5, 2 }, z = "q\"" }, Formatting.Indented));
        var o = JObject.Parse("{\"name\":\"Lift\",\"floors\":[1,2,3],\"door\":{\"open\":true,\"width\":0.9},\"none\":null}");
        Line((string)o["name"]); Line(o["floors"].Count()); Line((double)o["door"]["width"]); Line((bool)o["door"]["open"]);
        foreach (var t in o["floors"]) Line((int)t * 2);
        Line(o.SelectToken("door.width")); Line(o["none"].Type); Line(o["missing"] == null);
        o["name"] = "Stairs"; o["steps"] = 12; o.Remove("none");
        Line(o.ToString(Formatting.None));
        Line(o["floors"].ToObject<List<int>>().Sum());
        Line(o.Value<string>("name")); Line(string.Join(",", o.Properties().Select(q => q.Name)));
        dynamic d = JsonConvert.DeserializeObject("{\"title\":\"Arch\",\"span\":4.5,\"parts\":[{\"n\":1},{\"n\":2}]}");
        Line((string)d.title); Line((double)d.span * 2); foreach (var q in d.parts) Line((int)q.n + 1);
        var built = new JObject { ["k"] = "v", ["list"] = new JArray(1, 2, 3) };
        Line(built.ToString(Formatting.None));
        var many = JsonConvert.DeserializeObject<Dictionary<string, List<int>>>("{\"a\":[1,2],\"b\":[]}");
        Line(many["a"].Count + many["b"].Count);
        try { JsonConvert.DeserializeObject<Part>("{oops"); } catch (JsonException) { Line("that is no JSON"); }
        Line(System.Text.Json.JsonSerializer.Serialize(new Part { Name = "Cap" }));
        Line(System.Text.Json.JsonSerializer.Deserialize<Part>("{\"Name\":\"Lid\",\"Count\":3}").Count);
    }
}

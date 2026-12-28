/**
 * RhinoScript's language (VBScript), run by the interpreter on its own: no model, and a
 * stand-in for Rhino that only prints, adds and waits.
 */
import { describe, expect, it } from 'vitest';
import { ScriptError } from '../../src/studio/vbs/parse';
import { type HostMethod, Script, type ScriptHost, type Unit } from '../../src/studio/vbs/run';
import { text } from '../../src/studio/vbs/values';

class Stop extends Error {}

function stage(): { host: ScriptHost; out: string[]; breaths: () => number; stop: () => void } {
  const out: string[] = [];
  let breaths = 0;
  let stopping = false;
  const methods: Record<string, HostMethod> = {
    print: { wait: false, run: (a) => void out.push(a.map((x) => text(x)).join(' ')) },
    // A method that takes time, as those that work on the model do.
    later: { wait: true, run: async (a) => (await Promise.resolve(a[0] as number)) * 2 },
    nothing: { wait: true, run: async () => null },
    fails: {
      wait: true,
      run: async () => {
        throw new Error('Rhino.Fails: it always does.');
      },
    },
    point: { wait: false, run: () => [1, 2, 3] },
  };
  const host: ScriptHost = {
    object: (name) => name === 'rhino',
    method: (_object, name) => methods[name.toLowerCase()] ?? null,
    breathe: async () => {
      breaths++;
      await new Promise((r) => setTimeout(r, 0));
      if (stopping) throw new Stop('stopped');
    },
    stops: (e) => e instanceof Stop,
  };
  return {
    host,
    out,
    breaths: () => breaths,
    stop: () => {
      stopping = true;
    },
  };
}

async function run(source: string, before: readonly Unit[] = []): Promise<string[]> {
  const s = stage();
  await new Script([...before, { name: 'script', source }], s.host).run();
  return s.out;
}
const fails = async (source: string, why: RegExp) => {
  await expect(run(source)).rejects.toThrow(why);
};

describe('the language of RhinoScript', () => {
  it('reckons as VBScript does', async () => {
    expect(
      await run(`Rhino.Print 7 \\ 2 & " " & -7 Mod 3 & " " & 2 ^ 10 & " " & 7 / 2 & " " & 2 ^ 3 ^ 2 & " " & -2 ^ 2 & " " & 2 ^ -1
Rhino.Print Int(-2.5) & " " & Fix(-2.5) & " " & Round(2.5) & " " & Round(3.5) & " " & Round(2.346, 2) & " " & CInt("12") + 1 & " " & CInt(2.5) & " " & 7.5 \\ 2
Rhino.Print (1 = 1) & " " & (Not (2 > 3)) & " " & (5 And 3) & " " & (5 Or 3) & " " & (5 Xor 3) & " " & (True And False) & " " & (Not 5) & " " & Sqr(16) & " " & Abs(-3.5)
Rhino.Print 1 / 3 & " " & 0.1 + 0.2 & " " & 1e21 & " " & 100000 * 100000 & " " & "3" + 4 & " " & "3" & 4 & " " & "a" + "b" & " " & &HFF
Rhino.Print 1 + 2 * 3 - 4 / 2 & " " & (1 + 2) * 3 & " " & 10 - 2 - 3 & " " & 2 * -3 & " " & 10 Mod 4 * 2 & " " & (1 < 2 And 2 < 3)
Dim e
Rhino.Print (e = 0) & " " & (e = "") & " " & IsEmpty(e) & " " & IsNull(e) & " " & IsNull(Null) & " " & (Null = Null) & "." & " " & e + 5 & " " & Len(e & "ab")
Rhino.Print TypeName(1) & " " & TypeName(1.5) & " " & TypeName("a") & " " & TypeName(True) & " " & TypeName(Null) & " " & TypeName(e) & " " & TypeName(Array(1)) & " " & IsNumeric("1e3") & IsNumeric("x")`),
    ).toEqual([
      '3 -1 1024 3.5 64 -4 0.5',
      '-3 -2 2 4 2.35 13 2 4',
      'True True 1 7 6 False -6 4 3.5',
      '0.333333333333333 0.3 1E+21 10000000000 7 34 ab 255',
      '5 9 5 -6 2 True',
      'True True True False True . 5 2',
      'Integer Double String Boolean Null Empty Variant() TrueFalse',
    ]);
  });

  it('has VBScript’s ways with text and arrays', async () => {
    expect(
      await run(`Dim s : s = "Hello, World"
Rhino.Print Len(s) & " " & Left(s, 5) & " " & Right(s, 5) & " " & Mid(s, 8) & " " & Mid(s, 1, 4) & " " & InStr(s, "o") & " " & InStr(6, s, "o") & " " & InStrRev(s, "o") & " " & InStr(1, s, "WORLD", 1)
Rhino.Print UCase(s) & " " & LCase(s) & "[" & Trim("  a b  ") & "][" & LTrim("  a") & "][" & RTrim("a  ") & "]" & Replace(s, "l", "L") & " " & Replace(s, "L", "_", 1, 2, 1) & " " & StrReverse("abc")
Rhino.Print Join(Split("a,b,c", ","), "-") & " " & UBound(Split("a b c")) & " " & UBound(Split("")) & " " & Join(Array(1, 2.5, "x", True)) & " " & Space(2) & String(3, "ab") & Chr(65) & Asc("A") & " " & StrComp("a", "B", 1) & StrComp("a", "B")
Rhino.Print CStr(12.50) & " " & FormatNumber(1234.567, 1) & " " & FormatNumber(0.5) & " " & Hex(255) & " " & Oct(8) & " " & RGB(255, 128, 0) & " " & CDbl("2.5") * 2 & " " & CBool("true") & " " & "a" & vbTab & "b"
Dim a(2), g(1, 2), d(), n
a(0) = "x" : a(2) = "z"
Rhino.Print UBound(a) & " " & LBound(a) & " [" & a(1) & "] " & IsEmpty(a(1)) & " " & IsArray(a) & " " & UBound(g) & " " & UBound(g, 2) & " " & UBound(d)
ReDim d(1) : d(0) = 1 : d(1) = 2
ReDim Preserve d(3) : d(3) = 4
Rhino.Print Join(d, ",") & " " & UBound(d)
ReDim d(1)
Rhino.Print "[" & Join(d, ",") & "]"
g(1, 2) = 7 : g(0, 0) = "first"
Rhino.Print g(1, 2) & " " & g(0, 0) & " " & IsEmpty(g(0, 1))
' An array is copied when it is given to another variable.
Dim b : b = a : b(0) = "changed"
Rhino.Print a(0) & " " & b(0)
n = Array(Array(1, 2), Array(3, 4))
n(1)(0) = 30
Rhino.Print n(1)(0) + n(0)(1) & " " & UBound(n) & " " & UBound(n(0)) & " " & Rhino.Point()(2)
Erase b
Rhino.Print UBound(b) & " " & Join(Filter(Array("apple", "pear", "grape"), "ap"), "+")`),
    ).toEqual([
      '12 Hello World World Hell 5 9 9 8',
      'HELLO, WORLD hello, world[a b][a][a]HeLLo, WorLd He__o, World cba',
      'a-b-c 2 -1 1 2.5 x True   aaaA65 -11',
      '12.5 1,234.6 0.50 FF 10 33023 5 True a\tb',
      '2 0 [] True True 1 2 -1',
      '1,2,,4 3',
      '[,]',
      '7 first True',
      'x changed',
      '32 1 1 3',
      '-1 apple+grape',
    ]);
  });

  it('branches and loops', async () => {
    expect(
      await run(`Dim total, n, i, w, out
For i = 10 To 1 Step -3
  total = total + i
Next
Rhino.Print "sum " & total & " then " & i
For i = 1 To 3 : out = out & i : Next
For i = 3 To 1 : out = out & "never" : Next
For i = 0 To 1 Step 0.25 : n = n + 1 : Next
Rhino.Print out & " " & n & " " & i
n = 0
Do While n < 5 : n = n + 2 : Loop
Do
  n = n - 1
Loop Until n <= 3
While n > 0
  n = n - 1
Wend
Do Until n = 3 : n = n + 1 : Loop
Do
  n = n + 1
  If n > 6 Then Exit Do
Loop While True
Rhino.Print "n " & n
out = ""
For Each w In Array("alpha", "beta", "gamma", "delta")
  If Len(w) = 5 Then
    out = out & UCase(Left(w, 1)) & Mid(w, 2) & " "
  ElseIf w = "beta" Then
    out = out & "(" & w & ") "
  Else
    out = out & "? "
  End If
  If w = "gamma" Then Exit For
Next
Rhino.Print Trim(out)
For i = 1 To 12
  Select Case i
    Case 1, 2
      out = "small"
    Case 3 To 9
      out = "middling"
    Case Is >= 11
      out = "large"
    Case Else
      out = "ten"
  End Select
  If i = 2 Or i = 5 Or i = 10 Or i = 12 Then Rhino.Print i & " is " & out
Next
Select Case "b" : Case "a" : Rhino.Print "is a" : Case "b", "c" : Rhino.Print "is b or c" : End Select
If n = 7 Then Rhino.Print "one line" Else Rhino.Print "never"
If n = 0 Then Rhino.Print "never" Else Rhino.Print "else on one line" : Rhino.Print "and more of it"
If n = 7 Then n = 8 : Rhino.Print "both of them, n " & n
If n = 0 Then n = 100 : Rhino.Print "neither"
If n = 8 Then If out = "large" Then Rhino.Print "inner" Else Rhino.Print "inner else"
If n = 1 Then
  Rhino.Print "never"
ElseIf n = 8 Then Rhino.Print "elseif on one line"
Else
  Rhino.Print "never"
End If
Rhino.Print "long " & _
  "line"`),
    ).toEqual([
      'sum 22 then -2',
      '123 5 1.25',
      'n 7',
      'Alpha (beta) Gamma',
      '2 is small',
      '5 is middling',
      '10 is ten',
      '12 is large',
      'is b or c',
      'one line',
      'else on one line',
      'and more of it',
      'both of them, n 8',
      'inner',
      'elseif on one line',
      'long line',
    ]);
  });

  it('has Subs and Functions, with arguments shared unless ByVal, and variables of their own', async () => {
    expect(
      await run(`Option Explicit
Dim shared, arr(2)
shared = 1

Function Area(w, h)
  If w <= 0 Or h <= 0 Then
    Area = 0
    Exit Function
  End If
  Area = w * h
End Function

Function Factorial(n)
  If n <= 1 Then Factorial = 1 Else Factorial = n * Factorial(n - 1)
End Function

Sub Swap(a, b)
  Dim t : t = a : a = b : b = t
End Sub

Sub Keep(ByVal a, ByRef b)
  a = a + 100 : b = b + 100
End Sub

Sub Fill(list, value)
  Dim i
  For i = 0 To UBound(list) : list(i) = value : Next
  shared = shared + 1
End Sub

Function Twice(x) : Twice = x * 2 : End Function
Function Nothing0() : End Function
Function Fib(n)
  If n < 2 Then
    Fib = n
  Else
    Fib = Fib(n - 1) + Fib(n - 2)
  End If
End Function

Dim x, y
x = 1 : y = 2
Swap x, y
Rhino.Print x & " " & y
Call Swap(x, y)
Rhino.Print x & " " & y
Keep x, y
Rhino.Print x & " " & y
Keep (y), (y)
Swap (x), y
Rhino.Print x & " " & y
Fill arr, "z"
Rhino.Print Join(arr) & " " & shared
Rhino.Print Area(3, 4) & " " & Area(-1, 4) & " " & Factorial(10) & " " & Twice(Twice(5)) & " " & IsEmpty(Nothing0()) & " " & Fib(15)
Rhino.Print Twice(Rhino.Later(4)) + Rhino.Later(1)`),
    ).toEqual(['2 1', '1 2', '1 102', '1 1', 'z z z 2', '12 0 3628800 20 True 610', '18']);
  });

  it('waits for Rhino where a script calls it, in any place a value can stand', async () => {
    expect(
      await run(`Function Doubled(n)
  Doubled = Rhino.Later(n)
End Function
Function Sum(list)
  Dim v
  For Each v In list
    Sum = Sum + Doubled(v)
  Next
End Function
Dim a(1)
a(Rhino.Later(0)) = Rhino.Later(21)
Rhino.Print a(0) & " " & Sum(Array(1, 2, 3)) & " " & Rhino.Later(Rhino.Later(1)) & " " & IsNull(Rhino.Nothing())
If Rhino.Later(1) = 2 Then Rhino.Print "in a condition"
Select Case Rhino.Later(2)
  Case Rhino.Later(2) : Rhino.Print "in a case"
End Select
Dim i
For i = Rhino.Later(1) To Rhino.Later(2) : Rhino.Print "in a loop " & i : Next
Do While Rhino.Later(i) < 10 : i = i + 1 : Loop
Rhino.Print i`),
    ).toEqual(['42 12 4 True', 'in a condition', 'in a case', 'in a loop 2', 'in a loop 3', 'in a loop 4', '5']);
  });

  it('goes on after errors when told to, and says what they were', async () => {
    expect(
      await run(`Dim a, r
Sub Risky()
  Dim z : z = 1 / 0
  Rhino.Print "never"
End Sub
On Error Resume Next
a = Array(1, 2)
r = a(5)
Rhino.Print Err.Number & ": " & Err.Description
Err.Clear
Rhino.Print Err.Number & "[" & Err.Description & "]"
r = CInt("abc")
If Err.Number <> 0 Then Rhino.Print "caught " & Err.Number : Err.Clear
Risky
Rhino.Print "after the Sub " & Err.Number
Rhino.Fails
Rhino.Print Err.Number & ": " & Err.Description
Err.Raise 600, "me", "my own"
Rhino.Print Err.Number & ": " & Err.Description
Rhino.NoSuchThing 1
Rhino.Print Err.Number
On Error GoTo 0
Rhino.Print "and " & Err.Number`),
    ).toEqual(['9: Subscript out of range: element 5 of an array that runs from 0 to 1.', '0[]', 'caught 13', 'after the Sub 11', '1001: Rhino.Fails: it always does.', '600: my own', '438', 'and 0']);
  });

  it('says what is wrong with a script, and on which of its lines', async () => {
    await fails('Dim a\na = Array(1, 2)\nRhino.Print a(5)', /^Line 3: Subscript out of range: element 5 of an array that runs from 0 to 1\.$/);
    await fails('Option Explicit\nDim x\n\nRhino.Print y + 1', /^Line 4: Variable is undefined: y\./);
    await fails('Option Explicit\nSub A()\n  q = 1\nEnd Sub', /^Line 3: Variable is undefined: q\./);
    await fails('Rhino.Print 1\nRhino.FlyToTheMoon 3', /^Line 2: Rhino\.FlyToTheMoon is not among the RhinoScript methods that NURBS Studio has\.$/);
    await fails('x = 1 / 0', /^Line 1: Division by zero\.$/);
    await fails('x = 5 Mod 0', /^Line 1: Division by zero\.$/);
    await fails('x = "abc" * 2', /^Line 1: Type mismatch: "abc" is not a number\.$/);
    await fails('x = Sqr(-1)', /^Line 1: Invalid procedure call or argument: the square root/);
    await fails('If 1 = 1 Then\n  x = 2\n', /^Line 1: This If is never closed with End If\.$/);
    await fails('For i = 1 To 3\n  x = i\n', /^Line 1: This For is never closed with Next\.$/);
    await fails('Do\n', /^Line 1: This Do is never closed with Loop\.$/);
    await fails('Sub A()\n', /^Line 1: This Sub is never closed with End Sub\.$/);
    await fails('x = "abc', /^Line 1: A text is opened with " and never closed\.$/);
    await fails('Set fso = CreateObject("Scripting.FileSystemObject")', /^Line 1: CreateObject reaches for Windows itself/);
    await fails('Class Thing\nEnd Class', /^Line 1: Class is not something scripts can use here\.$/);
    await fails('x = (1 + 2', /^Line 1: A bracket is opened and never closed\.$/);
    await fails('Next', /^Line 1: "Next" closes nothing that is open\.$/);
    await fails('x = 1 +', /^Line 1: Something is missing here: a value was expected\.$/);
    await fails('x = 1 2', /^Line 1: "2" was not expected here\.$/);
    await fails('Sub A()\n  Dim p\n  p = Null\n  Rhino.Print p(0)\nEnd Sub\nA', /^Line 4: Type mismatch: p is Null, so it has no elements/);
    await fails('y = Missing(3)', /^Line 1: Type mismatch: Missing is not an array: it has not been given a value, and there is no Function called Missing\.$/);
    await fails('Missing 3', /^Line 1: There is no Sub or Function called Missing\.$/);
    await fails('Dim v\nv 3', /^Line 2: v is a variable, not a Sub or Function: it cannot be called\.$/);
    await fails('Sub A(x)\nEnd Sub\nA 1, 2', /^Line 3: A takes 1 argument; 2 are given\.$/);
    await fails('Const K = 1\nK = 2', /^Line 2: K is a Const: it cannot be given a new value\.$/);
    await fails('Len = 2', /^Line 1: Len is a word of the language: it cannot be given a value\.$/);
    await fails('For = 2', /^Line 1: For is written: For i = first To last \[Step by\]\.$/);
    await fails('x = Rhino', /^Line 1: Rhino stands alone here/);
    await fails('x = Thing.Part', /^Line 1: Thing\.Part: only Rhino's methods and Err are reached with a dot here\.$/);
    await fails('Sub A()\n  A\nEnd Sub\nA', /^Line 2: Out of stack space: A calls itself without end\.$/);
    await fails('For i = 1 To 5 Step 0\nNext', /^Line 1: Invalid procedure call or argument|^Line 1: A For that steps by 0 never ends\.$/);
    await fails('Dim a(2)\na(1)(0) = 5', /^Line 2: Type mismatch: a is not an array: it has not been given a value/);
    await fails('x = Array(1) + 1', /^Line 1: Type mismatch: an array was given where a number was needed\.$/);
    await fails('Rhino.Print Array(1)', /an array cannot be written as text/);
    await fails('For Each v In 5\nNext', /^Line 1: Type mismatch: For Each goes through an array; that is not one\.$/);
    await fails('Rhino.Fails', /^Line 1: Rhino\.Fails: it always does\.$/);
    expect(() => new Script([{ name: 's', source: 'Sub A()\nSub B()\nEnd Sub\nEnd Sub' }], stage().host)).toThrow(ScriptError);
  });

  it('keeps what loaded scripts define, and names their lines when they are at fault', async () => {
    const library: Unit = {
      name: 'tools.rvb',
      definitionsOnly: true,
      source: `Dim counter
Const SCALE = 3
Rhino.Print "this is passed over"
Sub Count()
  counter = counter + SCALE
End Sub
Function Broken()
  Broken = 1 / 0
End Function`,
    };
    expect(await run('Count : Count\nRhino.Print counter', [library])).toEqual(['6']);
    await expect(run('x = Broken()', [library])).rejects.toThrow(/^tools\.rvb, line 8: Division by zero\.$/);
    await expect(run('x = 1', [{ name: 'bad.rvb', source: 'If 1 Then', definitionsOnly: true }])).rejects.toThrow(/^bad\.rvb, line 1: This If is never closed with End If\.$/);
    const s = new Script([library, { name: 'main', source: 'Sub Main()\nEnd Sub' }], stage().host);
    expect(s.procedures).toEqual(['Count', 'Broken', 'Main']);
  });

  it('lets the window breathe in a long loop, and stops when told', async () => {
    const s = stage();
    const started = performance.now();
    await new Script([{ name: 's', source: 'Dim i, t\nFor i = 1 To 400000\n  t = t + Sin(i) * 2\nNext\nRhino.Print Round(t, 3)' }], s.host).run();
    expect(s.out).toEqual(['-0.124']);
    expect(s.breaths()).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(5000);
    const endless = stage();
    setTimeout(endless.stop, 120);
    await expect(new Script([{ name: 's', source: 'Do\nLoop' }], endless.host).run()).rejects.toThrow(/stopped/);
  });

  it('gives Rnd the run of numbers VBScript gives, the same each time until Randomize', async () => {
    const [first] = await run('Rhino.Print Round(Rnd, 7) & " " & Round(Rnd(), 7) & " " & (Rnd < 1) & " " & (Rnd(0) = Rnd(0))');
    expect(first).toBe('0.7055475 0.533424 True True');
    expect((await run('Randomize 5 : a = Rnd : Randomize 5 : Rhino.Print (a = Rnd)'))[0]).toBe('True');
  });
});

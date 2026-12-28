/** The script the RhinoScript editor opens with: it asks, makes, and measures what it made. */
export const SAMPLE_RHINOSCRIPT = `' A RhinoScript, in Rhino's VBScript dialect: posts round a ring.
Option Explicit

Sub Main()
  Dim intCount, dblRadius, strRing, arrPoints, i, strPost
  ' What a script asks is asked on the command line, or answered from the box below, in order.
  ' Enter takes the number a question offers.
  intCount = Rhino.GetInteger("How many posts", 12, 3, 200)
  dblRadius = Rhino.GetReal("Radius of the ring", 40)

  Rhino.AddLayer "Posts", RGB(200, 120, 40)
  strRing = Rhino.AddCircle(Array(0, 0, 0), dblRadius)
  ' What a script has just made can be measured at once: the ring is divided to place the posts.
  arrPoints = Rhino.DivideCurve(strRing, intCount)
  For i = 0 To UBound(arrPoints)
    strPost = Rhino.AddCylinder(arrPoints(i), 30, 2)
    Rhino.ObjectLayer strPost, "Posts"
    Rhino.ObjectName strPost, "Post " & (i + 1)
  Next
  Rhino.Print intCount & " posts, " & Round(Rhino.CurveLength(strRing) / intCount, 2) & " apart along the ring"
End Sub

Call Main()
`;

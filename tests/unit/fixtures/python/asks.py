"""What a script asks the person for; here the answers are given with the command."""
import rhinoscriptsyntax as rs


def main():
    count = rs.GetInteger("How many", 3, 1, 10)
    size = rs.GetReal("How large", 2.5)
    name = rs.GetString("Called", "Post", ["Post", "Beam"])
    print(count, size, name)
    base = rs.GetPoint("Where")
    print(base, type(base).__name__)
    ends = rs.GetPoints(max_points=2)
    print([str(p) for p in ends])
    for i in range(count):
        rs.AddSphere(base + rs.CreateVector(i * 10, 0, 0), size)
    ball = rs.GetObject("A ball", rs.filter.polysurface | rs.filter.surface if hasattr(rs, "filter") else 24)
    print(round(rs.SurfaceVolume(ball)[0], 4))
    some = rs.GetObjects("Some", 0, custom_filter=lambda o, g, i: rs.IsPoint(o.Id))
    print(some)
    big = rs.GetObjects("Those to the right", custom_filter=right)
    print(len(big))
    sure = rs.MessageBox("Go on?", 4, "Asking")
    print(sure, rs.GetBoolean("Switches", [("Cap", "No", "Yes")], [False]))


def right(o, geometry, index):
    return rs.BoundingBox(o.Id)[0].X > 5


main()

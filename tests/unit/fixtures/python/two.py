# -*- coding: utf-8 -*-
# As written for Rhino 5 to 7, whose Python is 2.7.
import rhinoscriptsyntax as rs
import math

print "a line", 7 / 2, 7 / 2.0, xrange(3)[1]
ids = []
for i in xrange(4):
    ids.append(rs.AddPoint(i, i / 2, 0))
print len(ids), rs.PointCoordinates(ids[3])
names = {'a': 1, 'b': 2}
if names.has_key('a'):
    print "%s and %s" % (sorted(names.keys())[0], names['b']), u'done'
try:
    raise ValueError, "wrong"
except ValueError, e:
    print "caught", e
keep = map(lambda p: rs.PointCoordinates(p)[0], ids)
print keep, filter(lambda x: x > 1, keep), reduce(lambda x, y: x + y, keep)
exec "z = 5"
print z, `z`, long(3), 8 <> 9

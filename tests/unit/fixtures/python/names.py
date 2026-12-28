# What the modules have by name, for dir() and for "from … import *", and errors caught by their .NET names.
import Rhino, System, Grasshopper
import Rhino.Geometry as rg
import System.Collections.Generic as generic

print(len(rg.__all__), rg.__all__[:4], 'Point3d' in dir(rg), 'Exception' in dir(rg))
print(' '.join(generic.__all__))
print([n for n in dir(Rhino) if n[0].isupper()])
print(len([n for n in dir(Grasshopper) if n.startswith('GH_')]))

from Rhino.Geometry import *
from System import *
from System.Collections.Generic import *

try:
    raise ValueError('a value')
except Exception as e:
    print('caught', e)
try:
    raise System.ArgumentException('an argument')
except System.Exception as e:
    print('caught', e)
try:
    {}['a']
except KeyNotFoundException as e:
    print('no such key', e)
print(Point3d(1, 2, 3), List[int]([1, 2]).Count, Math.PI, Array[float]([1, 2]))

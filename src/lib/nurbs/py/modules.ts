/**
 * The Python side of the app's geometry: the modules scripts import (Rhino.Geometry, System,
 * Grasshopper, ghpythonlib, scriptcontext), dressed over the few functions of ./host.ts, and
 * what lets Python 3 run the Python 2.7 that Rhino 5 to 7 have.  Run once when Python starts.
 */
import { PY_RHINO } from './rhinoscript';

export const PY_MODULES =
  String.raw`
import builtins, io, json, math, re, sys, traceback, types
import _studio_host as _h
from pyodide.ffi import to_js, create_proxy, run_sync, JsProxy, JsException
from pyodide.webloop import PyodideFuture

class _Waiting(BaseException):
    """The modeller is at work: the script is run again when it has answered."""

class _NetError(Exception):
    """What went wrong in the app's geometry, as .NET would throw it."""

def _ask(f, *a):
    try:
        r = f(*a)
        if isinstance(r, PyodideFuture):
            # The window is at work, and this script can be held up where it stands.
            r = run_sync(r)
    except JsException as e:
        if _h.waiting():
            raise _Waiting() from None
        kind, _, said = str(e.message).partition('\n')
        if kind == 'Late':
            # A call that was only sent off went wrong: the line it stands in is told with it.
            line, _, said = said.partition('\n')
            wrong = _NetError(said)
            wrong.line = int(line)
            raise wrong from None
        raise _NetError(said if kind == 'Exception' else '%s: %s' % (kind, said)) from None
    return r.to_py() if isinstance(r, JsProxy) else r

def _numpy(x):
    """Whether something is one of numpy's: its arrays and numbers are handed over as Python's own."""
    return type(x).__module__.partition('.')[0] == 'numpy' and hasattr(x, 'tolist')

def _u(x):
    """A Python value as the host takes it."""
    if _numpy(x):
        x = x.tolist()
    if x is None or isinstance(x, (bool, float, str)):
        return x
    if isinstance(x, _Thing):
        return x._v
    if isinstance(x, int):
        return x if -9007199254740992 <= x <= 9007199254740992 else float(x)
    if isinstance(x, _Type):
        return x._n
    if isinstance(x, dict):
        return _h.array(to_js([_h.array(to_js([_u(k), _u(v)], depth=1)) for k, v in x.items()], depth=1))
    if hasattr(x, '__iter__'):
        return to_js([_u(i) for i in x], depth=1)
    if callable(x):
        return create_proxy(lambda *a: _u(x(*[_w(_h.pack(i).to_py()) for i in a])))
    return str(x)

def _many(a):
    return to_js([_u(i) for i in a], depth=1)

def _w(t):
    """An answer of the host as Python has it."""
    k = t[0]
    if k == 'p':
        v = t[1]
        return float(v) if t[2] and type(v) is int else v
    if k == 'P':
        return Point3d(t[1], t[2], t[3])
    if k == 'V':
        return Vector3d(t[1], t[2], t[3])
    if k == 'n':
        return None
    if k == 'o':
        return _dress(t[1], t[2])
    if k == 'N':
        return [float(v) for v in t[1]] if t[2] else list(t[1])
    if k == 'PP':
        f = t[1]
        return [Point3d(f[i], f[i + 1], f[i + 2]) for i in range(0, len(f), 3)]
    if k == 'a':
        return [_w(x) for x in t[1]]
    if k == 't':
        return tuple(_w(x) for x in t[1])
    if k == 'c':
        out = [_w(x) for x in t[1]]
        return out[0] if len(out) == 1 else _Results(out, t[2])
    raise _NetError('An answer could not be read.')

class _Results(tuple):
    """What a component gives: by number, or by the name of the output."""
    def __new__(cls, items, names):
        self = tuple.__new__(cls, items)
        self._names = [re.sub(r'\W', '', n).lower() for n in names]
        return self
    def __getattr__(self, k):
        n = re.sub(r'\W', '', k).lower()
        if not k.startswith('__') and n in self._names:
            return self[self._names.index(n)]
        raise AttributeError(k)

class _Own:
    """A function that belongs to a type: Curve.JoinCurves."""
    def __init__(self, n, k):
        self._n, self._k = n, k
    def __call__(self, *a):
        return _w(_ask(_h.ownCall, self._n, self._k, _many(a)))
    def __getitem__(self, _types):
        return self
    @property
    def Overloads(self):
        return self

class _Method:
    def __init__(self, o, k):
        self._o, self._k = o, k
    def __call__(self, *a):
        o = self._o
        v = o._v
        r = _ask(_h.call, v, self._k, _many(a))
        if isinstance(o, _Vec):
            o.X, o.Y, o.Z = _h.coords(v).to_py()
        return _w(r)
    def __getitem__(self, _types):
        return self
    @property
    def Overloads(self):
        return self

class _Type(type):
    def __call__(cls, *a, **k):
        if k:
            raise TypeError('%s is made without names for what it is given.' % cls._n)
        return _w(_ask(_h.make, cls._n, _many(a)))
    def __getattr__(cls, k):
        if k.startswith('_'):
            raise AttributeError(k)
        a = _ask(_h.own, cls._n, k)
        if a[0] == '?':
            raise AttributeError("The type %s has no '%s' here." % (cls._n, k))
        return _Own(cls._n, k) if a[0] == 'f' else _w(a)
    def __getitem__(cls, _types):
        return cls
    def __instancecheck__(cls, x):
        return isinstance(x, _Any) and bool(_h.belongs(x._v, cls._n))
    def __repr__(cls):
        return "<type '%s'>" % cls._n

class _Any:
    __slots__ = ()

_functions = set()

class _Thing(_Any):
    __slots__ = ('_v', '_name', '__weakref__')
    def __getattr__(self, k):
        if k.startswith('_'):
            raise AttributeError(k)
        if (self._name, k) in _functions:
            return _Method(self, k)
        a = _ask(_h.get, self._v, k)
        if a[0] == '?':
            raise AttributeError("A %s has no '%s' here." % (self._name, k))
        if a[0] == 'f':
            _functions.add((self._name, k))
            return _Method(self, k)
        return _w(a)
    def __setattr__(self, k, x):
        if k.startswith('_'):
            object.__setattr__(self, k, x)
        elif not _ask(_h.put, self._v, k, _u(x)):
            raise AttributeError("'%s' of a %s cannot be set." % (k, self._name))
    def _op(self, op, a, b):
        r = _ask(_h.op, op, _u(a), _u(b))
        return NotImplemented if r[0] == '?' else _w(r)
    def __add__(self, o): return self._op('+', self, o)
    def __radd__(self, o): return self._op('+', o, self)
    def __sub__(self, o): return self._op('-', self, o)
    def __mul__(self, o): return self._op('*', self, o)
    def __rmul__(self, o): return self._op('*', o, self)
    def __truediv__(self, o): return self._op('/', self, o)
    def __neg__(self): return self._op('neg', self, None)
    def __eq__(self, o): return bool(_ask(_h.same, self._v, _u(o))) if isinstance(o, _Any) else False
    def __ne__(self, o): return not self == o
    def __hash__(self): return hash(str(self))
    def __iter__(self):
        for t in _ask(_h.each, self._v):
            yield _w(t)
    def __len__(self):
        n = _h.size(self._v)
        if n < 0:
            raise TypeError('A %s has no length.' % self._name)
        return n
    def __bool__(self):
        return _h.size(self._v) != 0
    def __contains__(self, x):
        return any(x == y for y in self)
    def __getitem__(self, i):
        if isinstance(i, slice):
            return list(self)[i]
        ix = i if isinstance(i, tuple) else (i,)
        if len(ix) == 1 and isinstance(ix[0], int) and ix[0] < 0:
            ix = (ix[0] + len(self),)
        return _w(_ask(_h.at, self._v, _many(ix)))
    def __setitem__(self, i, x):
        ix = i if isinstance(i, tuple) else (i,)
        if len(ix) == 1 and isinstance(ix[0], int) and ix[0] < 0:
            ix = (ix[0] + len(self),)
        _ask(_h.setAt, self._v, _many(ix), _u(x))
    def __call__(self, *a):
        raise TypeError('A %s cannot be called.' % self._name)
    def __float__(self): return float(self.value__)
    def __int__(self): return int(self.value__)
    def __str__(self): return _ask(_h.text, self._v)
    def __repr__(self): return _ask(_h.text, self._v)
    def __format__(self, spec): return format(str(self), spec)
    def __copy__(self): return _w(_ask(_h.copy, self._v))
    def __deepcopy__(self, memo): return _w(_ask(_h.copy, self._v))
    # What Python's own lists do, for lists of .NET.
    def append(self, x): _Method(self, 'Add')(x)
    def extend(self, xs):
        for x in xs:
            self.append(x)

class _VecType(type):
    """Points and vectors are kept in Python itself: scripts reckon with little else."""
    def __getattr__(cls, k):
        if k.startswith('_'):
            raise AttributeError(k)
        a = _ask(_h.own, cls._n, k)
        if a[0] == '?':
            raise AttributeError("The type %s has no '%s' here." % (cls._n, k))
        return _Own(cls._n, k) if a[0] == 'f' else _w(a)
    def __instancecheck__(cls, x):
        return type(x) is cls
    def __repr__(cls):
        return "<type '%s'>" % cls._n

class _Vec(_Thing):
    __slots__ = ('X', 'Y', 'Z')
    def __init__(self, x=0.0, y=0.0, z=0.0):
        if isinstance(x, _Any):
            if not isinstance(x, _Vec):
                x = _w(_ask(_h.make, type(self)._n, _many((x,))))
            x, y, z = x.X, x.Y, x.Z
        elif isinstance(x, (list, tuple)):
            x, y, z = (list(x) + [0.0])[:3]
        object.__setattr__(self, 'X', float(x))
        object.__setattr__(self, 'Y', float(y))
        object.__setattr__(self, 'Z', float(z))
    def __setattr__(self, k, x):
        if k not in ('X', 'Y', 'Z'):
            raise AttributeError("'%s' of a %s cannot be set." % (k, self._name))
        object.__setattr__(self, k, float(x))
    @property
    def _name(self): return type(self)._n
    @property
    def _v(self): return _h.vec(type(self) is Vector3d, self.X, self.Y, self.Z)
    def __iter__(self): return iter((self.X, self.Y, self.Z))
    def __len__(self): return 3
    def __bool__(self): return True
    def __getitem__(self, i): return (self.X, self.Y, self.Z)[i]
    def __setitem__(self, i, x): setattr(self, 'XYZ'[i], x)
    def __eq__(self, o): return isinstance(o, _Vec) and self.X == o.X and self.Y == o.Y and self.Z == o.Z
    def __hash__(self): return hash((self.X, self.Y, self.Z))
    def __lt__(self, o): return tuple(self) < tuple(o)
    def __gt__(self, o): return tuple(self) > tuple(o)
    def __le__(self, o): return tuple(self) <= tuple(o)
    def __ge__(self, o): return tuple(self) >= tuple(o)
    def __neg__(self): return type(self)(-self.X, -self.Y, -self.Z)
    def __add__(self, o):
        if not isinstance(o, _Vec):
            return NotImplemented
        both = type(self) is Vector3d and type(o) is Vector3d
        return (Vector3d if both else Point3d)(self.X + o.X, self.Y + o.Y, self.Z + o.Z)
    def __sub__(self, o):
        if not isinstance(o, _Vec):
            return NotImplemented
        point = type(self) is not Vector3d and type(o) is Vector3d
        return (Point3d if point else Vector3d)(self.X - o.X, self.Y - o.Y, self.Z - o.Z)
    def __mul__(self, o):
        if isinstance(o, _Vec):
            return self.X * o.X + self.Y * o.Y + self.Z * o.Z
        if isinstance(o, (int, float)):
            return type(self)(self.X * o, self.Y * o, self.Z * o)
        return NotImplemented
    def __rmul__(self, o):
        if isinstance(o, (int, float)):
            return type(self)(self.X * o, self.Y * o, self.Z * o)
        return self._op('*', o, self)
    def __truediv__(self, o): return type(self)(self.X / o, self.Y / o, self.Z / o)
    def DistanceTo(self, o): return math.sqrt((self.X - o.X) ** 2 + (self.Y - o.Y) ** 2 + (self.Z - o.Z) ** 2) if isinstance(o, _Vec) else _Method(self, 'DistanceTo')(o)
    def DistanceToSquared(self, o): return (self.X - o.X) ** 2 + (self.Y - o.Y) ** 2 + (self.Z - o.Z) ** 2
    def __copy__(self): return type(self)(self.X, self.Y, self.Z)
    def __deepcopy__(self, memo): return type(self)(self.X, self.Y, self.Z)

class Point3d(_Vec, metaclass=_VecType):
    __slots__ = ()
    _n = 'Point3d'

class Vector3d(_Vec, metaclass=_VecType):
    __slots__ = ()
    _n = 'Vector3d'
    @property
    def Length(self): return math.sqrt(self.X * self.X + self.Y * self.Y + self.Z * self.Z)
    @property
    def SquareLength(self): return self.X * self.X + self.Y * self.Y + self.Z * self.Z
    def Unitize(self):
        l = self.Length
        if l < 1e-300:
            return False
        self.X, self.Y, self.Z = self.X / l, self.Y / l, self.Z / l
        return True
    def Reverse(self):
        self.X, self.Y, self.Z = 0.0 - self.X, 0.0 - self.Y, 0.0 - self.Z
        return True

_classes = {'Point3d': Point3d, 'Vector3d': Vector3d, 'Point3f': Point3d, 'Vector3f': Vector3d}

def _class(n):
    c = _classes.get(n)
    if c is None:
        c = _classes[n] = _Type(n, (_Thing,), {'__slots__': (), '_n': n})
    return c

def _dress(v, n):
    x = object.__new__(_class(n))
    object.__setattr__(x, '_v', v)
    object.__setattr__(x, '_name', n)
    return x

# ------------------------------------------------------------- the modules --

_known = set(str(_h.names()).split(' '))
_PLACES = {
    'Rhino': '', 'Rhino.Geometry': '*', 'Rhino.Geometry.Intersect': '*', 'Rhino.Geometry.Collections': '*', 'Rhino.Collections': '*', 'Rhino.Display': '*', 'Rhino.DocObjects': '*', 'Rhino.Runtime': '',
    'Grasshopper': '*', 'Grasshopper.Kernel': '*', 'Grasshopper.Kernel.Data': '*', 'Grasshopper.Kernel.Types': '*',
    'System': '*', 'System.Drawing': '*', 'System.Collections': '*', 'System.Collections.Generic': '*', 'System.Linq': '*', 'System.Diagnostics': '*', 'System.Text': '*', 'System.IO': '',
}

_of_geometry = set(str(_h.names('geometry')).split(' '))
_INSIDE = {
    'Rhino.Geometry.Intersect': ('Intersect', 'LineCircle', 'LineSphere'), 'Rhino.Collections': ('Point3dList',), 'Rhino.Display': ('DisplayMaterial',), 'Rhino.DocObjects': ('ObjectType',),
    'System.Drawing': ('Color',), 'System.Linq': ('Enumerable', 'IGrouping'), 'System.Diagnostics': ('Stopwatch', 'Debug'), 'System.Text': ('StringBuilder',),
    'System.Collections': ('ArrayList', 'Hashtable'), 'System.Collections.Generic': ('List', 'Dictionary', 'HashSet', 'Queue', 'Stack', 'Sorted', 'KeyValuePair', 'KeyNotFound', 'ICollection', 'IEnumerable', 'ISet'),
}
def _names_of(place):
    """What a module has by name: for dir() and for from … import *."""
    if _PLACES.get(place) != '*':
        return []
    some = lambda n, of: any(p in n for p in of)
    if place in _INSIDE:
        return sorted(n for n in _known if some(n, _INSIDE[place]) and n not in _of_geometry and n != 'ArrayList') if place == 'System.Collections.Generic' else sorted(n for n in _known if some(n, _INSIDE[place]))
    if place.startswith('Rhino.Geometry'):
        return sorted(_of_geometry)
    ours = _of_geometry | {'RhinoApp', 'RhinoMath', 'DisplayMaterial', 'ObjectType'}
    gh = lambda n: n.startswith('GH_') or n == 'DataTree'
    if place.startswith('Grasshopper'):
        return sorted(n for n in _known if gh(n))
    placed = {n for p in _INSIDE if p.startswith('System.') for n in _names_of(p)}
    return sorted(n for n in _known if n[:1].isupper() and not gh(n) and n not in ours and n not in placed)

class _Net(types.ModuleType):
    def __getattr__(self, k):
        if k.startswith('__'):
            raise AttributeError(k)
        whole = self.__name__ + '.' + k
        if whole in sys.modules:
            return sys.modules[whole]
        if k.endswith('Exception') and k in _system.__dict__:
            return _system.__dict__[k]
        if k in _known and k not in ('object',):
            return _class(k)
        raise AttributeError("%s has no '%s' here." % (self.__name__, k))
    @property
    def __all__(self):
        return _names_of(self.__name__)
    def __dir__(self):
        inside = [m[len(self.__name__) + 1:] for m in sys.modules if m.startswith(self.__name__ + '.')]
        return sorted(set(_names_of(self.__name__)) | {m for m in inside if '.' not in m} | set(self.__dict__))

for _name in _PLACES:
    _m = _Net(_name)
    _m.__path__ = []
    sys.modules[_name] = _m

_system = sys.modules['System']
for _n, _t in dict(Object=object, Double=float, Single=float, Decimal=float, Int32=int, Int64=int, Int16=int, Byte=int, UInt32=int, Boolean=bool, String=str, Char=str).items():
    setattr(_system, _n, _t)
# What goes wrong is caught and raised as Python's own errors.
for _n, _t in dict(Exception=Exception, ApplicationException=Exception, SystemException=Exception, ArgumentException=ValueError, ArgumentNullException=ValueError, ArgumentOutOfRangeException=ValueError,
                   FormatException=ValueError, RankException=ValueError, InvalidOperationException=RuntimeError, NotSupportedException=RuntimeError, NotImplementedException=NotImplementedError,
                   IndexOutOfRangeException=IndexError, DivideByZeroException=ZeroDivisionError, OverflowException=OverflowError, InvalidCastException=TypeError, NullReferenceException=AttributeError,
                   TimeoutException=TimeoutError, KeyNotFoundException=KeyError).items():
    setattr(_system, _n, _t)

class _Array:
    """System.Array[Double]((1, 2, 3)): a Python list does for it here."""
    def __getitem__(self, _type):
        return lambda *a: list(a[0]) if a and hasattr(a[0], '__iter__') else [None] * (a[0] if a else 0)
    def CreateInstance(self, _type, *sizes):
        def made(s):
            return [0 if len(s) == 1 else made(s[1:]) for _ in range(s[0])]
        return made(sizes)
    def IndexOf(self, a, x): return a.index(x) if x in a else -1
    def Sort(self, a): a.sort()
    def Reverse(self, a): a.reverse()
_system.Array = _Array()

class _RhinoMathOf:
    pass
_rhino = sys.modules['Rhino']
_rhino.RhinoMath = _class('RhinoMath')

class _Doc:
    """The model as a script asks for it: its tolerances, its units and its objects."""
    @property
    def ModelAbsoluteTolerance(self): return float(_h.model('tolerance'))
    @property
    def ModelAngleToleranceRadians(self): return math.pi / 180
    @property
    def ModelAngleToleranceDegrees(self): return 1.0
    @property
    def ModelUnitSystem(self): return str(_h.model('units'))
    def __repr__(self): return 'Rhino.RhinoDoc'
# The document a script works on, and the model that is open: in a component of a graph these are two.
_doc = _Doc()
_active = _Doc()
class _RhinoDocType:
    ActiveDoc = _active
_rhino.RhinoDoc = _RhinoDocType
class _RhinoApp:
    @staticmethod
    def WriteLine(s='', *a): print(s.format(*a) if a else s)
    @staticmethod
    def Write(s='', *a): print(s.format(*a) if a else s, end='')
    @staticmethod
    def Wait(): pass
_rhino.RhinoApp = _RhinoApp

class _Clr(types.ModuleType):
    """clr, which loads parts of .NET: all there is here is loaded already."""
    def AddReference(self, *names): return None
    AddReferenceByPartialName = AddReferenceToFile = AddReferenceByName = AddReference
    def GetClrType(self, t): return t
    class Reference:
        def __init__(self, value=None): self.Value = value
        def __class_getitem__(cls, _type): return cls
    StrongBox = Reference
sys.modules['clr'] = _Clr('clr')

# scriptcontext: what scripts keep between their runs is in sticky.
_sticky = {}
_sc = types.ModuleType('scriptcontext')
_sc.doc = _doc
_sc.sticky = _sticky
_sc.id = None
_sc.escape_test = lambda throw_exception=True, reset=False: False
sys.modules['scriptcontext'] = _sc

# ghpythonlib: components by name, trees as lists of lists, and work spread over processors (here one after another).
_gl = types.ModuleType('ghpythonlib')
_gl.__path__ = []
class _Components(types.ModuleType):
    def __getattr__(self, k):
        if k.startswith('__'):
            raise AttributeError(k)
        def call(*a):
            return _w(_ask(_h.component, k, _many(a)))
        call.__name__ = k
        return call
_gc = _Components('ghpythonlib.components')
_gt = types.ModuleType('ghpythonlib.treehelpers')
def _tree_to_list(tree, retrieve_base=lambda x: x[0]):
    out = []
    for p in tree.Paths:
        at = out
        for i in p.Indices:
            while len(at) <= i:
                at.append([])
            at = at[i]
        at.extend(tree.Branch(p))
    return retrieve_base(out) if retrieve_base and out else out
def _list_to_tree(data, none_and_holes=True, source=(0,)):
    tree = _class('DataTree')()
    path = _class('GH_Path')
    def walk(x, at):
        if not any(isinstance(i, (list, tuple)) for i in x):
            tree.EnsurePath(path(*at))
            for i in x:
                if none_and_holes or i is not None:
                    tree.Add(i, path(*at))
            return
        for k, i in enumerate(x):
            if isinstance(i, (list, tuple)):
                walk(i, at + [k])
            elif none_and_holes or i is not None:
                tree.Add(i, path(*(at + [k])))
    walk(list(data), list(source))
    return tree
_gt.tree_to_list = _tree_to_list
_gt.list_to_tree = _list_to_tree
_gp = types.ModuleType('ghpythonlib.parallel')
def _parallel(function, data_list, flatten_results=False):
    out = [function(x) for x in data_list]
    return [y for x in out for y in (x if isinstance(x, (list, tuple)) else [x])] if flatten_results else out
_gp.run = _parallel
for _k, _m in (('components', _gc), ('treehelpers', _gt), ('parallel', _gp)):
    setattr(_gl, _k, _m)
    sys.modules['ghpythonlib.' + _k] = _m
sys.modules['ghpythonlib'] = _gl

class _GhComponent:
    def __init__(self, name):
        self.Name = self.NickName = name
        self.Message = ''
        self.said = []
    def AddRuntimeMessage(self, level, text):
        self.said.append([str(level), str(text)])
class GH_ScriptInstance:
    """What a script written as a class derives from: its RunScript is called with the inputs."""
    Component = None
    GrasshopperDocument = None
    Iteration = 0
    RhinoDocument = _active
    def BeforeRunScript(self): pass
    def AfterRunScript(self): pass
    def Print(self, s='', *a): print(s.format(*a) if a else s)
    def AddRuntimeMessage(self, level, text):
        if self.Component is not None:
            self.Component.AddRuntimeMessage(level, text)
sys.modules['Grasshopper.Kernel'].GH_ScriptInstance = GH_ScriptInstance
_gb = types.ModuleType('ghpythonlib.componentbase')
_gb.executingcomponent = _gb.dotnetcompiledcomponent = GH_ScriptInstance
_gl.componentbase = _gb
sys.modules['ghpythonlib.componentbase'] = _gb

class _GhEnv:
    def __init__(self, name):
        self.Component = _GhComponent(name)

# --------------------------------------------------- Python 2.7 by Python 3 --

_TOKEN = re.compile(r'''
  (?P<string>(?:[uUbB]?[rR]?|[rR][uUbB]?)(?:"""(?:[^\\]|\\.)*?"""|\'\'\'(?:[^\\]|\\.)*?\'\'\'|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'))
 |(?P<comment>\#[^\n]*)
 |(?P<number>0[xX][0-9a-fA-F]+[lL]?|0[bB][01]+[lL]?|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?[jJlL]?)
 |(?P<name>[A-Za-z_]\w*)
 |(?P<join>\\\n)
 |(?P<newline>\n)
 |(?P<space>[ \t\f\r]+)
 |(?P<op><>|>>=|<<=|\*\*=|//=|[-+*/%&|^=<>!]=|\*\*|//|<<|>>|->|[-+*/%&|^~<>()\[\]{},:.;@=]|` +
  '`' +
  String.raw`)
 |(?P<other>.)
''', re.X | re.S)

def _tokens(src):
    out = []
    at = 0
    while at < len(src):
        m = _TOKEN.match(src, at)
        out.append([m.lastgroup, m.group()])
        at = m.end()
    return out

def _from_two(src):
    """Python 2.7 written so that Python 3 can read it, line for line."""
    src = src.replace('\r\n', '\n').replace('\r', '\n')
    # Tabs reach to the next eighth column in Python 2, and may be mixed with spaces.
    src = '\n'.join(re.match(r'[ \t]*', l).group().expandtabs(8) + l.lstrip(' \t') for l in src.split('\n'))
    toks = _tokens(src)
    for t in toks:
        k, s = t
        if k == 'string':
            t[1] = re.sub(r'^([uU][rR]|[rR][uU])', 'r', s)
        elif k == 'number':
            s = s.rstrip('lL') if not s.lower().startswith('0x') or s[-1] in 'lL' else s
            t[1] = '0o' + s[1:] if re.fullmatch(r'0[0-7]+', s) and s.strip('0') else (s.lstrip('0') or '0') if re.fullmatch(r'0+', s) else s
        elif s == '<>':
            t[1] = '!='
    # Statements: what stands between line ends, semicolons and the colons that open a block, outside brackets.
    out = []
    stmt = []
    depth = 0
    def flush(end):
        out.extend(_statement(stmt))
        stmt.clear()
        if end is not None:
            out.append(end)
    lam = 0
    for t in toks:
        k, s = t
        if k == 'op' and s in '([{':
            depth += 1
        elif k == 'op' and s in ')]}':
            depth = max(0, depth - 1)
        if k == 'name' and s == 'lambda':
            lam += 1
        if depth == 0 and (k == 'newline' or s == ';'):
            flush(t)
            lam = 0
        elif depth == 0 and s == ':' and k == 'op':
            stmt.append(t)
            if lam:
                lam -= 1
            else:
                first = next((x[1] for x in stmt if x[0] not in ('space', 'join')), '')
                if first in ('if', 'elif', 'else', 'for', 'while', 'try', 'except', 'finally', 'def', 'class', 'with'):
                    flush(None)
        else:
            stmt.append(t)
    flush(None)
    return ''.join(t[1] for t in out)

def _split(toks, sep):
    """Tokens cut at a sign that stands outside brackets."""
    parts = [[]]
    depth = 0
    for t in toks:
        if t[0] == 'op' and t[1] in '([{':
            depth += 1
        elif t[0] == 'op' and t[1] in ')]}':
            depth -= 1
        if depth == 0 and t[0] == 'op' and t[1] == sep:
            parts.append([])
        else:
            parts[-1].append(t)
    return parts

def _statement(toks):
    # Backquotes: repr.
    ticks = [i for i, t in enumerate(toks) if t[1] == chr(96)]
    for a, b in zip(ticks[::2], ticks[1::2]):
        toks[a][1], toks[b][1] = 'repr(', ')'
    text = lambda ts: ''.join(t[1] for t in ts)
    lead = 0
    while lead < len(toks) and toks[lead][0] in ('space', 'join', 'newline'):
        lead += 1
    head, body = toks[:lead], toks[lead:]
    tail = []
    while body and body[-1][0] in ('space', 'comment', 'join'):
        tail.insert(0, body.pop())
    if not body:
        return head + tail
    first = body[0][1] if body[0][0] == 'name' else ''
    rest = body[1:]
    solid = [t for t in rest if t[0] not in ('space', 'join')]
    if first == 'print' and not (solid and solid[0][1] in ('=', '.', ',')):
        if solid and solid[0][1] == '(':
            # print(...) alone is the same in both.
            depth = 0
            for i, t in enumerate(solid):
                depth += (t[1] == '(') - (t[1] == ')')
                if depth == 0:
                    break
            if i == len(solid) - 1:
                return head + body + tail
        to = ''
        if solid and solid[0][1] == '>>':
            parts = _split(rest[rest.index(solid[0]) + 1:], ',')
            to = ', file=' + text(parts[0]).strip()
            rest = [t for i, p in enumerate(parts[1:]) for t in (p if i == 0 else [['op', ',']] + p)]
        said = text(rest).strip()
        end = ''
        if said.endswith(','):
            said, end = said[:-1], ", end=' '"
        inner = said + end + to
        return head + [['name', 'print(' + inner.lstrip(', ') + ')']] + tail
    if first == 'exec' and not (solid and solid[0][1] == '('):
        parts = [[]]
        for t in rest:
            if t[0] == 'name' and t[1] == 'in':
                parts.append([])
            else:
                parts[-1].append(t)
        return head + [['name', 'exec(' + ', '.join(text(p).strip() for p in parts) + ')']] + tail
    if first == 'raise':
        parts = _split(rest, ',')
        if len(parts) >= 2:
            kind, what = text(parts[0]).strip(), text(parts[1]).strip()
            back = '.with_traceback(%s)' % text(parts[2]).strip() if len(parts) > 2 else ''
            return head + [['name', 'raise %s(%s)%s' % (kind, '' if what == 'None' else what, back)]] + tail
    if first == 'except':
        colon = body[-1:] if body[-1][1] == ':' else []
        parts = _split(rest[:-1] if colon else rest, ',')
        if len(parts) == 2:
            return head + [['name', 'except %s as %s' % (text(parts[0]).strip(), text(parts[1]).strip())]] + colon + tail
    return head + body + tail

import ast as _ast
_ast_true = lambda tree: any(isinstance(n, _ast.ImportFrom) and n.module == '__future__' and any(a.name == 'division' for a in n.names) for n in tree.body)

class _Two(_ast.NodeTransformer):
    def __init__(self, whole):
        self.whole = whole
    def _call(self, node, name, *args):
        return _ast.copy_location(_ast.Call(_ast.copy_location(_ast.Name(name, _ast.Load()), node), list(args), []), node)
    def visit_BinOp(self, node):
        self.generic_visit(node)
        if self.whole and isinstance(node.op, _ast.Div):
            return self._call(node, '_two_div', node.left, node.right)
        return node
    def visit_AugAssign(self, node):
        self.generic_visit(node)
        if self.whole and isinstance(node.op, _ast.Div):
            left = _ast.parse(_ast.unparse(node.target), mode='eval').body
            for n in _ast.walk(left):
                _ast.copy_location(n, node)
            return _ast.copy_location(_ast.Assign([node.target], self._call(node, '_two_div', left, node.value)), node)
        return node
    def visit_Call(self, node):
        self.generic_visit(node)
        f = node.func
        if isinstance(f, _ast.Attribute) and not node.keywords:
            if f.attr in ('keys', 'values', 'items') and not node.args:
                return self._call(node, '_two_list', node)
            if f.attr in ('iterkeys', 'itervalues', 'iteritems') and not node.args:
                f.attr = f.attr[4:]
            elif f.attr == 'has_key' and len(node.args) == 1:
                f.attr = '__contains__'
            elif f.attr == 'next' and not node.args:
                return self._call(node, 'next', f.value)
            elif f.attr == 'sort' and len(node.args) == 1:
                return self._call(node, '_two_sort', f.value, node.args[0])
        return node
    def visit_ImportFrom(self, node):
        return None if node.module == '__future__' else node

def _two_div(a, b):
    if isinstance(a, int) and isinstance(b, int):
        return a // b
    return a / b
def _two_list(x):
    return x if isinstance(x, list) else list(x)
def _two_sort(l, cmp):
    import functools
    l.sort(key=functools.cmp_to_key(cmp))
def _two_sorted(l, cmp=None, key=None, reverse=False):
    import functools
    return sorted(l, key=functools.cmp_to_key(cmp) if cmp else key, reverse=reverse)
def _two_round(x, n=0):
    m = 10.0 ** n
    return math.copysign(math.floor(abs(x) * m + 0.5) / m, x)
def _two_names():
    import functools
    return dict(
        xrange=range, range=lambda *a: list(range(*[int(x) for x in a])), unicode=str, basestring=str, long=int, unichr=chr, raw_input=input, reduce=functools.reduce,
        map=lambda f, *a: list(map(f, *a)) if f else list(zip(*a)), filter=lambda f, a: list(filter(f, a)), zip=lambda *a: list(zip(*a)), cmp=lambda a, b: (a > b) - (a < b),
        round=_two_round, sorted=_two_sorted, _two_div=_two_div, _two_list=_two_list, _two_sort=_two_sort, intern=sys.intern, apply=lambda f, a=(), k={}: f(*a, **k), file=open)

import string as _string
for _n, _f in dict(join=lambda l, s=' ': s.join(l), split=lambda s, x=None: s.split(x), upper=lambda s: s.upper(), lower=lambda s: s.lower(), replace=lambda s, a, b: s.replace(a, b), strip=lambda s: s.strip(), find=lambda s, x: s.find(x), atof=float, atoi=int, zfill=lambda s, n: str(s).zfill(n), letters=_string.ascii_letters, lowercase=_string.ascii_lowercase, uppercase=_string.ascii_uppercase).items():
    if not hasattr(_string, _n):
        setattr(_string, _n, _f)

# ---------------------------------------------------------- running a script --

class _Speaker(io.TextIOBase):
    """Where a script on the model prints: each line is said as soon as it is whole."""
    def __init__(self): self.rest = ''
    def write(self, s):
        self.rest += str(s)
        if '\n' in self.rest:
            lines, _, self.rest = self.rest.rpartition('\n')
            _h.say(lines)
        return len(s)
    def end(self):
        if self.rest:
            _h.say(self.rest)
            self.rest = ''
    def getvalue(self): return ''

def _out(v, depth=0):
    """What a script leaves in an output, for the host: a triple of numbers is a point, and an object it made is its shape."""
    if _numpy(v):
        v = v.tolist()
    if isinstance(v, Guid):
        g = _geometry(v)
        return str(v) if g is None else _u(g)
    if isinstance(v, tuple) and len(v) == 3 and all(isinstance(n, (int, float)) and not isinstance(n, bool) for n in v):
        return _h.vec(False, *[float(n) for n in v])
    if isinstance(v, _Any) or v is None or isinstance(v, (bool, int, float, str)):
        return _u(v)
    if hasattr(v, '__iter__') and not isinstance(v, dict) and depth < 20:
        return to_js([_out(x, depth + 1) for x in v], depth=1)
    return str(v)

def _studio_script(code, two, inputs, outs, name, live):
    """Runs a script: names come in, what it leaves in its outputs goes to the host; what it printed, said and got wrong comes back as text.  A live one works on the model, and is heard as it speaks."""
    import random
    global _live, _on_model
    # The same every time it is played over again.
    random.seed(_h.seed())
    _live = _on_model = bool(live)
    _sc.doc = _active if live else _doc
    scope = {'__name__': '__main__', 'ghenv': _GhEnv(name), **({} if live else {'ghdoc': _doc})}
    for k in outs.to_py():
        scope[k] = None
    for k, t in inputs.to_py():
        scope[k] = _w(t)
    printed = _Speaker() if live else io.StringIO()
    before = sys.stdout
    sys.stdout = printed
    error = None
    halted = False
    try:
        ready, two = _compiled(code, two)
        if two:
            for k, f in _two_names().items():
                scope.setdefault(k, f)
        if live:
            asked = lambda said='': _method('GetString', (str(said) or None,)) or ''
            scope.setdefault('input', asked)
            scope.setdefault('raw_input', asked)
        try:
            exec(ready, scope)
        except SystemExit:
            pass
        # A script written as a class: made once, and run with what comes in.
        kinds = [k for k in scope.values() if isinstance(k, type) and issubclass(k, GH_ScriptInstance) and k is not GH_ScriptInstance]
        if kinds:
            one = kinds[-1]()
            one.Component = scope['ghenv'].Component
            one.BeforeRunScript()
            given = one.RunScript(*[scope.get(k) for k, _t in inputs.to_py()])
            one.AfterRunScript()
            wanted = [k for k in outs.to_py() if k != 'out']
            if len(wanted) == 1:
                scope[wanted[0]] = given
            elif isinstance(given, (tuple, list)):
                scope.update(zip(wanted, given))
        _h.leave(to_js([_out(scope.get(k)) for k in outs.to_py()], depth=1))
    except _Waiting:
        return json.dumps({'waiting': True})
    except _Halt:
        halted = True
    except SyntaxError as e:
        error = 'Line %s: %s' % (e.lineno, e.msg)
    except BaseException as e:
        lines = [f.lineno for f in traceback.extract_tb(sys.exc_info()[2]) if f.filename == 'component']
        said = str(e)
        kind = '' if isinstance(e, _NetError) else type(e).__name__
        line = getattr(e, 'line', None) or (lines[-1] if lines else 0)
        error = '%s%s' % ('Line %s: ' % line if line else '', ': '.join(x for x in (kind, said) if x))
    finally:
        sys.stdout = before
    if live and not _h.waiting():
        printed.end()
    return json.dumps({**({'halted': True} if halted else {}), 'out': printed.getvalue()[:200000], 'said': scope['ghenv'].Component.said, **({'error': error} if error is not None else {})})
` +
  PY_RHINO;

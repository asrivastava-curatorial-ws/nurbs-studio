/**
 * The Python side of Rhino's scripting: the module rhinoscriptsyntax, and the model itself as
 * scriptcontext.doc.
 *
 * Every function asks for the method of the same name that RhinoScript has here (studio/vbs),
 * and dresses the answer as Rhino does: ids as Guid, points and planes as Rhino.Geometry has
 * them, colours by their red, green and blue.  A script that runs on the model works on it live.
 * A call whose answer the script leaves lying is only sent off, and not waited for.
 *
 * Added to the end of ./modules.ts, whose names it uses.
 */
export const PY_RHINO = String.raw`
# ------------------------------------------------------------- rhinoscriptsyntax --

class _Halt(BaseException):
    """The person stopped the script."""

class Guid(str):
    """An object of the model, by its id."""
    __slots__ = ()
    def ToString(self): return str(self)
    @staticmethod
    def NewGuid():
        import uuid
        return Guid(uuid.uuid4())
Guid.Empty = Guid('00000000-0000-0000-0000-000000000000')
_system.Guid = Guid

class _Colour(tuple):
    """A colour: red, green, blue and how solid it is, by number or by name."""
    __slots__ = ()
    def __new__(cls, r, g=None, b=None, a=255):
        return tuple.__new__(cls, (int(r), int(g), int(b), int(a)))
    R = property(lambda c: c[0])
    G = property(lambda c: c[1])
    B = property(lambda c: c[2])
    A = property(lambda c: c[3])
    def ToArgb(self): return (self[3] << 24 | self[0] << 16 | self[1] << 8 | self[2]) - (1 << 32 if self[3] > 127 else 0)
    def __repr__(self): return 'Color [A=%d, R=%d, G=%d, B=%d]' % (self[3], self[0], self[1], self[2])
    __str__ = __repr__
    def __eq__(self, o): return tuple(self)[:len(o)] == tuple(o) if isinstance(o, (tuple, list)) and len(o) in (3, 4) else False
    def __ne__(self, o): return not self == o
    def __hash__(self): return hash(tuple(self))

class _LineOf(list):
    """A line by its two ends."""
    From = property(lambda l: l[0])
    To = property(lambda l: l[1])
    Direction = property(lambda l: l[1] - l[0])
    Length = property(lambda l: l[0].DistanceTo(l[1]))
    def PointAt(self, t): return self[0] + (self[1] - self[0]) * t

def _isnum(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool)
def _triple(v):
    return isinstance(v, list) and len(v) == 3 and all(_isnum(x) for x in v)
def _plane_of(v):
    return isinstance(v, list) and len(v) == 4 and all(_triple(x) for x in v)

def _deep(v, f, whole=True):
    """An answer gone through from the outside in: f gives what a part of it is, or itself when it is nothing special."""
    if whole:
        d = f(v)
        if d is not v:
            return d
    return [_deep(x, f) for x in v] if isinstance(v, list) else v

def _as_ids(v): return Guid(v) if isinstance(v, str) else v
def _as_float(v): return float(v) if type(v) is int else v
def _as_point(v): return Point3d(*v) if _triple(v) else Guid(v) if isinstance(v, str) else v
def _as_number_point(v): return _as_float(_as_point(v))
def _as_vector(v): return Vector3d(*v) if _triple(v) else v
def _make_plane(v): return _class('Plane')(Point3d(*v[0]), Vector3d(*v[1]), Vector3d(*v[2]))
def _as_plane(v): return _make_plane(v) if _plane_of(v) else _as_float(v)
def _as_plane_or_point(v): return _make_plane(v) if _plane_of(v) else _as_float(_as_point(v))
def _as_xform(v):
    if not (isinstance(v, list) and len(v) == 4 and all(isinstance(r, list) and len(r) == 4 for r in v)):
        return v
    x = _class('Transform')(0.0)
    for i in range(4):
        for j in range(4):
            x[i, j] = float(v[i][j])
    return x
def _as_colour(v): return _Colour(v & 255, v >> 8 & 255, v >> 16 & 255) if type(v) is int else v
def _as_line(v): return _LineOf(Point3d(*p) for p in v) if isinstance(v, list) and len(v) == 2 and all(_triple(p) for p in v) else v
_KINDS = {
    'g': (_as_ids, True), 'f': (_as_float, True), 'p': (_as_point, True), 'P': (_as_point, False), 'F': (_as_number_point, False), 'v': (_as_vector, True), 'V': (_as_vector, True),
    'l': (_as_plane, True), 'q': (_as_plane_or_point, True), 'x': (_as_xform, True), 'c': (_as_colour, True), 'L': (_as_line, True),
}

def _give(v, code):
    """An answer as Rhino's Python has it."""
    if v is None or not code:
        return v
    if code[0] == '(':
        if not isinstance(v, list):
            return v
        parts = code[1:-1].split(',')
        return [_give(x, (parts[i] if i < len(parts) else parts[-1]).rstrip('*').replace('P', 'p')) for i, x in enumerate(v)]
    f, whole = _KINDS[code]
    # Three numbers in a row are a point, unless the answer as a whole is a list of parameters.
    return _deep(v, f, whole or not isinstance(v, list))

def _rows(x):
    return [[float(x[i, j]) for j in range(4)] for i in range(4)]

def _plain(x, held):
    """What a function is given, as it is sent: points as three numbers, geometry by its place among the things that go with it."""
    if type(x).__module__.partition('.')[0] == 'numpy' and hasattr(x, 'tolist'):
        x = x.tolist()
    if x is None or isinstance(x, (bool, int)):
        return x
    if x is ...:
        return {'$': 0}
    if isinstance(x, str):
        return str(x)
    if isinstance(x, float):
        if x != x or x in (math.inf, -math.inf):
            raise ValueError('%s is not a number that can be used.' % x)
        return x
    if isinstance(x, _Vec):
        return [x.X, x.Y, x.Z]
    if isinstance(x, _RhinoObject):
        return str(x.Id)
    if isinstance(x, _Thing):
        n = x._name
        if n == 'Plane':
            return [_plain(p, held) for p in (x.Origin, x.XAxis, x.YAxis, x.ZAxis)]
        if n == 'Transform':
            return _rows(x)
        if n == 'Line':
            return [_plain(x.From, held), _plain(x.To, held)]
        if n == 'Interval':
            return [x.T0, x.T1]
        if n == 'Color':
            return [x.R, x.G, x.B]
        if n in ('Point2d', 'Vector2d'):
            return [x.X, x.Y]
        if n in ('Point', 'PointObject', 'ControlPoint'):
            return _plain(x.Location, held)
        try:
            return int(x.value__)
        except (AttributeError, TypeError, ValueError):
            pass
        if n not in ('Polyline', 'List', 'Point3dList') and _h.solid(x._v):
            held.append(x._v)
            return {'$held': len(held) - 1}
        return [_plain(i, held) for i in x]
    if isinstance(x, dict):
        return [[_plain(k, held), _plain(v, held)] for k, v in x.items()]
    if hasattr(x, '__iter__'):
        return [_plain(i, held) for i in x]
    if isinstance(x, complex):
        return [x.real, x.imag]
    try:
        return float(x)
    except (TypeError, ValueError):
        raise TypeError('%s cannot be given to a function of rhinoscriptsyntax.' % type(x).__name__) from None

def _line_now():
    f = sys._getframe(2)
    while f and f.f_code.co_filename != 'component':
        f = f.f_back
    return f.f_lineno if f else 0

_live = False
_on_model = False
def _where():
    """In a component of a graph a script has a document of its own; one that asks for the model works on that."""
    global _on_model
    wanted = _live or getattr(_sc, 'doc', None) is _active
    if wanted != _on_model:
        _on_model = wanted
        _ask(_h.rhino, '$model', json.dumps([wanted]), to_js([], depth=1), False, 0)

def _method(name, args, code='', quiet=False, told=()):
    """told: which arguments mean something by None, having another value when they are left out."""
    _where()
    held = []
    given = [_plain(a, held) for a in args]
    while given and given[-1] is None and len(given) - 1 not in told:
        given.pop()
    r = _ask(_h.rhino, name, json.dumps(given), to_js(held, depth=1), quiet, _line_now())
    if r == 'halt':
        raise _Halt()
    return None if quiet else _give(json.loads(r), code)

class _Rs(types.ModuleType):
    """rhinoscriptsyntax: a function is made when it is first asked for."""
    def __getattr__(self, k):
        f = _rs_function(k)
        if f is None:
            if k.startswith('__'):
                raise AttributeError(k)
            why = ' It hands over things of Windows or of Rhino itself, which are not here.' if k in ('DisplayOleAlerts', 'GetPlugInObject', 'WindowHandle') else ''
            raise AttributeError("rhinoscriptsyntax has no '%s'.%s" % (k, why))
        setattr(self, k, f)
        _rs_made[k] = f
        return f
    @property
    def __all__(self):
        return sorted(set(_rs_table) | {k for k in vars(self) if not k.startswith('_')})

_rs_table = {}
_rs_made = {}
for _l in str(_h.table()).split('\n'):
    _n, _p, _c = _l.split(':')
    _rs_table[_n] = (_p, _c)

def _rs_function(k, quiet=False):
    t = _rs_table.get(k)
    if t is None:
        return None
    params, code = t
    scope = {'_method': _method}
    exec('def %s(%s): pass' % (k, params), scope)
    given = scope[k].__code__
    names = given.co_varnames[:given.co_argcount]
    usual = scope[k].__defaults__ or ()
    told = tuple(i for i, d in enumerate(usual, len(names) - len(usual)) if d is not None)
    exec('def %s(%s):\n return _method(%r, (%s), %r, %r, %r)' % (k, params, k, ''.join(n + ', ' for n in names), code, quiet, told), scope)
    return scope[k]

class _Quiet:
    """The same functions for calls whose answer nobody looks at: they are sent off, and the script goes on."""
    def __init__(self, module):
        self._m = module
        self._made = {}
    def __getattr__(self, k):
        own = vars(self._m).get(k)
        # One with a way of its own, or that the script has put in the place of ours, is called as it is.
        if own is not None and own is not _rs_made.get(k):
            return own
        f = self._made.get(k)
        if f is None:
            f = self._made[k] = _rs_function(k, True)
        return f if f is not None else getattr(self._m, k)

_rs = _Rs('rhinoscriptsyntax')
_rs._quietly = _Quiet(_rs)
sys.modules['rhinoscriptsyntax'] = _rs
sys.modules['rhinoscript'] = _rs

def _own_way(f):
    setattr(_rs, f.__name__, f)
    return f

def _doc_objects(ids):
    return [_RhinoObject(i) for i in ids]

def _filtered(ids, custom_filter):
    return [i for i in ids if custom_filter(_RhinoObject(i), _geometry(i), None)]

@_own_way
def GetObject(message=None, filter=0, preselect=False, select=False, custom_filter=None, subobjects=False):
    while True:
        i = _method('GetObject', (message, filter, preselect, select if custom_filter is None else False, None, subobjects), 'g')
        if i is None or custom_filter is None or _filtered([i], custom_filter):
            if i is not None and select and custom_filter is not None:
                _method('SelectObject', (i,))
            return i
        print('That object is not one the script can use.')
        preselect = False

@_own_way
def GetObjects(message=None, filter=0, group=True, preselect=False, select=False, objects=None, minimum_count=1, maximum_count=0, custom_filter=None):
    ids = _method('GetObjects', (message, filter, group, preselect, select if custom_filter is None else False, objects, minimum_count, maximum_count), 'g')
    if ids is None or custom_filter is None:
        return ids
    kept = _filtered(ids, custom_filter)
    if select and kept:
        _method('SelectObjects', (kept,))
    return kept or None

# What scripts bring things into shape with.
def _coerce(name):
    def made(f):
        f.__name__ = name
        _own_way(f)
        return f
    return made
def _failed(what, fail):
    if fail:
        raise ValueError(what)
    return None

@_coerce('coerceguid')
def _coerceguid(id, raise_if_missing=False):
    if isinstance(id, _RhinoObject):
        return id.Id
    return Guid(id) if isinstance(id, str) and id else _failed('Parameter must be a Guid or string representing a Guid', raise_if_missing)
@_coerce('coerceguidlist')
def _coerceguidlist(ids):
    if ids is None:
        return None
    return [g for g in (_coerceguid(i) for i in ([ids] if isinstance(ids, str) else ids)) if g is not None]
@_coerce('coerce3dpoint')
def _coerce3dpoint(point, raise_on_error=False):
    if isinstance(point, _Vec):
        return Point3d(point.X, point.Y, point.Z)
    if isinstance(point, str) and not isinstance(point, Guid) and ',' in point:
        point = [float(x) for x in point.split(',')]
    if isinstance(point, str):
        return _method('PointCoordinates', (point,), 'p') or _failed('Could not convert %s to a Point3d' % point, raise_on_error)
    if hasattr(point, '__len__') and len(point) in (2, 3) and all(_isnum(x) for x in point):
        return Point3d(*[float(x) for x in point])
    if isinstance(point, _Thing) and point._name in ('Point', 'PointObject'):
        return point.Location
    return _failed('Could not convert %s to a Point3d' % (point,), raise_on_error)
@_coerce('coerce2dpoint')
def _coerce2dpoint(point, raise_on_error=False):
    p = _coerce3dpoint(point, raise_on_error)
    return None if p is None else _class('Point2d')(p.X, p.Y)
@_coerce('coerce3dvector')
def _coerce3dvector(vector, raise_on_error=False):
    p = _coerce3dpoint(vector, raise_on_error)
    return None if p is None else Vector3d(p.X, p.Y, p.Z)
@_coerce('coerce3dpointlist')
def _coerce3dpointlist(points, raise_on_error=False):
    if hasattr(points, '__iter__') and not isinstance(points, str):
        points = list(points)
        if points and len(points) % 3 == 0 and all(_isnum(x) for x in points):
            return [Point3d(points[i], points[i + 1], points[i + 2]) for i in range(0, len(points), 3)]
        return [_coerce3dpoint(p, raise_on_error) for p in points]
    return _failed('Could not convert %s to a list of points' % (points,), raise_on_error)
@_coerce('coerceplane')
def _coerceplane(plane, raise_on_bad_input=False):
    if isinstance(plane, _Thing) and plane._name == 'Plane':
        return plane
    if hasattr(plane, '__len__') and not isinstance(plane, str):
        flat = [float(x) for p in plane for x in (p if hasattr(p, '__iter__') else [p])]
        if len(flat) in (3, 9, 12):
            o = Point3d(*flat[:3])
            return _class('Plane')(o, Vector3d(0, 0, 1)) if len(flat) == 3 else _class('Plane')(o, Vector3d(*flat[3:6]), Vector3d(*flat[6:9]))
    return _failed('%s cannot be converted to a Plane' % (plane,), raise_on_bad_input)
@_coerce('coercexform')
def _coercexform(xform, raise_on_bad_input=False):
    if isinstance(xform, _Thing) and xform._name == 'Transform':
        return xform
    if hasattr(xform, '__len__') and len(xform) == 4:
        return _as_xform([[float(x) for x in r] for r in xform])
    return _failed('%s cannot be converted to a Transform' % (xform,), raise_on_bad_input)
@_coerce('coercecolor')
def _coercecolor(c, raise_if_bad_input=False):
    if isinstance(c, _Colour):
        return c
    if isinstance(c, _Thing) and c._name == 'Color':
        return _Colour(c.R, c.G, c.B, c.A)
    if hasattr(c, '__len__') and not isinstance(c, str) and len(c) in (3, 4):
        return _Colour(*c)
    if type(c) is int:
        return _as_colour(c)
    return _failed('%s cannot be converted to a Color' % (c,), raise_if_bad_input)
@_coerce('coerceline')
def _coerceline(line, raise_if_bad_input=False):
    if isinstance(line, _Thing) and line._name == 'Line':
        return line
    p = _coerce3dpointlist(line) if hasattr(line, '__iter__') and not isinstance(line, str) else None
    if p and len(p) == 2:
        return _class('Line')(p[0], p[1])
    return _failed('%s cannot be converted to a Line' % (line,), raise_if_bad_input)
@_coerce('coercerhinoobject')
def _coercerhinoobject(object_id, raise_if_bad_input=False, raise_if_missing=False):
    if isinstance(object_id, _RhinoObject):
        return object_id
    g = _coerceguid(object_id, raise_if_bad_input)
    if g is None:
        return None
    return _RhinoObject(g) if _method('IsObject', (g,)) else _failed('%s does not exist in ObjectTable' % g, raise_if_missing)
def _coercer(name, *kinds):
    def f(id, raise_if_missing=False, *_more):
        g = id if isinstance(id, _Thing) else id.Geometry if isinstance(id, _RhinoObject) else _geometry(id) if isinstance(id, str) else None
        if g is None or (kinds and not any(isinstance(g, _class(k)) for k in kinds)):
            return _failed('unable to convert %s into %s geometry' % (id, name[6:].capitalize()), raise_if_missing)
        return g
    _coerce(name)(f)
    return f
_coercer('coercegeometry')
_coercer('coercecurve', 'Curve')
_coercer('coercesurface', 'Surface', 'Brep')
_coercer('coercemesh', 'Mesh')
@_coerce('coercebrep')
def _coercebrep(id, raise_if_missing=False):
    g = id if isinstance(id, _Thing) else _geometry(id) if isinstance(id, str) else None
    if g is not None and not isinstance(g, _class('Brep')) and isinstance(g, _class('Surface')):
        g = g.ToBrep()
    return g if g is not None and isinstance(g, _class('Brep')) else _failed('unable to convert %s into Brep geometry' % (id,), raise_if_missing)

def _geometry(i):
    """The shape of an object of the model, as Rhino.Geometry has it."""
    _where()
    r = _ask(_h.shape, str(i))
    return _w(r)

# ----------------------------------------------------- the model as scriptcontext.doc --

class _Attributes:
    def __init__(self, i): self.__dict__['_i'] = i
    Name = property(lambda a: _method('ObjectName', (a._i,)))
    LayerIndex = property(lambda a: _method('LayerNames', ()).index(_method('ObjectLayer', (a._i,))))
    ObjectColor = property(lambda a: _method('ObjectColor', (a._i,), 'c'))
    def __setattr__(self, k, v):
        if k == 'Name':
            _method('ObjectName', (self._i, v))
        elif k == 'ObjectColor':
            _method('ObjectColor', (self._i, v))
        elif k == 'LayerIndex':
            _method('ObjectLayer', (self._i, _method('LayerNames', ())[v]))
        else:
            raise AttributeError("'%s' of an object cannot be set here." % k)
    def SetUserString(self, k, v): return bool(_method('SetUserText', (self._i, k, v)))
    def GetUserString(self, k): return _method('GetUserText', (self._i, k))

class ObjectAttributes:
    """What an object that is added is to have: its name, its layer, its colour, texts of its own."""
    def __init__(self, other=None):
        self.Name = getattr(other, 'Name', None)
        self.LayerIndex = getattr(other, 'LayerIndex', -1)
        self.ObjectColor = getattr(other, 'ObjectColor', None)
        self.ColorSource = None
        self._strings = dict(getattr(other, '_strings', {}))
    def SetUserString(self, k, v):
        self._strings[k] = v
        return True
    def GetUserString(self, k): return self._strings.get(k)
    def Duplicate(self): return ObjectAttributes(self)
    def _onto(self, i):
        if self.Name:
            _method('ObjectName', (i, self.Name))
        if self.LayerIndex is not None and self.LayerIndex >= 0:
            _method('ObjectLayer', (i, _method('LayerNames', ())[self.LayerIndex]))
        if self.ObjectColor is not None and str(self.ColorSource) != 'ColorFromLayer':
            _method('ObjectColor', (i, self.ObjectColor))
        for k, v in self._strings.items():
            _method('SetUserText', (i, k, v))
sys.modules['Rhino.DocObjects'].ObjectAttributes = ObjectAttributes

class _RhinoObject:
    """An object of the model."""
    def __init__(self, i): self.Id = Guid(i)
    Geometry = property(lambda o: _geometry(o.Id))
    Attributes = property(lambda o: _Attributes(o.Id))
    Name = property(lambda o: _method('ObjectName', (o.Id,)))
    ObjectType = property(lambda o: _method('ObjectType', (o.Id,)))
    IsHidden = property(lambda o: _method('IsObjectHidden', (o.Id,)))
    IsLocked = property(lambda o: _method('IsObjectLocked', (o.Id,)))
    IsDeleted = property(lambda o: not _method('IsObject', (o.Id,)))
    def IsSelected(self, _sub=False): return 1 if _method('IsObjectSelected', (self.Id,)) else 0
    def Select(self, on=True): return bool(_method('SelectObject' if on else 'UnselectObject', (self.Id,)))
    def CommitChanges(self): return True
    def __eq__(self, o): return isinstance(o, _RhinoObject) and o.Id == self.Id
    def __hash__(self): return hash(self.Id)
    def __repr__(self): return 'RhinoObject %s' % self.Id

class _Objects:
    """doc.Objects: what is added goes into the model at once."""
    def Add(self, geometry, attributes=None):
        _where()
        held = []
        r = _ask(_h.rhino, '$add', json.dumps([_plain(geometry, held)]), to_js(held, depth=1), False, _line_now())
        if r == 'halt':
            raise _Halt()
        i = json.loads(r)
        if not i:
            return Guid.Empty
        if isinstance(attributes, ObjectAttributes):
            attributes._onto(i)
        return Guid(i)
    AddCurve = AddSurface = AddBrep = AddMesh = AddSubD = AddExtrusion = AddPointCloud = AddCircle = AddArc = AddEllipse = AddSphere = AddBox = AddTorus = AddHatch = AddLeader = AddLinearDimension = Add
    def _with(self, ids, attributes):
        if isinstance(attributes, ObjectAttributes) and ids is not None:
            for i in ids if isinstance(ids, list) else [ids]:
                attributes._onto(i)
        return ids if ids is not None else Guid.Empty
    def AddPoint(self, point, y=None, z=0.0):
        return _method('AddPoint', (point, y, z), 'g') if _isnum(point) else self._with(_method('AddPoint', (point,), 'g'), y)
    def AddPoints(self, points, attributes=None): return self._with(_method('AddPoints', (points,), 'g'), attributes)
    def AddLine(self, a, b=None, attributes=None):
        if b is None or isinstance(b, ObjectAttributes):
            return self._with(_method('AddLine', (a.From, a.To), 'g'), b)
        return self._with(_method('AddLine', (a, b), 'g'), attributes)
    def AddPolyline(self, points, attributes=None): return self._with(_method('AddPolyline', (points,), 'g'), attributes)
    def AddTextDot(self, text, point=None, attributes=None): return self._with(_method('AddTextDot', (text, point) if isinstance(text, str) else (text.Text, text.Point), 'g'), attributes)
    def AddText(self, text, plane=None, height=1.0, font=None, bold=False, italic=False, *_more):
        if not isinstance(text, str):
            return self.Add(text, plane)
        return _method('AddText', (text, plane, height, font, (1 if bold else 0) + (2 if italic else 0)), 'g')
    def Find(self, i): return _RhinoObject(i) if _method('IsObject', (i,)) else None
    FindId = Find
    def Delete(self, i, quiet=True): return bool(_method('DeleteObject', (i,)))
    def Hide(self, i, ignore=True): return bool(_method('HideObject', (i,)))
    def Show(self, i, ignore=True): return bool(_method('ShowObject', (i,)))
    def Lock(self, i, ignore=True): return bool(_method('LockObject', (i,)))
    def Unlock(self, i, ignore=True): return bool(_method('UnlockObject', (i,)))
    def Select(self, i, on=True): return bool(_method('SelectObject' if on else 'UnselectObject', (i,)))
    def UnselectAll(self): return _method('UnselectAllObjects', ())
    def Replace(self, i, geometry):
        held = []
        _where()
        return bool(json.loads(_ask(_h.rhino, '$replace', json.dumps([str(_plain(i, [])), _plain(geometry, held)]), to_js(held, depth=1), False, _line_now())))
    def Transform(self, i, xform, delete_original=True): return _method('TransformObject', (i, xform, not delete_original), 'g')
    def GetSelectedObjects(self, lights=False, grips=False): return _doc_objects(_method('SelectedObjects', (lights, grips)) or [])
    def GetObjectList(self, _settings=None): return iter(_doc_objects(_method('AllObjects', ()) or []))
    def __iter__(self): return self.GetObjectList()
    def __len__(self): return len(_method('AllObjects', ()) or [])
    Count = property(__len__)

class _LayerOf:
    def __init__(self, name): self._n = name
    Name = property(lambda l: l._n.split('::')[-1])
    FullPath = property(lambda l: l._n)
    Index = property(lambda l: _method('LayerNames', ()).index(l._n))
    IsVisible = property(lambda l: _method('LayerVisible', (l._n,)), lambda l, v: _method('LayerVisible', (l._n, v)))
    IsLocked = property(lambda l: _method('LayerLocked', (l._n,)), lambda l, v: _method('LayerLocked', (l._n, v)))
    Color = property(lambda l: _method('LayerColor', (l._n,), 'c'), lambda l, v: _method('LayerColor', (l._n, v)))
class _LayersOf:
    """doc.Layers, by their names or their places in the list."""
    def _names(self): return _method('LayerNames', ()) or []
    def __getitem__(self, i): return _LayerOf(self._names()[i])
    def __iter__(self): return iter([_LayerOf(n) for n in self._names()])
    def __len__(self): return len(self._names())
    Count = property(__len__)
    def FindName(self, name): return _LayerOf(name) if name in self._names() else None
    def FindByFullPath(self, name, other=-1): return self._names().index(name) if name in self._names() else other
    Find = FindByFullPath
    def Add(self, name, colour=None):
        _method('AddLayer', (name, colour))
        return self._names().index(name)
    CurrentLayer = property(lambda l: _LayerOf(_method('CurrentLayer', ())))
    CurrentLayerIndex = property(lambda l: l._names().index(_method('CurrentLayer', ())))
    def SetCurrentLayerIndex(self, i, quiet=True): return bool(_method('CurrentLayer', (self._names()[i],)))
class _ViewsOf:
    def Redraw(self): _method('Redraw', (), '', True)
    RedrawEnabled = property(lambda v: True, lambda v, on: _method('EnableRedraw', (bool(on),), '', True))
class _Strings:
    """doc.Strings: texts kept with the model."""
    def SetString(self, k, v): return _method('SetDocumentUserText', (k, v))
    def GetValue(self, k): return _method('GetDocumentUserText', (k,))
    def Delete(self, k): return _method('SetDocumentUserText', (k,))
_Doc.Objects = _Objects()
_Doc.Layers = _LayersOf()
_Doc.Views = _ViewsOf()
_Doc.Strings = _Strings()
_Doc.Name = property(lambda d: _method('DocumentName', ()) or '')
_Doc.Path = property(lambda d: _method('DocumentPath', ()) or '')
_Doc.Notes = property(lambda d: _method('Notes', ()) or '', lambda d, t: _method('Notes', (t,)))
_Doc.ModelAngleToleranceDegrees = property(lambda d: float(_h.model('angle')))
_Doc.ModelAngleToleranceRadians = property(lambda d: math.radians(float(_h.model('angle'))))
_RhinoApp.RunScript = staticmethod(lambda line, echo=True, *_more: bool(_method('Command', (line, bool(echo)))))
_rhino.RhinoObject = _RhinoObject
_class('Color')
sys.modules['System.Drawing'].__dict__.setdefault('_rs_colour', _Colour)

class _Input(types.ModuleType):
    """Rhino.Input.RhinoGet is asked for by few scripts: rhinoscriptsyntax asks here."""
    def __getattr__(self, k):
        if k.startswith('__'):
            raise AttributeError(k)
        raise AttributeError("Rhino.Input has no '%s' here: rs.GetObject, rs.GetPoint, rs.GetReal and the like ask for things." % k)
sys.modules['Rhino.Input'] = _rhino.Input = _Input('Rhino.Input')

class _Unheard(_ast.NodeTransformer):
    """Calls of rhinoscriptsyntax whose answer nobody looks at are only sent off."""
    def __init__(self, tree):
        # A script that looks after what goes wrong itself has to hear of it where it happens.
        careful = any(isinstance(n, _ast.ExceptHandler) for n in _ast.walk(tree))
        self.names = set() if careful else {a.asname or a.name for n in _ast.walk(tree) if isinstance(n, _ast.Import) for a in n.names if a.name in ('rhinoscriptsyntax', 'rhinoscript')}
    def visit_Expr(self, node):
        self.generic_visit(node)
        c = node.value
        if isinstance(c, _ast.Call) and isinstance(c.func, _ast.Attribute) and isinstance(c.func.value, _ast.Name) and c.func.value.id in self.names and c.func.attr in _rs_table:
            c.func.value = _ast.copy_location(_ast.Attribute(c.func.value, '_quietly', _ast.Load()), c.func.value)
        return node

def _compiled(code, two, name='component'):
    """A script ready to run, and whether it is Python 2.7: when that is told, or when it is nothing Python 3 can read."""
    def three(tree):
        return compile(_ast.fix_missing_locations(_Unheard(tree).visit(tree)), name, 'exec')
    def second():
        tree = _ast.parse(_from_two(code), name)
        return three(_Two(not _ast_true(tree)).visit(tree))
    if two or two is None and re.match(r'\s*#!\s*python\s*2', code):
        return second(), True
    try:
        tree = _ast.parse(code, name)
        if two is not None or not any(isinstance(n, _ast.BinOp) and isinstance(n.op, _ast.RShift) and isinstance(n.left, _ast.Name) and n.left.id == 'print' for n in _ast.walk(tree)):
            return three(tree), False
        wrong = SyntaxError('print >> is Python 2.7')
    except SyntaxError as e:
        wrong = e
    if two is None:
        try:
            return second(), True
        except SyntaxError as e:
            # Of a script that is plainly Python 2.7, what is wrong with it as such.
            if re.search(r"call to '(print|exec)'", str(wrong)):
                wrong = e
    raise wrong
`;

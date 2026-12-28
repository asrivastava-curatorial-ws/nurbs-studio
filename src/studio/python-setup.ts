/** The simple way into Python: names in as JSON, `a` and what was printed back as JSON (the Python component, and Rhino's Python scripts). */

/** What runs a component's code: inputs arrive as names in its scope, `a` and what was printed go back. */
export const PYTHON_SETUP = `
import io, json, math, sys, traceback

def _studio_plain(v, depth=0):
    if depth > 40:
        return str(v)
    # numpy's arrays and numbers as Python's own.
    if type(v).__module__.partition('.')[0] == 'numpy' and hasattr(v, 'tolist'):
        v = v.tolist()
    if v is None or isinstance(v, (bool, str)):
        return v
    if isinstance(v, int):
        return v if abs(v) < 2 ** 53 else float(v)
    if isinstance(v, float):
        return v if math.isfinite(v) else None
    if isinstance(v, dict):
        return {str(k): _studio_plain(x, depth + 1) for k, x in v.items()}
    if isinstance(v, tuple) and len(v) == 3 and all(isinstance(n, (int, float)) and not isinstance(n, bool) and math.isfinite(n) for n in v):
        return {'__point': [float(n) for n in v]}
    if isinstance(v, (list, tuple, range)):
        return [_studio_plain(x, depth + 1) for x in v]
    if isinstance(v, (set, frozenset)):
        return [_studio_plain(x, depth + 1) for x in sorted(v, key=repr)]
    try:
        return [_studio_plain(x, depth + 1) for x in v]
    except TypeError:
        return str(v)

def _studio_given(v):
    if isinstance(v, list):
        return [_studio_given(x) for x in v]
    if isinstance(v, dict):
        if len(v) == 1 and '__point' in v:
            return tuple(v['__point'])
        return {k: _studio_given(x) for k, x in v.items()}
    return v

def _studio_run(code, inputs):
    scope = {'__name__': '__main__', 'a': None}
    scope.update(_studio_given(json.loads(inputs)))
    printed = io.StringIO()
    before = sys.stdout
    sys.stdout = printed
    error = None
    try:
        exec(compile(code, 'component', 'exec'), scope)
    except SyntaxError as e:
        error = 'Line %s: %s' % (e.lineno, e.msg)
    except BaseException as e:
        lines = [f.lineno for f in traceback.extract_tb(sys.exc_info()[2]) if f.filename == 'component']
        said = str(e)
        error = '%s%s%s' % ('Line %s: ' % lines[-1] if lines else '', type(e).__name__, ': ' + said if said else '')
    finally:
        sys.stdout = before
    if error is not None:
        return json.dumps({'error': error, 'out': printed.getvalue()[:20000]})
    return json.dumps({'a': _studio_plain(scope.get('a')), 'out': printed.getvalue()[:20000]})
`;

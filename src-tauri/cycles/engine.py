"""Runs a render script with Blender's engine module (bpy) from the folder beside this file.

    python -I engine.py render.py -- scene.glb picture.png

Everything after the script's name is handed to it as its own arguments.
"""
import os
import runpy
import sys

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, 'site'))
if len(sys.argv) < 2:
    import bpy
    print('Blender ' + bpy.app.version_string)
    raise SystemExit(0)
script = sys.argv[1]
sys.argv = sys.argv[1:]
runpy.run_path(script, run_name='__main__')

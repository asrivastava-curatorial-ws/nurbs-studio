The render engine packed with NURBS Studio goes in this folder when an installer is built:

    python/     a private Python
    site/       Blender's engine module (bpy, which holds Cycles) and what it needs
    engine.py   starts a render script with them
    VERSION     which Blender the engine is

Fill it with:   node scripts/fetch-cycles.mjs

It is about 1 GB and is not kept in the repository.  Without it the app renders with a Blender
installed on the computer, if there is one.

#!/bin/bash
# Compiles the plugins and programs that the tests of net/il run.  It is only needed when one of the
# .cs files here changes: what it makes is kept beside them.
#
#   ./build.sh RhinoCommon.dll
#
# needs the .NET 8 SDK, Mono's 4.5 reference assemblies (libmono-system-windows-forms4.0-cil and
# friends), and a RhinoCommon.dll to compile against: one built from the sources McNeel published
# under the MIT licence (github.com/mcneel/rhinocommon) does.
set -e
cd "$(dirname "$0")"
rhino=$(realpath "$1")
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 LC_ALL=C
sdk=$(ls -d /usr/lib/dotnet/sdk/8.* | tail -1)
work=$(mktemp -d)
csc() { dotnet "$sdk/Roslyn/bincore/csc.dll" -nologo -noconfig -nostdlib+ -langversion:latest -deterministic+ -nowarn:CS0067,CS0168,CS0219,CS0414,CS0649,CS1701,CS1702,CS8632 "$@"; }

# Plugins, against the older .NET that most were made for.
f=/usr/lib/mono/4.5
fw=(-target:library "-r:$f/mscorlib.dll" "-r:$f/System.dll" "-r:$f/System.Core.dll" "-r:$f/System.Drawing.dll" "-r:$f/System.Windows.Forms.dll")
csc "${fw[@]}" "-r:$rhino" "-out:$work/Grasshopper.dll" Grasshopper.cs
csc "${fw[@]}" -optimize+ "-r:$rhino" -out:Exhibits.Shapes.dll Shapes.cs
csc "${fw[@]}" -optimize+ "-r:$rhino" "-r:$work/Grasshopper.dll" -r:Exhibits.Shapes.dll -out:Exhibits.gha Exhibits.cs
csc "${fw[@]}" -optimize- "-r:$rhino" -out:Tools.rhp Tools.cs

# Programs whose words are compared with what .NET itself says (NAME.txt), as they are compiled for
# finding faults (NAME.exe) and for speed (NAME-o.exe).
core=()
for r in /usr/lib/dotnet/packs/Microsoft.NETCore.App.Ref/8.*/ref/net8.0/*.dll; do core+=("-r:$r"); done
for name in basics library loose; do
  csc -target:exe -optimize- -debug- "${core[@]}" "-r:$sdk/Newtonsoft.Json.dll" "-out:$name.exe" "$name.cs"
  csc -target:exe -optimize+ "${core[@]}" "-r:$sdk/Newtonsoft.Json.dll" "-out:$name-o.exe" "$name.cs"
  mkdir "$work/$name"
  cp "$name.exe" "$work/$name/$name.dll"
  cp "$sdk/Newtonsoft.Json.dll" "$work/$name/"
  echo '{"runtimeOptions":{"tfm":"net8.0","framework":{"name":"Microsoft.NETCore.App","version":"8.0.0"},"configProperties":{"System.Globalization.Invariant":true}}}' > "$work/$name/$name.runtimeconfig.json"
  dotnet exec --runtimeconfig "$work/$name/$name.runtimeconfig.json" "$work/$name/$name.dll" > "$name.txt" 2>&1
done
# The same against the older .NET, whose compiled code asks for things by other names.
csc -target:exe -optimize+ "${fw[@]:1}" -out:library-old.exe library.cs
rm -r "$work"
ls -la

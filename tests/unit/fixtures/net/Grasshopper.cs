// Just enough of the names that a Grasshopper plugin is compiled against, for the test plugin
// beside this file.  Nothing in here does anything: NURBS Studio has its own.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;
using GH_IO.Serialization;
using Rhino.Display;
using Rhino.Geometry;

namespace GH_IO.Serialization
{
    public interface GH_IWriter { void SetInt32(string name, int v); void SetBoolean(string name, bool v); void SetString(string name, string v); void SetDouble(string name, double v); }
    public interface GH_IReader { bool ItemExists(string name); int GetInt32(string name); bool TryGetBoolean(string name, ref bool v); string GetString(string name); }
}
namespace Grasshopper.Kernel
{
    public enum GH_ParamAccess { item, list, tree }
    public enum GH_ParameterSide { Input, Output }
    public enum GH_RuntimeMessageLevel { Blank = 0, Remark = 1, Warning = 10, Error = 20 }
    [Flags] public enum GH_Exposure { hidden = -1, primary = 2, secondary = 4, tertiary = 8 }
    public interface IGH_Param { string Name { get; set; } string NickName { get; set; } string Description { get; set; } GH_ParamAccess Access { get; set; } bool Optional { get; set; } int SourceCount { get; } }
    public interface IGH_PreviewArgs { DisplayPipeline Display { get; } Color WireColour { get; } }
    public interface IGH_DataAccess
    {
        int Iteration { get; }
        bool GetData<T>(int i, ref T v); bool GetData<T>(string name, ref T v);
        bool GetDataList<T>(int i, List<T> v);
        bool GetDataTree<T>(int i, out Data.GH_Structure<T> v) where T : Types.IGH_Goo;
        bool SetData(int i, object v); bool SetData(string name, object v);
        bool SetDataList(int i, System.Collections.IEnumerable v);
        bool SetDataTree(int i, object v);
    }
    public interface IGH_VariableParameterComponent
    {
        bool CanInsertParameter(GH_ParameterSide side, int index); bool CanRemoveParameter(GH_ParameterSide side, int index);
        IGH_Param CreateParameter(GH_ParameterSide side, int index); bool DestroyParameter(GH_ParameterSide side, int index);
        void VariableParameterMaintenance();
    }
    public class GH_Document { public void ScheduleSolution(int ms, Action<GH_Document> f) { } }
    public abstract class GH_DocumentObject
    {
        public abstract Guid ComponentGuid { get; }
        public virtual GH_Exposure Exposure => GH_Exposure.primary;
        protected virtual Bitmap Icon => null;
        public string NickName { get; set; }
        public void ExpireSolution(bool again) { }
        public GH_Document OnPingDocument() => null;
        public void RecordUndoEvent(string name) { }
        public static ToolStripMenuItem Menu_AppendItem(ToolStrip menu, string text, EventHandler click, bool enabled, bool ticked) => null;
        public static ToolStripSeparator Menu_AppendSeparator(ToolStrip menu) => null;
        public virtual bool Write(GH_IWriter w) => true;
        public virtual bool Read(GH_IReader r) => true;
    }
    public class GH_ComponentParamServer { public List<IGH_Param> Input = null; public List<IGH_Param> Output = null; public void OnParametersChanged() { } }
    public abstract class GH_Component : GH_DocumentObject
    {
        protected GH_Component(string name, string nick, string about, string tab, string panel) { }
        public GH_ComponentParamServer Params => null;
        public string Message { get; set; }
        public virtual BoundingBox ClippingBox => BoundingBox.Empty;
        protected abstract void RegisterInputParams(GH_InputParamManager p);
        protected abstract void RegisterOutputParams(GH_OutputParamManager p);
        protected abstract void SolveInstance(IGH_DataAccess DA);
        protected virtual void BeforeSolveInstance() { }
        protected virtual void AfterSolveInstance() { }
        protected virtual void AppendAdditionalComponentMenuItems(ToolStripDropDown menu) { }
        public virtual void DrawViewportWires(IGH_PreviewArgs args) { }
        public void AddRuntimeMessage(GH_RuntimeMessageLevel level, string text) { }
        public class GH_ParamManager { public IGH_Param this[int i] => null; }
        public class GH_InputParamManager : GH_ParamManager
        {
            public int AddPlaneParameter(string n, string k, string d, GH_ParamAccess a, Plane v) => 0;
            public int AddIntegerParameter(string n, string k, string d, GH_ParamAccess a, int v) => 0;
            public int AddNumberParameter(string n, string k, string d, GH_ParamAccess a) => 0;
            public int AddNumberParameter(string n, string k, string d, GH_ParamAccess a, double v) => 0;
            public int AddPointParameter(string n, string k, string d, GH_ParamAccess a) => 0;
            public int AddCurveParameter(string n, string k, string d, GH_ParamAccess a) => 0;
            public int AddTextParameter(string n, string k, string d, GH_ParamAccess a) => 0;
            public int AddGeometryParameter(string n, string k, string d, GH_ParamAccess a) => 0;
        }
        public class GH_OutputParamManager : GH_ParamManager
        {
            public int AddCurveParameter(string n, string k, string d, GH_ParamAccess a) => 0;
            public int AddNumberParameter(string n, string k, string d, GH_ParamAccess a) => 0;
            public int AddIntegerParameter(string n, string k, string d, GH_ParamAccess a) => 0;
            public int AddPointParameter(string n, string k, string d, GH_ParamAccess a) => 0;
            public int AddTextParameter(string n, string k, string d, GH_ParamAccess a) => 0;
        }
    }
    public class GH_AssemblyInfo { public virtual string Name => ""; public virtual string Version => ""; public virtual string Description => ""; public virtual string AuthorName => ""; public virtual Guid Id => Guid.Empty; }
}
namespace Grasshopper.Kernel.Types
{
    public interface IGH_Goo { }
    public interface IGH_GeometricGoo : IGH_Goo { Guid ReferenceID { get; set; } bool IsReferencedGeometry { get; } }
    public class GH_Number : IGH_Goo { public GH_Number() { } public GH_Number(double v) { } public double Value { get; set; } }
}
namespace Grasshopper.Kernel.Parameters
{
    public class Param_Number : IGH_Param { public string Name { get; set; } public string NickName { get; set; } public string Description { get; set; } public GH_ParamAccess Access { get; set; } public bool Optional { get; set; } public int SourceCount => 0; }
}
namespace Grasshopper.Kernel.Data
{
    public class GH_Path { public GH_Path(params int[] i) { } public GH_Path AppendElement(int i) => null; }
    public class GH_Structure<T> where T : Types.IGH_Goo
    {
        public IList<GH_Path> Paths => null; public IList<List<T>> Branches => null; public int DataCount => 0;
        public void Append(T v, GH_Path p) { }
    }
}

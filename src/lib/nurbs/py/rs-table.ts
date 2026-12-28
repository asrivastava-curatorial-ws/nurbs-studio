/**
 * The functions of rhinoscriptsyntax: each with its parameters and their defaults, as McNeel's
 * own module has them (github.com/mcneel/rhinoscriptsyntax, MIT), so that scripts can give them
 * by name; and a letter for what its answer is made of, by which rhinoscript.ts dresses it: g ids,
 * p a point and P a list with points in it, v and V the same for vectors, l a plane, q planes or
 * points, x a transform, c colours, f numbers with a fraction, F points or such numbers, L a line.
 * In brackets: what each part of it is.  What the functions do is in ../../../studio/vbs.
 */
export const RS_TABLE = `AddAlias:alias, macro:
AddAlignedDimension:start_point, end_point, point_on_dimension_line, style=None:g
AddArc:plane, radius, angle_degrees:g
AddArc3Pt:start, end, point_on_arc:g
AddArcPtTanPt:start, direction, end:g
AddBlendCurve:curves, parameters, reverses, continuities:g
AddBlock:object_ids, base_point, name=None, delete_input=False:
AddBox:corners:g
AddCircle:plane_or_center, radius:g
AddCircle3Pt:first, second, third:g
AddClippingPlane:plane, u_magnitude, v_magnitude, views=None:g
AddCone:base, height, radius, cap=True:g
AddCurve:points, degree=3:g
AddCutPlane:object_ids, start_point, end_point, normal=None:g
AddCylinder:base, height, radius, cap=True:g
AddDetail:layout_id, corner1, corner2, title=None, projection=1:g
AddDimStyle:dimstyle_name=None:
AddDirectionalLight:start_point, end_point:g
AddEdgeSrf:curve_ids:g
AddEllipse:plane, radiusX, radiusY:g
AddEllipse3Pt:center, second, third:g
AddFilletCurve:curve0id, curve1id, radius=1.0, base_point0=None, base_point1=None:g
AddGroup:group_name=None:
AddHatch:curve_id, hatch_pattern=None, scale=1.0, rotation=0.0:g
AddHatchPatterns:filename, replace=False:
AddHatches:curve_ids, hatch_pattern=None, scale=1.0, rotation=0.0, tolerance=None:g
AddInterpCrvOnSrf:surface_id, points:g
AddInterpCrvOnSrfUV:surface_id, points:g
AddInterpCurve:points, degree=3, knotstyle=0, start_tangent=None, end_tangent=None:g
AddLayer:name=None, color=None, visible=True, locked=False, parent=None:
AddLayout:title=None, size=None:g
AddLeader:points, view_or_plane=None, text=None:g
AddLine:start, end:g
AddLinearDimension:plane, start_point, end_point, point_on_dimension_line:g
AddLinearLight:start_point, end_point, width=None:g
AddLoftSrf:object_ids, start=None, end=None, loft_type=0, simplify_method=0, value=0, closed=False:g
AddMaterialToLayer:layer:
AddMaterialToObject:object_id:
AddMesh:vertices, face_vertices, vertex_normals=None, texture_coordinates=None, vertex_colors=None:g
AddNamedCPlane:cplane_name, view=None:
AddNamedView:name, view=None:
AddNetworkSrf:curves, continuity=1, edge_tolerance=0, interior_tolerance=0, angle_tolerance=0:g
AddNurbsCurve:points, knots, degree, weights=None:g
AddNurbsSurface:point_count, points, knots_u, knots_v, degree, weights=None:g
AddObjectToGroup:object_id, group_name:
AddObjectsToGroup:object_ids, group_name:
AddPatch:object_ids, uv_spans_tuple_OR_surface_object_id, tolerance=None, trim=True, point_spacing=0.1, flexibility=1.0, surface_pull=1.0, fix_edges=False:g
AddPictureFrame:plane, filename, width=0.0, height=0.0, self_illumination=True, embed=False, use_alpha=False, make_mesh=False:g
AddPipe:curve_id, parameters, radii, blend_type=0, cap=0, fit=False:g
AddPlanarMesh:object_id, delete_input=False:g
AddPlanarSrf:object_ids:g
AddPlaneSurface:plane, u_dir, v_dir:g
AddPoint:point, y=None, z=None:g
AddPointCloud:points, colors=None:g
AddPointLight:point:g
AddPoints:points:g
AddPolyline:points, replace_id=None:g
AddRailRevSrf:profile, rail, axis, scale_height=False:g
AddRectangle:plane, width, height:g
AddRectangularLight:origin, width_point, height_point:g
AddRevSrf:curve_id, axis, start_angle=0.0, end_angle=360.0:g
AddSearchPath:folder, index=-1:
AddSphere:center_or_plane, radius:g
AddSpiral:point0, point1, pitch, turns, radius0, radius1=None:g
AddSpotLight:origin, radius, apex_point:g
AddSrfContourCrvs:object_id, points_or_plane, interval=None:g
AddSrfControlPtGrid:count, points, degree=(3, 3):g
AddSrfPt:points:g
AddSrfPtGrid:count, points, degree=(3, 3), closed=(False, False):g
AddSubCrv:curve_id, param0, param1:g
AddSweep1:rail, shapes, closed=False:g
AddSweep2:rails, shapes, closed=False:g
AddText:text, point_or_plane, height=1.0, font=None, font_style=0, justification=None:g
AddTextDot:text, point:g
AddTorus:base, major_radius, minor_radius, direction=None:g
AddTweenCurves:from_curve_id, to_curve_id, number_of_curves=1, method=0, sample_number=10:g
AliasCount::
AliasMacro:alias, macro=None:
AliasNames::
AllObjects:select=False, include_lights=False, include_grips=False, include_references=False:g
Angle:point1, point2, plane=True:f
Angle2:line1, line2:f
AppearanceColor:item, color=None:c
ArcAngle:curve_id, segment_index=-1:f
ArcCenterPoint:curve_id, segment_index=-1:p
ArcMidPoint:curve_id, segment_index=-1:p
ArcRadius:curve_id, segment_index=-1:f
Area:object_id:f
AutosaveFile:filename=None:
AutosaveInterval:minutes=None:
BlockContainerCount:block_name:
BlockContainers:block_name:
BlockCount::
BlockDescription:block_name, description=None:
BlockInstanceCount:block_name, where_to_look=0:
BlockInstanceInsertPoint:object_id:p
BlockInstanceName:object_id:
BlockInstanceXform:object_id:x
BlockInstances:block_name, where_to_look=0:g
BlockNames:sort=False:
BlockObjectCount:block_name:
BlockObjects:block_name:g
BlockPath:block_name:
BlockStatus:block_name:
BooleanDifference:input0, input1, delete_input=True:g
BooleanIntersection:input0, input1, delete_input=True:g
BooleanUnion:input, delete_input=True:g
BoundingBox:objects, view_or_plane=None, in_world_coords=True:P
BrepClosestPoint:object_id, point:(P,f,,V)
BrowseForFolder:folder=None, message=None, title=None:
BuildDate::
CapPlanarHoles:surface_id:
ChangeCurveDegree:object_id, degree:
ChangeSurfaceDegree:object_id, degree:
CheckListBox:items, message=None, title=None:
CircleCenterPoint:curve_id, segment_index=-1, return_plane=False:q
CircleCircumference:curve_id, segment_index=-1:f
CircleRadius:curve_id, segment_index=-1:f
ClearCommandHistory::
ClipboardText:text=None:
CloseCurve:curve_id, tolerance=-1.0:g
CloseToolbarCollection:name, prompt=False:
ClosedCurveOrientation:curve_id, direction=(0, 0, 1):
ColorAdjustLuma:rgb, luma, scale=False:c
ColorBlueValue:rgb:
ColorGreenValue:rgb:
ColorHLSToRGB:hls:c
ColorRGBToHLS:rgb:f
ColorRedValue:rgb:
ComboListBox:items, message=None, title=None:
Command:commandString, echo=True:
CommandHistory::
CompareGeometry:first, second:
ContextIsGrasshopper::
ContextIsRhino::
ConvertCurveToPolyline:curve_id, angle_tolerance=5.0, tolerance=0.01, delete_input=False, min_edge_length=0, max_edge_length=0:g
CopyMaterial:source_index, destination_index:
CopyObject:object_id, translation=None:g
CopyObjects:object_ids, translation=None:g
CreateColor:color, g=None, b=None, a=None:c
CreateInterval:interval, y=None:f
CreatePlane:plane_or_origin, x_axis=None, y_axis=None, ignored=None:l
CreatePoint:point, y=None, z=None:p
CreatePreviewImage:filename, view=None, size=None, flags=0, wireframe=False:
CreateVector:vector, y=None, z=None:v
CreateXform:xform:x
CullDuplicateNumbers:numbers, tolerance=None:f
CullDuplicatePoints:points, tolerance=-1:P
CurrentDetail:layout, detail=None, return_name=True:
CurrentDimStyle:dimstyle_name=None:
CurrentHatchPattern:hatch_pattern=None:
CurrentLayer:layer=None:
CurrentView:view=None, return_name=True:
CurveArcLengthPoint:curve_id, length, from_start=True:p
CurveArea:curve_id:f
CurveAreaCentroid:curve_id:(P,V)
CurveArrows:curve_id, arrow_style=None:
CurveBooleanDifference:curve_id_0, curve_id_1, tolerance=None:g
CurveBooleanIntersection:curve_id_0, curve_id_1, tolerance=None:g
CurveBooleanUnion:curve_id, tolerance=None:g
CurveBrepIntersect:curve_id, brep_id, tolerance=None:g
CurveClosestObject:curve_id, object_ids:P
CurveClosestPoint:curve_id, test_point, segment_index=-1:f
CurveContourPoints:curve_id, start_point, end_point, interval=None:P
CurveCurvature:curve_id, parameter:(P,V,P,f,V)
CurveCurveIntersection:curveA, curveB=None, tolerance=-1:P
CurveDegree:curve_id, segment_index=-1:
CurveDeviation:curve_a, curve_b:f
CurveDim:curve_id, segment_index=-1:
CurveDirectionsMatch:curve_id_0, curve_id_1:
CurveDiscontinuity:curve_id, style:P
CurveDomain:curve_id, segment_index=-1:f
CurveEditPoints:curve_id, return_parameters=False, segment_index=-1:F
CurveEndPoint:curve_id, segment_index=-1:p
CurveFilletPoints:curve_id_0, curve_id_1, radius=1.0, base_point_0=None, base_point_1=None, return_points=True:(P,P,P,V,V,V)
CurveFrame:curve_id, parameter, segment_index=-1:l
CurveKnotCount:curve_id, segment_index=-1:
CurveKnots:curve_id, segment_index=-1:f
CurveLength:curve_id, segment_index=-1, sub_domain=None:f
CurveMeshIntersection:curve_id, mesh_id, return_faces=False:P
CurveMidPoint:curve_id, segment_index=-1:p
CurveNormal:curve_id, segment_index=-1:v
CurveNormalizedParameter:curve_id, parameter:f
CurveParameter:curve_id, parameter:f
CurvePerpFrame:curve_id, parameter:l
CurvePlane:curve_id, segment_index=-1:l
CurvePointCount:curve_id, segment_index=-1:
CurvePoints:curve_id, segment_index=-1:P
CurveRadius:curve_id, test_point, segment_index=-1:f
CurveSeam:curve_id, parameter:
CurveStartPoint:curve_id, segment_index=-1, point=None:p
CurveSurfaceIntersection:curve_id, surface_id, tolerance=-1, angle_tolerance=-1:P
CurveTangent:curve_id, parameter, segment_index=-1:v
CurveWeights:curve_id, segment_index=-1:f
DefaultRenderer:renderer=None:g
DeleteAlias:alias:
DeleteBlock:block_name:
DeleteDimStyle:dimstyle_name:
DeleteDocumentData:section=None, entry=None:
DeleteGroup:group_name:
DeleteLayer:layer:
DeleteNamedCPlane:name:
DeleteNamedView:name:
DeleteObject:object_id:
DeleteObjects:object_ids:
DeleteSearchPath:folder:
DetailLock:detail_id, lock=None:
DetailScale:detail_id, model_length=None, page_length=None:f
DimStyleAnglePrecision:dimstyle, precision=None:
DimStyleArrowSize:dimstyle, size=None:f
DimStyleCount::
DimStyleExtension:dimstyle, extension=None:f
DimStyleFont:dimstyle, font=None:
DimStyleLeaderArrowSize:dimstyle, size=None:f
DimStyleLengthFactor:dimstyle, factor=None:f
DimStyleLinearPrecision:dimstyle, precision=None:
DimStyleNames:sort=False:
DimStyleNumberFormat:dimstyle, format=None:
DimStyleOffset:dimstyle, offset=None:f
DimStylePrefix:dimstyle, prefix=None:
DimStyleScale:dimstyle, scale=None:f
DimStyleSuffix:dimstyle, suffix=None:
DimStyleTextAlignment:dimstyle, alignment=None:
DimStyleTextGap:dimstyle, gap=None:f
DimStyleTextHeight:dimstyle, height=None:f
DimensionStyle:object_id, dimstyle_name=None:
DimensionText:object_id:
DimensionUserText:object_id, usertext=None:
DimensionValue:object_id:f
DisjointMeshCount:object_id:
Distance:point1, point2:f
DistanceToPlane:plane, point:f
DivideCurve:curve_id, segments, create_points=False, return_points=True:F
DivideCurveEquidistant:curve_id, distance, create_points=False, return_points=True:F
DivideCurveLength:curve_id, length, create_points=False, return_points=True:F
DocumentDataCount::
DocumentModified:modified=None:
DocumentName::
DocumentPath::
DocumentUserTextCount::
DuplicateEdgeCurves:object_id, select=False:g
DuplicateMeshBorder:mesh_id:g
DuplicateSurfaceBorder:surface_id, type=0:g
EdgeAnalysisColor:color=None:c
EdgeAnalysisMode:mode=None:
EditBox:default_string=None, message=None, title=None:
EllipseCenterPoint:curve_id:p
EllipseQuadPoints:curve_id:P
EnableAutosave:enable=True:
EnableLight:object_id, enable=None:
EnableObjectGrips:object_id, enable=True:
EnablePlugIn:plugin, enable=None:
EnableRedraw:enable=True:
EvaluateCurve:curve_id, t, segment_index=-1:p
EvaluatePlane:plane, parameter:p
EvaluateSurface:surface_id, u, v:p
ExeFolder::
ExePlatform::
ExeServiceRelease::
ExeVersion::
Exit::
ExpandLayer:layer, expand:
ExplodeBlockInstance:object_id, explode_nested_instances=False:g
ExplodeCurves:curve_ids, delete_input=False:g
ExplodeHatch:hatch_id, delete=False:g
ExplodeMeshes:mesh_ids, delete=False:g
ExplodePolysurfaces:object_ids, delete_input=False:g
ExplodeText:text_id, delete=False:g
ExtendCurve:curve_id, extension_type, side, boundary_object_ids:g
ExtendCurveLength:curve_id, extension_type, side, length:g
ExtendCurvePoint:curve_id, side, point, extension_type=2:g
ExtendSurface:surface_id, parameter, length, smooth=True:
ExtractIsoCurve:surface_id, parameter, direction:g
ExtractPreviewImage:filename, modelname=None:
ExtractSurface:object_id, face_indices, copy=False:g
ExtrudeCurve:curve_id, path_id:g
ExtrudeCurvePoint:curve_id, point:g
ExtrudeCurveStraight:curve_id, start_point, end_point:g
ExtrudeSurface:surface, curve, cap=True:g
FairCurve:curve_id, tolerance=1.0:
FilletSurfaces:surface0, surface1, radius, uvparam0=None, uvparam1=None:g
FindFile:filename:
FirstObject:select=False, include_lights=False, include_grips=False:g
FitCurve:curve_id, degree=3, distance_tolerance=-1, angle_tolerance=-1:g
FlashObject:object_ids, style=True:
FlipSurface:surface_id, flip=None:v
GetAngle:point=None, reference_point=None, default_angle_degrees=0, message=None:f
GetBoolean:message, items, defaults:
GetBox:mode=0, base_point=None, prompt1=None, prompt2=None, prompt3=None:P
GetColor:color=[0, 0, 0]:c
GetCursorPos::P
GetCurveObject:message=None, preselect=False, select=False:P
GetDistance:first_pt=None, distance=None, first_pt_msg='First distance point', second_pt_msg='Second distance point':f
GetDocumentData:section=None, entry=None:
GetDocumentUserText:key=None:
GetEdgeCurves:message=None, min_count=1, max_count=0, select=False:P
GetInteger:message=None, number=None, minimum=None, maximum=None:
GetLayer:title='Select Layer', layer=None, show_new_button=False, show_set_current=False:
GetLayers:title='Select Layers', show_new_button=False:
GetLine:mode=0, point=None, message1=None, message2=None, message3=None:P
GetLinetype:default_linetype=None, show_by_layer=False:
GetMeshFaces:object_id, message='', min_count=1, max_count=0:
GetMeshVertices:object_id, message='', min_count=1, max_count=0:
GetObject:message=None, filter=0, preselect=False, select=False, custom_filter=None, subobjects=False:g
GetObjectEx:message=None, filter=0, preselect=False, select=False, objects=None:P
GetObjectGrip:message=None, preselect=False, select=False:P
GetObjectGrips:message=None, preselect=False, select=False:P
GetObjects:message=None, filter=0, group=True, preselect=False, select=False, objects=None, minimum_count=1, maximum_count=0, custom_filter=None:g
GetObjectsEx:message=None, filter=0, group=True, preselect=False, select=False, objects=None:P
GetPoint:message=None, base_point=None, distance=None, in_plane=False:p
GetPointCoordinates:message='Select points', preselect=False:P
GetPointOnCurve:curve_id, message=None:p
GetPointOnMesh:mesh_id, message=None:p
GetPointOnSurface:surface_id, message=None:p
GetPoints:draw_lines=False, in_plane=False, message1=None, message2=None, max_points=None, base_point=None:P
GetPolyline:flags=3, message1=None, message2=None, message3=None, message4=None, min=2, max=0:P
GetReal:message='Number', number=None, minimum=None, maximum=None:f
GetRectangle:mode=0, base_point=None, prompt1=None, prompt2=None, prompt3=None:P
GetSettings:filename, section=None, entry=None:
GetString:message=None, defaultString=None, strings=None:
GetSurfaceObject:message='Select surface', preselect=False, select=False:P
GetUserText:object_id, key=None, attached_to_geometry=False:
GroupCount::
GroupNames::
HatchPattern:hatch_id, hatch_pattern=None:
HatchPatternCount::
HatchPatternDescription:hatch_pattern:
HatchPatternFillType:hatch_pattern:
HatchPatternNames::
HatchRotation:hatch_id, rotation=None:f
HatchScale:hatch_id, scale=None:f
HiddenObjects:include_lights=False, include_grips=False, include_references=False:g
HideGroup:group_name:
HideObject:object_id:
HideObjects:object_ids:
HideToolbar:name, toolbar_group:
InCommand:ignore_runners=True:
InsertBlock:block_name, insertion_point, scale=(1, 1, 1), angle_degrees=0, rotation_normal=(0, 0, 1):g
InsertBlock2:block_name, xform:g
InsertCurveKnot:curve_id, parameter, symmetrical=False:
InstallFolder::
IntersectBreps:brep1, brep2, tolerance=None:g
IntersectPlanes:plane1, plane2, plane3:p
IntersectSpheres:sphere_plane0, sphere_radius0, sphere_plane1, sphere_radius1:q
InvertSelectedObjects:include_lights=False, include_grips=False, include_references=False:g
IsAlias:alias:
IsAlignedDimension:object_id:
IsAngularDimension:object_id:
IsArc:curve_id, segment_index=-1:
IsBlock:block_name:
IsBlockEmbedded:block_name:
IsBlockInUse:block_name, where_to_look=0:
IsBlockInstance:object_id:
IsBlockReference:block_name:
IsBrep:object_id:
IsCircle:curve_id, tolerance=None:
IsClippingPlane:object_id:
IsCommand:command_name:
IsCone:object_id:
IsCurve:object_id:
IsCurveClosable:curve_id, tolerance=None:
IsCurveClosed:object_id:
IsCurveInPlane:object_id, plane=None:
IsCurveLinear:object_id, segment_index=-1:
IsCurvePeriodic:curve_id, segment_index=-1:
IsCurvePlanar:curve_id, segment_index=-1:
IsCurveRational:curve_id, segment_index=-1:
IsCylinder:object_id:
IsDetail:layout, detail:
IsDiameterDimension:object_id:
IsDimStyle:dimstyle:
IsDimStyleReference:dimstyle:
IsDimension:object_id:
IsDirectionalLight:object_id:
IsDocumentData::
IsDocumentModified::
IsDocumentUserText::
IsEllipse:object_id, segment_index=-1:
IsGroup:group_name:
IsGroupEmpty:group_name:
IsHatch:object_id:
IsHatchPattern:name:
IsHatchPatternCurrent:hatch_pattern:
IsHatchPatternReference:hatch_pattern:
IsLayer:layer:
IsLayerChangeable:layer:
IsLayerChildOf:layer, test:
IsLayerCurrent:layer:
IsLayerEmpty:layer:
IsLayerExpanded:layer:
IsLayerLocked:layer:
IsLayerOn:layer:
IsLayerParentOf:layer, test:
IsLayerReference:layer:
IsLayerSelectable:layer:
IsLayerVisible:layer:
IsLayout:layout:
IsLayoutObject:object_id:
IsLeader:object_id:
IsLight:object_id:
IsLightEnabled:object_id:
IsLightReference:object_id:
IsLine:object_id, segment_index=-1:
IsLinearDimension:object_id:
IsLinearLight:object_id:
IsLinetype:name_or_id:
IsLinetypeReference:name_or_id:
IsMaterialDefault:material_index:
IsMaterialReference:material_index:
IsMesh:object_id:
IsMeshClosed:object_id:
IsMeshManifold:object_id:
IsObject:object_id:
IsObjectHidden:object_id:
IsObjectInBox:object_id, box, test_mode=True:
IsObjectInGroup:object_id, group_name=None:
IsObjectLocked:object_id:
IsObjectNormal:object_id:
IsObjectReference:object_id:
IsObjectSelectable:object_id:
IsObjectSelected:object_id:
IsObjectSolid:object_id:
IsObjectValid:object_id:
IsOrdinateDimension:object_id:
IsPlaneSurface:object_id:
IsPlugIn:plugin:
IsPoint:object_id:
IsPointCloud:object_id:
IsPointInSurface:object_id, point, strictly_in=False, tolerance=None:
IsPointLight:object_id:
IsPointOnCurve:object_id, point, segment_index=-1:
IsPointOnMesh:object_id, point:
IsPointOnSurface:object_id, point:
IsPolyCurve:object_id, segment_index=-1:
IsPolyline:object_id, segment_index=-1:
IsPolysurface:object_id:
IsPolysurfaceClosed:object_id:
IsRadialDimension:object_id:
IsRectangularLight:object_id:
IsRunningOnWindows::
IsSphere:object_id:
IsSpotLight:object_id:
IsSurface:object_id:
IsSurfaceClosed:surface_id, direction:
IsSurfacePeriodic:surface_id, direction:
IsSurfacePlanar:surface_id, tolerance=None:
IsSurfaceRational:surface_id:
IsSurfaceSingular:surface_id, direction:
IsSurfaceTrimmed:surface_id:
IsText:object_id:
IsTextDot:object_id:
IsToolbar:name, toolbar, group=False:
IsToolbarCollection:file:
IsToolbarDocked:name, toolbar_group:
IsToolbarVisible:name, toolbar_group:
IsTorus:surface_id:
IsUserText:object_id:
IsVectorParallelTo:vector1, vector2:
IsVectorPerpendicularTo:vector1, vector2:
IsVectorTiny:vector:
IsVectorZero:vector:
IsView:view:
IsViewCurrent:view:
IsViewMaximized:view=None:
IsViewPerspective:view:
IsViewTitleVisible:view=None:
IsVisibleInView:object_id, view=None:
IsWallpaper:view:
IsXformIdentity:xform:
IsXformSimilarity:xform:
IsXformZero:xform:
JoinCurves:object_ids, delete_input=False, tolerance=None:g
JoinMeshes:object_ids, delete_input=False:g
JoinSurfaces:object_ids, delete_input=False, return_all=False:g
LastCommandName::
LastCommandResult::
LastCreatedObjects:select=False:g
LastObject:select=False, include_lights=False, include_grips=False:g
LayerChildCount:layer:
LayerChildren:layer:
LayerColor:layer, color=None:c
LayerCount::
LayerId:layer:
LayerIds::g
LayerLinetype:layer, linetype=None:
LayerLocked:layer, locked=None:
LayerMaterialIndex:layer, index=None:
LayerName:layer_id, fullpath=True:
LayerNames:sort=False:
LayerOrder:layer:
LayerPrintColor:layer, color=None:c
LayerPrintWidth:layer, width=None:f
LayerVisible:layer, visible=None, forcevisible_or_donotpersist=False:
LeaderText:object_id, text=None:
LightColor:object_id, color=None:c
LightCount::
LightDirection:object_id, direction=None:v
LightLocation:object_id, location=None:p
LightName:object_id, name=None:
LightObjects::g
LineClosestPoint:line, testpoint:p
LineCylinderIntersection:line, cylinder_plane, cylinder_height, cylinder_radius:P
LineFitFromPoints:points:L
LineIsFartherThan:line, distance, point_or_line:
LineLineIntersection:lineA, lineB:P
LineMaxDistanceTo:line, point_or_line:f
LineMinDistanceTo:line, point_or_line:f
LinePlane:line:l
LinePlaneIntersection:line, plane:p
LineSphereIntersection:line, sphere_center, sphere_radius:P
LineTransform:line, xform:P
LinetypeCount::
LinetypeNames:sort=False:
ListBox:items, message=None, title=None, default=None:
LocaleID::
LockGroup:group_name:
LockObject:object_id:
LockObjects:object_ids:
LockedObjects:include_lights=False, include_grips=False, include_references=False:g
MakeCurveNonPeriodic:curve_id, delete_input=False:g
MakeSurfacePeriodic:surface_id, direction, delete_input=False:g
MatchMaterial:source, destination:
MatchObjectAttributes:target_ids, source_id=None:
MaterialBump:material_index, filename=None:
MaterialColor:material_index, color=None:c
MaterialEnvironmentMap:material_index, filename=None:
MaterialName:material_index, name=None:
MaterialReflectiveColor:material_index, color=None:c
MaterialShine:material_index, shine=None:f
MaterialTexture:material_index, filename=None:
MaterialTransparency:material_index, transparency=None:f
MaterialTransparencyMap:material_index, filename=None:
MaximizeRestoreView:view=None:
MeanCurve:curve0, curve1, tolerance=None:g
MeshArea:object_ids:f
MeshAreaCentroid:object_id:p
MeshBooleanDifference:input0, input1, delete_input=True, tolerance=None:g
MeshBooleanIntersection:input0, input1, delete_input=True:g
MeshBooleanSplit:input0, input1, delete_input=True:g
MeshBooleanUnion:mesh_ids, delete_input=True:g
MeshClosestPoint:object_id, point, maximum_distance=None:P
MeshFaceCenters:mesh_id:P
MeshFaceCount:object_id:
MeshFaceNormals:mesh_id:V
MeshFaceVertices:object_id:
MeshFaces:object_id, face_type=True:P
MeshHasFaceNormals:object_id:
MeshHasTextureCoordinates:object_id:
MeshHasVertexColors:object_id:
MeshHasVertexNormals:object_id:
MeshMeshIntersection:mesh1, mesh2, tolerance=None:P
MeshNakedEdgePoints:object_id:
MeshOffset:mesh_id, distance:g
MeshOutline:object_ids, view=None:g
MeshPolyline:polyline_id:g
MeshQuadCount:object_id:
MeshQuadsToTriangles:object_id:
MeshToNurb:object_id, trimmed_triangles=True, delete_input=False:g
MeshTriangleCount:object_id:
MeshVertexColors:mesh_id, colors=0:c
MeshVertexCount:object_id:
MeshVertexFaces:mesh_id, vertex_index:
MeshVertexNormals:mesh_id:V
MeshVertices:object_id:P
MeshVolume:object_ids:f
MeshVolumeCentroid:object_id:p
MessageBox:message, buttons=0, title='':
MirrorObject:object_id, start_point, end_point, copy=False:g
MirrorObjects:object_ids, start_point, end_point, copy=False:g
MoveObject:object_id, translation:g
MoveObjects:object_ids, translation:g
MovePlane:plane, origin:l
MultiListBox:items, message=None, title=None, defaults=None:
NamedCPlane:name:l
NamedCPlanes::
NamedViews::
NextObject:object_id, select=False, include_lights=False, include_grips=False:g
NextObjectGrip:object_id, index, direction=0, enable=True:
NormalObjects:include_lights=False, include_grips=False:g
Notes:newnotes=None:
ObjectColor:object_ids, color=None:c
ObjectColorSource:object_ids, source=None:
ObjectDescription:object_id:
ObjectGripCount:object_id:
ObjectGripLocation:object_id, index, point=None:p
ObjectGripLocations:object_id, points=None:P
ObjectGripsOn:object_id:
ObjectGripsSelected:object_id:
ObjectGroups:object_id:
ObjectLayer:object_id, layer=None:
ObjectLayout:object_id, layout=..., return_name=True:
ObjectLinetype:object_ids, linetype=None:
ObjectLinetypeSource:object_ids, source=None:
ObjectMaterialIndex:object_id, material_index=None:
ObjectMaterialSource:object_ids, source=None:
ObjectName:object_id, name=None:
ObjectPrintColor:object_ids, color=None:c
ObjectPrintColorSource:object_ids, source=None:
ObjectPrintWidth:object_ids, width=None:f
ObjectPrintWidthSource:object_ids, source=None:
ObjectTopGroup:object_id:
ObjectType:object_id:
ObjectsByColor:color, select=False, include_lights=False:g
ObjectsByGroup:group_name, select=False:g
ObjectsByLayer:layer_name, select=False:g
ObjectsByName:name, select=False, include_lights=False, include_references=False:g
ObjectsByType:geometry_type, select=False, state=0:g
OffsetCurve:object_id, direction, distance, normal=None, style=1:g
OffsetCurveOnSurface:curve_id, surface_id, distance_or_parameter:g
OffsetSurface:surface_id, distance, tolerance=None, both_sides=False, create_solid=False:g
OpenFileName:title=None, filter=None, folder=None, filename=None, extension=None:
OpenFileNames:title=None, filter=None, folder=None, filename=None, extension=None:
OpenToolbarCollection:file:
OrientObject:object_id, reference, target, flags=0:g
Ortho:enable=None:
Osnap:enable=None:
OsnapDialog:visible=None:
OsnapMode:mode=None:
ParentLayer:layer, parent=None:
Planar:enable=None:
PlanarClosedCurveContainment:curve_a, curve_b, plane=None, tolerance=None:
PlanarCurveCollision:curve_a, curve_b, plane=None, tolerance=None:
PlaneClosestPoint:plane, point, return_point=True:F
PlaneCurveIntersection:plane, curve, tolerance=None:P
PlaneEquation:plane:f
PlaneFitFromPoints:points:l
PlaneFromFrame:origin, x_axis, y_axis:l
PlaneFromNormal:origin, normal, xaxis=None:l
PlaneFromPoints:origin, x, y:l
PlanePlaneIntersection:plane1, plane2:L
PlaneSphereIntersection:plane, sphere_plane, sphere_radius:q
PlaneTransform:plane, xform:l
PlugInId:plugin:g
PlugIns:types=0, status=0:
PointAdd:point1, point2:p
PointArrayBoundingBox:points, view_or_plane=None, in_world_coords=True:P
PointArrayClosestPoint:points, test_point:
PointArrayTransform:points, xform:P
PointClosestObject:point, object_ids:P
PointCloudClosestPoints:pt_cloud, needle_points, distance:
PointCloudCount:object_id:
PointCloudHasHiddenPoints:object_id:
PointCloudHasPointColors:object_id:
PointCloudHidePoints:object_id, hidden=[]:
PointCloudKNeighbors:pt_cloud, needle_points, amount=1:
PointCloudPointColors:object_id, colors=[]:c
PointCloudPoints:object_id:P
PointCompare:point1, point2, tolerance=None:
PointCoordinates:object_id, point=None:p
PointDivide:point, divide:p
PointInPlanarClosedCurve:point, curve, plane=None, tolerance=None:
PointScale:point, scale:p
PointSubtract:point1, point2:p
PointTransform:point, xform:p
PointsAreCoplanar:points, tolerance=1e-12:
Polar:point, angle_degrees, distance, plane=None:p
PolyCurveCount:curve_id, segment_index=-1:
PolylineVertices:curve_id, segment_index=-1:P
PopupMenu:items, modes=None, point=None, view=None:
PrevObjectGrip:object_id, index, direction=0, enable=True:
ProjectCurveToMesh:curve_ids, mesh_ids, direction:g
ProjectCurveToSurface:curve_ids, surface_ids, direction:g
ProjectOsnaps:enable=None:
ProjectPointToMesh:points, mesh_ids, direction:P
ProjectPointToSurface:points, surface_ids, direction:P
Prompt:message=None:
PropertyListBox:items, values, message=None, title=None:
PullCurve:surface, curve, delete_input=False:g
PullCurveToMesh:mesh_id, curve_id:g
PullPoints:object_id, points:P
PurgeLayer:layer:
ReadFileVersion::
RealBox:message='', default_number=None, title='', minimum=None, maximum=None:f
RebuildCurve:curve_id, degree=3, point_count=10:
RebuildSurface:object_id, degree=(3, 3), pointcount=(10, 10):
RectangularLightPlane:object_id:l
Redraw::
RemoveCurveKnot:curve, parameter:
RemoveObjectFromAllGroups:object_id:
RemoveObjectFromGroup:object_id, group_name:
RemoveObjectsFromGroup:object_ids, group_name:
RemoveSurfaceKnot:surface, uv_parameter, v_direction:
RenameBlock:block_name, new_name:
RenameDimStyle:oldstyle, newstyle:
RenameGroup:old_name, new_name:
RenameLayer:oldname, newname:
RenameView:old_title, new_title:
RenderAntialias:style=None:
RenderColor:item, color=None:c
RenderMeshDensity:density=None:f
RenderMeshMaxAngle:angle_degrees=None:f
RenderMeshMaxAspectRatio:ratio=None:f
RenderMeshMaxDistEdgeToSrf:distance=None:f
RenderMeshMaxEdgeLength:distance=None:f
RenderMeshMinEdgeLength:distance=None:f
RenderMeshMinInitialGridQuads:quads=None:
RenderMeshQuality:quality=None:
RenderMeshSettings:settings=None:f
RenderResolution:resolution=None:
RenderSettings:settings=None:
ResetMaterial:material_index:
RestoreNamedCPlane:cplane_name, view=None:
RestoreNamedView:named_view, view=None, restore_bitmap=False:
ReverseCurve:curve_id:
ReverseSurface:surface_id, direction:
RotateCamera:view=None, direction=0, angle=None:
RotateObject:object_id, center_point, rotation_angle, axis=None, copy=False:g
RotateObjects:object_ids, center_point, rotation_angle, axis=None, copy=False:g
RotatePlane:plane, angle_degrees, axis:l
RotateView:view=None, direction=0, angle=None:
SaveFileName:title=None, filter=None, folder=None, filename=None, extension=None:
SaveToolbarCollection:name:
SaveToolbarCollectionAs:name, file:
ScaleObject:object_id, origin, scale, copy=False:g
ScaleObjects:object_ids, origin, scale, copy=False:g
ScreenSize::
SdkVersion::
SearchPathCount::
SearchPathList::
SelectObject:object_id, redraw=True:
SelectObjectGrip:object_id, index:
SelectObjectGrips:object_id:
SelectObjects:object_ids:
SelectedObjectGrips:object_id:
SelectedObjects:include_lights=False, include_grips=False:g
SendKeystrokes:keys=None, add_return=True:
SetDocumentData:section, entry, value:
SetDocumentUserText:key, value=None:
SetUserText:object_id, key, value=None, attach_to_geometry=False:
ShearObject:object_id, origin, reference_point, angle_degrees, copy=False:g
ShearObjects:object_ids, origin, reference_point, angle_degrees, copy=False:g
ShootRay:surface_ids, start_point, direction, reflections=10:P
ShortPath:surface_id, start_point, end_point:g
ShowGrid:view=None, show=None:
ShowGridAxes:view=None, show=None:
ShowGroup:group_name:
ShowObject:object_id:
ShowObjects:object_ids:
ShowToolbar:name, toolbar_group:
ShowViewTitle:view=None, show=True:
ShowWorldAxes:view=None, show=None:
ShrinkTrimmedSurface:object_id, create_copy=False:g
SimplifyArray:points:f
SimplifyCurve:curve_id, flags=0:
Sleep:milliseconds:
Snap:enable=None:
SortPointList:points, tolerance=None:P
SortPoints:points, ascending=True, order=0:P
SplitBrep:brep_id, cutter_id, delete_input=False:g
SplitCurve:curve_id, parameter, delete_input=True:g
SplitDisjointMesh:object_id, delete_input=False:g
SpotLightHardness:object_id, hardness=None:f
SpotLightRadius:object_id, radius=None:f
SpotLightShadowIntensity:object_id, intensity=None:f
StatusBarDistance:distance=0:
StatusBarMessage:message=None:
StatusBarPoint:point=None:
StatusBarProgressMeterHide::
StatusBarProgressMeterShow:label, lower, upper, embed_label=True, show_percent=True:
StatusBarProgressMeterUpdate:position, absolute=True:
Str2Pt:point:p
StringBox:message=None, default_value=None, title=None:
SurfaceArea:object_id:f
SurfaceAreaCentroid:object_id:P
SurfaceAreaMoments:surface_id:P
SurfaceClosestPoint:surface_id, test_point:f
SurfaceCone:surface_id:q
SurfaceCurvature:surface_id, parameter:(P,V,f,V,f,V,f,f)
SurfaceCylinder:surface_id:q
SurfaceDegree:surface_id, direction=2:
SurfaceDomain:surface_id, direction:f
SurfaceEditPoints:surface_id, return_parameters=False, return_all=True:F
SurfaceEvaluate:surface_id, parameter, derivative:(P,V*)
SurfaceFrame:surface_id, uv_parameter:l
SurfaceIsocurveDensity:surface_id, density=None:
SurfaceKnotCount:surface_id:
SurfaceKnots:surface_id:f
SurfaceNormal:surface_id, uv_parameter:v
SurfaceNormalizedParameter:surface_id, parameter:f
SurfaceParameter:surface_id, parameter:f
SurfacePointCount:surface_id:
SurfacePoints:surface_id, return_all=True:P
SurfaceSphere:surface_id:q
SurfaceTorus:surface_id:q
SurfaceVolume:object_id:f
SurfaceVolumeCentroid:object_id:P
SurfaceVolumeMoments:surface_id:P
SurfaceWeights:object_id:f
TemplateFile:filename=None:
TemplateFolder:folder=None:
TextDotFont:object_id, fontface=None:
TextDotHeight:object_id, height=None:f
TextDotPoint:object_id, point=None:p
TextDotText:object_id, text=None:
TextObjectFont:object_id, font=None:
TextObjectHeight:object_id, height=None:f
TextObjectPlane:object_id, plane=None:l
TextObjectPoint:object_id, point=None:p
TextObjectStyle:object_id, style=None:
TextObjectText:object_id, text=None:
TextOut:message=None, title=None:
TiltView:view=None, direction=0, angle=None:
ToolbarCollectionCount::
ToolbarCollectionNames::
ToolbarCollectionPath:name:
ToolbarCount:name, groups=False:
ToolbarNames:name, groups=False:
TransformObject:object_id, matrix, copy=False:g
TransformObjects:object_ids, matrix, copy=False:g
TrimBrep:object_id, cutter, tolerance=None:g
TrimCurve:curve_id, interval, delete_input=True:g
TrimSurface:surface_id, direction, interval, delete_input=False:g
UnifyMeshNormals:object_id:
UnitAbsoluteTolerance:tolerance=None, in_model_units=True:f
UnitAngleTolerance:angle_tolerance_degrees=None, in_model_units=True:f
UnitDistanceDisplayPrecision:precision=None, model_units=True:
UnitRelativeTolerance:relative_tolerance=None, in_model_units=True:f
UnitScale:to_system, from_system=None:f
UnitSystem:unit_system=None, scale=False, in_model_units=True:
UnitSystemName:capitalize=False, singular=True, abbreviate=False, model_units=True:
UnlockGroup:group_name:
UnlockObject:object_id:
UnlockObjects:object_ids:
UnrollSurface:surface_id, explode=False, following_geometry=None, absolute_tolerance=None, relative_tolerance=None:g
UnselectAllObjects::
UnselectObject:object_id:
UnselectObjectGrip:object_id, index:
UnselectObjectGrips:object_id:
UnselectObjects:object_ids:
VectorAdd:vector1, vector2:v
VectorAngle:vector1, vector2:f
VectorCompare:vector1, vector2:
VectorCreate:to_point, from_point:v
VectorCrossProduct:vector1, vector2:v
VectorDivide:vector, divide:v
VectorDotProduct:vector1, vector2:f
VectorLength:vector:f
VectorMultiply:vector1, vector2:f
VectorReverse:vector:v
VectorRotate:vector, angle_degrees, axis:v
VectorScale:vector, scale:v
VectorSubtract:vector1, vector2:v
VectorTransform:vector, xform:v
VectorUnitize:vector:v
ViewCPlane:view=None, plane=None:l
ViewCamera:view=None, camera_location=None:p
ViewCameraLens:view=None, length=None:f
ViewCameraPlane:view=None:l
ViewCameraTarget:view=None, camera=None, target=None:P
ViewCameraUp:view=None, up_vector=None:v
ViewDisplayMode:view=None, mode=None, return_name=True:
ViewDisplayModeId:name:g
ViewDisplayModeName:mode_id:
ViewDisplayModes:return_names=True:
ViewNames:return_names=True, view_type=0:
ViewNearCorners:view=None:P
ViewProjection:view=None, mode=None:
ViewRadius:view=None, radius=None, mode=False:f
ViewSize:view=None:
ViewSpeedTest:view=None, frames=100, freeze=True, direction=0, angle_degrees=5:f
ViewTarget:view=None, target=None:p
ViewTitle:view_id:
VisibleObjects:view=None, select=False, include_lights=False, include_grips=False:g
Wallpaper:view=None, filename=None:
WallpaperGrayScale:view=None, grayscale=None:
WallpaperHidden:view=None, hidden=None:
WindowPick:corner1, corner2, view=None, select=False, in_window=True:g
WorkingFolder:folder=None:
WorldXYPlane::l
WorldYZPlane::l
WorldZXPlane::l
XformCPlaneToWorld:point, plane:p
XformChangeBasis:initial_plane, final_plane:x
XformChangeBasis2:x0, y0, z0, x1, y1, z1:x
XformCompare:xform1, xform2:
XformDeterminant:xform:f
XformDiagonal:diagonal_value:x
XformIdentity::x
XformInverse:xform:x
XformMirror:mirror_plane_point, mirror_plane_normal:x
XformMultiply:xform1, xform2:x
XformPlanarProjection:plane:x
XformRotation1:initial_plane, final_plane:x
XformRotation2:angle_degrees, rotation_axis, center_point:x
XformRotation3:start_direction, end_direction, center_point:x
XformRotation4:x0, y0, z0, x1, y1, z1:x
XformScale:scale, point=None:x
XformScreenToWorld:point, view=None, screen_coordinates=False:p
XformShear:plane, x, y, z:x
XformTranslation:vector:x
XformWorldToCPlane:point, plane:p
XformWorldToScreen:point, view=None, screen_coordinates=False:f
XformZero::x
ZoomBoundingBox:bounding_box, view=None, all=False:
ZoomExtents:view=None, all=False:
ZoomSelected:view=None, all=False:`;

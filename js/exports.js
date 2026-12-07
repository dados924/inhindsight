// Repo-style export, backups and 3D kits (Blender, Godot 4, Unity 6).
import { st, items, refls, snapshot } from './state.js';
import { dayKey, slug } from './util.js';
import { reflMd } from './views.js';

export function mcpJSON() {
  const o = { mcpServers: {} };
  st.mcp.forEach(s => {
    const env = {}; String(s.env || '').split(/[,\s]+/).filter(Boolean).forEach(k => env[k] = '${' + k + '}');
    const parts = String(s.command || '').split(' ').filter(Boolean);
    o.mcpServers[s.name] = s.transport === 'http' ? { type: 'http', url: s.url } : { command: parts[0] || '', args: parts.slice(1) };
    if (Object.keys(env).length) o.mcpServers[s.name].env = env;
  });
  return JSON.stringify(o, null, 2);
}
export const backupJSON = () => JSON.stringify(snapshot({ secret: false }), null, 2);

function sceneData() {
  const week = 7 * 864e5, hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
  return { app: 'InHindsight', exported: dayKey(), nodes: refls().slice(0, 80).map(r => ({ id: r.id, title: r.title, status: r.status, lon: +((r.created % week) / week * Math.PI * 2).toFixed(4), lat: +(((((hash(r.category || r.tags[0] || 'x') % 1000) + 1000) % 1000) / 1000 - 0.5) * 1.7).toFixed(4) })) };
}
export function kit(k) {
  const d = sceneData(), js = JSON.stringify(d);
  if (k === 'json') return ['inhindsight_scene.json', JSON.stringify(d, null, 2)];
  if (k === 'blender') return ['inhindsight_blender.py', `# InHindsight wireframe globe for Blender 3.6+ / 4.x
# Scripting tab > Open > Run Script. Uses Eevee or Cycles; emission lights the wires.
import bpy, math, json
DATA = json.loads(r'''${js.replace(/'''/g, "' ' '")}''')
OLIVE = (0.58, 0.66, 0.24); COL = {'applied': (0.72, 0.82, 0.35), 'flag': (1.0, 0.48, 0.37), 'new': (0.56, 0.71, 1.0)}
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
def glow(name, color, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*color, 1); e.inputs[1].default_value = strength
    o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0]); return m
bpy.ops.object.empty_add(location=(0, 0, 0)); pivot = bpy.context.object; pivot.name = 'Globe'
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=2.2); g = bpy.context.object; g.parent = pivot
w = g.modifiers.new('wire', 'WIREFRAME'); w.thickness = 0.012; g.data.materials.append(glow('Wire', OLIVE, 2.5))
for i, n in enumerate(DATA['nodes'] or [{'status': 'new', 'lon': 0, 'lat': 0}]):
    r = 2.24; x = r * math.cos(n['lat']) * math.cos(n['lon']); y = r * math.cos(n['lat']) * math.sin(n['lon']); z = r * math.sin(n['lat'])
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.08, location=(x, y, z)); s = bpy.context.object; s.name = 'Node_' + str(i); s.parent = pivot
    s.data.materials.append(glow('N' + str(i), COL.get(n.get('status'), COL['new']), 8))
pivot.rotation_euler = (0, 0, 0); pivot.keyframe_insert('rotation_euler', frame=1)
pivot.rotation_euler = (0, 0, math.tau); pivot.keyframe_insert('rotation_euler', frame=360)
if pivot.animation_data and pivot.animation_data.action:
    for fc in pivot.animation_data.action.fcurves:
        for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
bpy.ops.object.camera_add(location=(0, -8, 1.6)); cam = bpy.context.object
t = cam.constraints.new('TRACK_TO'); t.target = pivot; bpy.context.scene.camera = cam
sc = bpy.context.scene; sc.frame_end = 360
wd = sc.world or bpy.data.worlds.new('World'); sc.world = wd; wd.use_nodes = True
wd.node_tree.nodes['Background'].inputs[0].default_value = (0.012, 0.014, 0.008, 1)
`];
  if (k === 'godot') return ['InHindsightGlobe.gd', `# InHindsight wireframe globe for Godot 4.x
# Add a Node3D to a new scene, attach this script, press F6.
extends Node3D

const RAW = """${js.replace(/\\/g, '\\\\').replace(/"""/g, '" " "')}"""
const COL = {"applied": Color(0.72, 0.82, 0.35), "flag": Color(1.0, 0.48, 0.37), "new": Color(0.56, 0.71, 1.0)}
var pivot: Node3D

func glow(c: Color, e: float) -> StandardMaterial3D:
    var m := StandardMaterial3D.new()
    m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
    m.albedo_color = c
    m.emission_enabled = true
    m.emission = c
    m.emission_energy_multiplier = e
    return m

func _ready() -> void:
    var data = JSON.parse_string(RAW)
    var we := WorldEnvironment.new()
    var env := Environment.new()
    env.background_mode = Environment.BG_COLOR
    env.background_color = Color(0.03, 0.035, 0.024)
    env.glow_enabled = true
    we.environment = env
    add_child(we)
    var cam := Camera3D.new()
    add_child(cam)
    cam.position = Vector3(0, 1.4, 8)
    cam.look_at(Vector3.ZERO)
    pivot = Node3D.new()
    add_child(pivot)
    var mesh := SphereMesh.new()
    mesh.radius = 2.2
    mesh.height = 4.4
    mesh.radial_segments = 24
    mesh.rings = 12
    var arrays := mesh.get_mesh_arrays()
    var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
    var idx: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
    var im := ImmediateMesh.new()
    im.surface_begin(Mesh.PRIMITIVE_LINES, glow(Color(0.58, 0.66, 0.24, 1), 1.5))
    for t in range(0, idx.size(), 3):
        for e in [[0, 1], [1, 2], [2, 0]]:
            im.surface_add_vertex(verts[idx[t + e[0]]])
            im.surface_add_vertex(verts[idx[t + e[1]]])
    im.surface_end()
    var wire := MeshInstance3D.new()
    wire.mesh = im
    pivot.add_child(wire)
    var nodes: Array = data["nodes"] if data else []
    for n in nodes:
        var s := MeshInstance3D.new()
        var sm := SphereMesh.new()
        sm.radius = 0.08
        sm.height = 0.16
        s.mesh = sm
        var r := 2.24
        s.position = Vector3(r * cos(n["lat"]) * cos(n["lon"]), r * sin(n["lat"]), r * cos(n["lat"]) * sin(n["lon"]))
        s.material_override = glow(COL.get(n.get("status", "new"), COL["new"]), 4.0)
        pivot.add_child(s)

func _process(delta: float) -> void:
    pivot.rotate_y(delta * 0.2)
`];
  if (k === 'unity') { const cs = js.replace(/\\/g, '\\\\').replace(/"/g, '\\"'); return ['InHindsightGlobe.cs', `// InHindsight wireframe globe for Unity 6 (URP or Built-in).
// Add to an empty GameObject and press Play.
using UnityEngine;
using System.Collections.Generic;

public class InHindsightGlobe : MonoBehaviour
{
    [System.Serializable] public class Node { public string id; public string title; public string status; public float lon; public float lat; }
    [System.Serializable] public class Data { public Node[] nodes; }
    [TextArea(3, 10)] public string json = "${cs}";
    Transform pivot;

    static Material Unlit(Color c)
    {
        Shader s = Shader.Find("Universal Render Pipeline/Unlit");
        if (s == null) s = Shader.Find("Unlit/Color");
        var m = new Material(s);
        m.color = c;
        if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", c);
        return m;
    }

    static Color ColorFor(string s)
    {
        if (s == "applied") return new Color(0.72f, 0.82f, 0.35f);
        if (s == "flag") return new Color(1f, 0.48f, 0.37f);
        return new Color(0.56f, 0.71f, 1f);
    }

    void Start()
    {
        var data = JsonUtility.FromJson<Data>(json);
        var cam = Camera.main;
        if (cam == null) { cam = new GameObject("Camera").AddComponent<Camera>(); cam.tag = "MainCamera"; }
        cam.transform.position = new Vector3(0f, 1.4f, -8f);
        cam.transform.LookAt(Vector3.zero);
        cam.clearFlags = CameraClearFlags.SolidColor;
        cam.backgroundColor = new Color(0.03f, 0.035f, 0.024f);
        pivot = new GameObject("Globe").transform;
        pivot.SetParent(transform, false);

        // wireframe: latitude and longitude rings
        var wireMat = Unlit(new Color(0.58f, 0.66f, 0.24f));
        for (int i = 1; i < 12; i++) Ring(Mathf.PI * i / 12f - Mathf.PI / 2f, true, wireMat);
        for (int i = 0; i < 12; i++) Ring(Mathf.PI * i / 12f, false, wireMat);

        if (data != null && data.nodes != null)
            foreach (var n in data.nodes)
            {
                var s = GameObject.CreatePrimitive(PrimitiveType.Sphere);
                s.transform.SetParent(pivot, false);
                float r = 2.24f;
                s.transform.localPosition = new Vector3(r * Mathf.Cos(n.lat) * Mathf.Cos(n.lon), r * Mathf.Sin(n.lat), r * Mathf.Cos(n.lat) * Mathf.Sin(n.lon));
                s.transform.localScale = Vector3.one * 0.16f;
                s.GetComponent<Renderer>().material = Unlit(ColorFor(n.status));
            }
    }

    void Ring(float a, bool latitude, Material m)
    {
        var go = new GameObject("Ring");
        go.transform.SetParent(pivot, false);
        var lr = go.AddComponent<LineRenderer>();
        lr.useWorldSpace = false; lr.loop = true; lr.widthMultiplier = 0.012f; lr.material = m;
        const int seg = 64; lr.positionCount = seg;
        var pts = new List<Vector3>();
        for (int i = 0; i < seg; i++)
        {
            float t = Mathf.PI * 2f * i / seg, r = 2.2f;
            pts.Add(latitude
                ? new Vector3(r * Mathf.Cos(a) * Mathf.Cos(t), r * Mathf.Sin(a), r * Mathf.Cos(a) * Mathf.Sin(t))
                : new Vector3(r * Mathf.Cos(t) * Mathf.Cos(a), r * Mathf.Sin(t), r * Mathf.Cos(t) * Mathf.Sin(a)));
        }
        lr.SetPositions(pts.ToArray());
    }

    void Update()
    {
        if (pivot != null) pivot.Rotate(0f, 12f * Time.deltaTime, 0f);
    }
}
`]; }
}

export async function exportZip() {
  if (!window.JSZip) throw new Error('zip library missing');
  const z = new JSZip(), root = z.folder('inhindsight-data');
  root.file('README.md', `# My InHindsight data\n\nExported ${dayKey()}.\n\n- sops/ current SOPs, with history/\n- skills/ SKILL.md files, with forged/ scripts\n- reflections/ one markdown file per debrief (already scrubbed)\n- reviews/ nightly and weekly reports\n- memory.md, .mcp.json\n- kits/ Blender, Godot 4 and Unity 6 globe builders\n- backup.json full backup without your API key\n\nCheck nothing sensitive slipped past the scrubber before pushing this anywhere public.\n`);
  root.file('memory.md', '# Memory\n\n' + st.memory.map(m => '- ' + m.text).join('\n') + '\n');
  root.file('.mcp.json', mcpJSON()); root.file('backup.json', backupJSON());
  items('sop').forEach(s => { const sl = slug(s.title); root.file(`sops/${sl}.md`, s.versions.at(-1)?.md || ''); s.versions.forEach(v => root.file(`sops/history/${sl}/v${v.v}.md`, v.md)); });
  items('skill').forEach(k => { const sl = slug(k.name); root.file(`skills/${sl}/SKILL.md`, k.md); (k.forged || []).forEach(f => root.file(`skills/${sl}/forged/${f.filename}`, f.code)); });
  refls().forEach(r => root.file(`reflections/${dayKey(r.created)}-${slug(r.title)}-${r.id.slice(-5)}.md`, reflMd(r)));
  items('review').forEach(v => root.file(`reviews/${dayKey(v.created)}-${v.type}-${v.id.slice(-5)}.md`, v.md));
  ['blender', 'godot', 'unity', 'json'].forEach(k => { const [n, c] = kit(k); root.file('kits/' + n, c); });
  return z.generateAsync({ type: 'blob' });
}

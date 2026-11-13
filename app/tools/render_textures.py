# Renders Hive's texture tiles with Blender (run: blender -b -P tools/render_textures.py).
# Every tile is a greyscale map, so each folder's own colour still decides the hue:
#   marble-N.png  white = vein (used as a mask, painted in the folder's vein colour)
#   walnut-N.png  white = dark grain (mask)
#   metal-N.png   brushed streaks around mid-grey (overlay blend)
#   bevel.png     a lit, bevelled hexagon around mid-grey (overlay blend: gives the tile real depth)
# Tiles match the hexagon's box: width 2R, height sqrt(3)R (flat-top), 512 x 443 px.
import bpy, math, os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'textures')
os.makedirs(OUT, exist_ok=True)
W, H = 512, 443
VARIANTS = 4

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA'):
            try:
                prefs.compute_device_type = kind; prefs.get_devices()
                if any(d.type == kind for d in prefs.devices):
                    for d in prefs.devices: d.use = d.type == kind
                    sc.cycles.device = 'GPU'; break
            except Exception: pass
    except Exception: pass
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'BW'; sc.render.image_settings.compression = 90
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.0; cam.location = (0, 0, 5)
    world = bpy.data.worlds.new('w'); sc.world = world; world.color = (0, 0, 0)
    return sc

def emission_plane(build):
    """A 2x2 plane whose emission comes from build(nodes, links, coord) -> socket; rendered flat (no lighting)."""
    me = bpy.data.meshes.new('p'); ob = bpy.data.objects.new('p', me); bpy.context.scene.collection.objects.link(ob)
    s = 1.2; me.from_pydata([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [], [(0, 1, 2, 3)])
    mat = bpy.data.materials.new('m'); mat.use_nodes = True; nt = mat.node_tree; N, L = nt.nodes, nt.links
    for n in list(N): N.remove(n)
    out = N.new('ShaderNodeOutputMaterial'); em = N.new('ShaderNodeEmission'); tc = N.new('ShaderNodeTexCoord')
    L.new(build(N, L, tc.outputs['Object']), em.inputs['Color']); L.new(em.outputs[0], out.inputs[0])
    ob.data.materials.append(mat)

def mapping(N, L, vec, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    m = N.new('ShaderNodeMapping'); L.new(vec, m.inputs['Vector'])
    m.inputs['Location'].default_value = loc; m.inputs['Rotation'].default_value = rot; m.inputs['Scale'].default_value = scale
    return m.outputs[0]

def ramp(N, L, fac, stops):
    r = N.new('ShaderNodeValToRGB'); cr = r.color_ramp
    while len(cr.elements) > 1: cr.elements.remove(cr.elements[-1])
    cr.elements[0].position, cr.elements[0].color = stops[0][0], (stops[0][1],) * 3 + (1,)
    for p, v in stops[1:]: e = cr.elements.new(p); e.color = (v,) * 3 + (1,)
    L.new(fac, r.inputs['Fac']); return r.outputs['Color']

def math_node(N, L, op, a, b):
    m = N.new('ShaderNodeMath'); m.operation = op
    L.new(a, m.inputs[0]) if not isinstance(a, float) else m.inputs[0].__setattr__('default_value', a)
    L.new(b, m.inputs[1]) if not isinstance(b, float) else m.inputs[1].__setattr__('default_value', b)
    return m.outputs[0]

def wave(N, L, vec, scale, dist, detail, dscale, kind='BANDS', direction='X'):
    w = N.new('ShaderNodeTexWave'); w.wave_type = kind
    try: w.bands_direction = direction
    except Exception: pass
    w.inputs['Scale'].default_value = scale; w.inputs['Distortion'].default_value = dist
    w.inputs['Detail'].default_value = detail; w.inputs['Detail Scale'].default_value = dscale
    L.new(vec, w.inputs['Vector']); return w.outputs['Fac']

def noise(N, L, vec, scale, detail, rough=.55):
    n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail
    n.inputs['Roughness'].default_value = rough; L.new(vec, n.inputs['Vector']); return n.outputs['Fac']

def render(name):
    bpy.context.scene.render.filepath = os.path.join(OUT, name); bpy.ops.render.render(write_still=True); print('wrote', name)

# ---------- marble veins ----------
for v in range(VARIANTS):
    sc = reset(); sc.cycles.samples = 16
    def marble(N, L, co, v=v):
        a = mapping(N, L, co, loc=(v * 3.1, v * 1.7, v * 0.9), rot=(0, 0, 0.35 + v * 0.5))
        main = ramp(N, L, wave(N, L, a, 0.7, 7 + v, 6, 1.4), [(0, 1), (0.03, 0.5), (0.075, 0)])           # bold veins
        b = mapping(N, L, co, loc=(v * 5.3, 2.2, 0), rot=(0, 0, 1.2 + v * 0.4), scale=(1.6, 1.6, 1.6))
        fine = ramp(N, L, wave(N, L, b, 1.1, 9, 5, 1.8), [(0, 0.38), (0.012, 0.12), (0.025, 0)])           # hairline veins
        cloud = ramp(N, L, noise(N, L, mapping(N, L, co, loc=(v, v, v)), 1.1, 4), [(0.5, 0), (0.75, 0.07)]) # soft clouding
        return math_node(N, L, 'MAXIMUM', math_node(N, L, 'MAXIMUM', main, fine), cloud)
    emission_plane(marble); render(f'marble-{v}.png')

# ---------- walnut grain ----------
for v in range(VARIANTS):
    sc = reset(); sc.cycles.samples = 16
    def walnut(N, L, co, v=v):
        # cathedral grain: off-centre growth rings stretched along the board, plus fine pores running the same way
        a = mapping(N, L, co, loc=(-1.6 + v * 0.9, 0.4 * v, 0), rot=(0, 0, 0.06 * (v - 1.5)), scale=(1.0, 0.24, 1))
        rings = ramp(N, L, wave(N, L, a, 4.2, 1.6 + v * 0.3, 2, 0.9, kind='RINGS'), [(0, 0.7), (0.06, 0.3), (0.17, 0)])
        fibres = ramp(N, L, noise(N, L, mapping(N, L, co, loc=(v, 0, 0), scale=(1.2, 40, 1)), 3.2, 8, .6), [(0.42, 0), (0.68, 0.2)])
        knot = ramp(N, L, noise(N, L, mapping(N, L, co, loc=(v * 4, 1, 0), scale=(1, 3, 1)), 0.8, 2), [(0.62, 0), (0.85, 0.25)])
        return math_node(N, L, 'MINIMUM', math_node(N, L, 'ADD', math_node(N, L, 'MAXIMUM', rings, fibres), knot), 1.0)
    emission_plane(walnut); render(f'walnut-{v}.png')

# ---------- brushed metal ----------
for v in range(VARIANTS):
    sc = reset(); sc.cycles.samples = 16
    def metal(N, L, co, v=v):
        a = mapping(N, L, co, loc=(v * 7, v * 3, 0), rot=(0, 0, 0.03 * v), scale=(0.25, 90, 1))
        streak = ramp(N, L, noise(N, L, a, 4, 10, .7), [(0.25, 0.22), (0.75, 0.78)])
        sweep = ramp(N, L, noise(N, L, mapping(N, L, co, loc=(v * 2, 0, 0), scale=(0.6, 0.6, 1)), 1.1, 2), [(0.3, 0.44), (0.7, 0.56)])
        return math_node(N, L, 'ADD', math_node(N, L, 'MULTIPLY', streak, 0.7), math_node(N, L, 'MULTIPLY', sweep, 0.3))
    emission_plane(metal); render(f'metal-{v}.png')

# ---------- bevelled hexagon, lit from the top left ----------
sc = reset(); sc.cycles.samples = 96
try: sc.cycles.use_denoising = True
except Exception: pass
sc.world.color = (0.18, 0.18, 0.18)
r = 1.0; verts = [(r * math.cos(k * math.pi / 3), r * math.sin(k * math.pi / 3), z) for z in (-0.3, 0.0) for k in range(6)]
faces = [tuple(range(6))[::-1], tuple(range(6, 12))] + [(k, (k + 1) % 6, (k + 1) % 6 + 6, k + 6) for k in range(6)]
me = bpy.data.meshes.new('hex'); me.from_pydata(verts, [], faces); ob = bpy.data.objects.new('hex', me); sc.collection.objects.link(ob)
bv = ob.modifiers.new('bevel', 'BEVEL'); bv.width = 0.13; bv.segments = 12; bv.profile = 0.62; bv.limit_method = 'ANGLE'
for p in me.polygons: p.use_smooth = True
mat = bpy.data.materials.new('grey'); mat.use_nodes = True; bsdf = mat.node_tree.nodes.get('Principled BSDF')
bsdf.inputs['Base Color'].default_value = (0.5, 0.5, 0.5, 1); bsdf.inputs['Roughness'].default_value = 0.45
ob.data.materials.append(mat)
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.data.energy = 2.6; sun.data.angle = math.radians(12); sun.rotation_euler = (math.radians(40), math.radians(-28), math.radians(-35))
sc.render.film_transparent = False
sc.render.filepath = os.path.join(OUT, 'bevel-raw.png'); bpy.ops.render.render(write_still=True)
# re-centre so the flat top reads exactly mid-grey (neutral in an overlay blend)
img = bpy.data.images.load(os.path.join(OUT, 'bevel-raw.png')); px = list(img.pixels); w, h = img.size
cxp, cyp = w // 2, h // 2; centre = px[(cyp * w + cxp) * 4]
k = 0.5 / max(centre, 1e-4)
for i in range(0, len(px), 4):
    val = min(1.0, px[i] * k); px[i] = px[i + 1] = px[i + 2] = val
img.pixels = px; img.filepath_raw = os.path.join(OUT, 'bevel.png'); img.file_format = 'PNG'; img.save()
os.remove(os.path.join(OUT, 'bevel-raw.png')); print('wrote bevel.png (centre was', round(centre, 3), ')')

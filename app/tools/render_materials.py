# Premium material tiles for Hive (run: blender -b --factory-startup -P tools/render_materials.py [-- name ...]).
# Each tile is a real 3D bevelled hexagon in a small studio (soft key light plus light strips that only show up in
# reflections), rendered top-down in greyscale. Hive tints it with the folder's colour (CSS "luminosity" blend), so the
# lighting, polish and reflections are real while every folder keeps its own colour:
#   m-marble-N  polished white marble     m-granite-N  polished speckled granite   m-walnut-N  lacquered walnut
#   m-chrome-N  mirror-polished metal (silver / gold / bronze by colour)            m-lava-N    crusted rock with molten cracks
import bpy, math, os, sys
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'textures')
os.makedirs(OUT, exist_ok=True)
W, H, VARIANTS = 512, 443, 4
ONLY = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

def scene_base(samples=96):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = samples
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
    try: sc.cycles.use_denoising = True
    except Exception: pass
    sc.render.resolution_x, sc.render.resolution_y = W, H
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'BW'; sc.render.image_settings.compression = 90
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.0; cam.location = (0, 0, 8)
    # world: dark studio with a bright band around the horizon (lights the bevels)
    world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True; wn = world.node_tree.nodes; wl = world.node_tree.links
    bg = wn.get('Background'); tc = wn.new('ShaderNodeTexCoord'); sep = wn.new('ShaderNodeSeparateXYZ'); rp = wn.new('ShaderNodeValToRGB')
    wl.new(tc.outputs['Generated'], sep.inputs[0]); wl.new(sep.outputs[2], rp.inputs[0])
    rp.color_ramp.elements[0].position = 0.45; rp.color_ramp.elements[0].color = (0.45, 0.45, 0.45, 1)
    rp.color_ramp.elements[1].position = 0.75; rp.color_ramp.elements[1].color = (0.05, 0.05, 0.05, 1)  # softer dark: metal reads as polished, not zebra
    wl.new(rp.outputs[0], bg.inputs['Color'])
    key = bpy.data.objects.new('key', bpy.data.lights.new('key', 'AREA')); sc.collection.objects.link(key)
    key.data.energy = 520; key.data.size = 5; key.location = (-3.5, 3.5, 6); key.rotation_euler = (math.radians(-35), math.radians(-35), 0)
    return sc

def strips(sc, angle, strength=8.0, count=3):
    """Long thin lights above the tile: invisible to the camera, but reflected by polished surfaces (studio streaks)."""
    for k in range(count):
        me = bpy.data.meshes.new('s'); ob = bpy.data.objects.new('s', me); sc.collection.objects.link(ob)
        wdt = [0.09, 0.22, 0.05][k % 3]; off = [-0.55, 0.25, 0.85][k % 3]
        me.from_pydata([(-4, off - wdt, 0), (4, off - wdt, 0), (4, off + wdt, 0), (-4, off + wdt, 0)], [], [(0, 1, 2, 3)])
        ob.location = (0, 0, 3); ob.rotation_euler = (0, 0, angle)
        mat = bpy.data.materials.new('e'); mat.use_nodes = True; nt = mat.node_tree; [nt.nodes.remove(n) for n in list(nt.nodes)]
        em = nt.nodes.new('ShaderNodeEmission'); out = nt.nodes.new('ShaderNodeOutputMaterial'); em.inputs['Strength'].default_value = strength * [1, .55, 1.4][k % 3]
        nt.links.new(em.outputs[0], out.inputs[0]); ob.data.materials.append(mat)
        try: ob.visible_camera = False; ob.visible_shadow = False
        except Exception: pass

def hex_tile(sc, mat, bevel=0.11):
    r = 1.0; verts = [(r * math.cos(k * math.pi / 3), r * math.sin(k * math.pi / 3), z) for z in (-0.25, 0.0) for k in range(6)]
    faces = [tuple(range(6))[::-1], tuple(range(6, 12))] + [(k, (k + 1) % 6, (k + 1) % 6 + 6, k + 6) for k in range(6)]
    me = bpy.data.meshes.new('hex'); me.from_pydata(verts, [], faces); ob = bpy.data.objects.new('hex', me); sc.collection.objects.link(ob)
    bv = ob.modifiers.new('bevel', 'BEVEL'); bv.width = bevel; bv.segments = 10; bv.profile = 0.6; bv.limit_method = 'ANGLE'
    for p in me.polygons: p.use_smooth = True
    ob.data.materials.append(mat); return ob

def new_mat(name):
    mat = bpy.data.materials.new(name); mat.use_nodes = True; nt = mat.node_tree; N, L = nt.nodes, nt.links
    bsdf = N.get('Principled BSDF'); co = N.new('ShaderNodeTexCoord').outputs['Object']; return mat, N, L, bsdf, co

def mp(N, L, vec, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    m = N.new('ShaderNodeMapping'); L.new(vec, m.inputs['Vector']); m.inputs['Location'].default_value = loc; m.inputs['Rotation'].default_value = rot; m.inputs['Scale'].default_value = scale; return m.outputs[0]
def noise(N, L, vec, scale, detail, rough=.55, dist=0.0):
    n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough
    try: n.inputs['Distortion'].default_value = dist
    except Exception: pass
    L.new(vec, n.inputs['Vector']); return n
def ramp(N, L, fac, stops):
    r = N.new('ShaderNodeValToRGB'); cr = r.color_ramp
    while len(cr.elements) > 1: cr.elements.remove(cr.elements[-1])
    cr.elements[0].position, cr.elements[0].color = stops[0][0], (stops[0][1],) * 3 + (1,)
    for p, v in stops[1:]: e = cr.elements.new(p); e.color = (v,) * 3 + (1,)
    L.new(fac, r.inputs['Fac']); return r.outputs['Color']
def mathn(N, L, op, a, b):
    m = N.new('ShaderNodeMath'); m.operation = op
    (L.new(a, m.inputs[0]) if not isinstance(a, float) else setattr(m.inputs[0], 'default_value', a))
    (L.new(b, m.inputs[1]) if not isinstance(b, float) else setattr(m.inputs[1], 'default_value', b)); return m.outputs[0]
def mixc(N, L, fac, a, b):
    m = N.new('ShaderNodeMix'); m.data_type = 'RGBA'; L.new(fac, m.inputs['Factor']); L.new(a, m.inputs[6]); L.new(b, m.inputs[7]); return m.outputs[2]
def wave(N, L, vec, scale, dist, detail, dscale, kind='BANDS'):
    w = N.new('ShaderNodeTexWave'); w.wave_type = kind; w.inputs['Scale'].default_value = scale; w.inputs['Distortion'].default_value = dist
    w.inputs['Detail'].default_value = detail; w.inputs['Detail Scale'].default_value = dscale; L.new(vec, w.inputs['Vector']); return w.outputs['Fac']
def bump(N, L, bsdf, h, strength, dist=0.02):
    b = N.new('ShaderNodeBump'); b.inputs['Strength'].default_value = strength; b.inputs['Distance'].default_value = dist; L.new(h, b.inputs['Height']); L.new(b.outputs['Normal'], bsdf.inputs['Normal'])
def setv(bsdf, name, v):
    try: bsdf.inputs[name].default_value = v
    except Exception: pass

def marble(N, L, bsdf, co, v):
    d = noise(N, L, mp(N, L, co, loc=(v * 3.7, v * 1.9, 0)), 1.6, 8, .6, 0)
    warp = N.new('ShaderNodeVectorMath'); warp.operation = 'MULTIPLY_ADD'; L.new(d.outputs['Color'], warp.inputs[0]); warp.inputs[1].default_value = (.55, .55, .55)
    L.new(mp(N, L, co, rot=(0, 0, .5 + v * .7)), warp.inputs[2])
    veins = ramp(N, L, wave(N, L, warp.outputs[0], .8, 7, 8, 1.2), [(0, .32), (.03, .6), (.1, .82), (.25, .86), (1, .88)])     # soft grey veins in white stone
    fine = ramp(N, L, wave(N, L, mp(N, L, warp.outputs[0], rot=(0, 0, 1.1), scale=(1.7, 1.7, 1.7)), 1.2, 9, 10, 2.4), [(0, .55), (.012, .9), (.03, 1)])
    cloud = ramp(N, L, noise(N, L, mp(N, L, co, loc=(v, v, 0)), 1.6, 8).outputs['Fac'], [(.25, .8), (.75, 1.0)])
    tone = mathn(N, L, 'MULTIPLY', mathn(N, L, 'MULTIPLY', veins, fine), cloud)
    comb = N.new('ShaderNodeCombineColor'); [L.new(tone, comb.inputs[i]) for i in range(3)]
    L.new(comb.outputs[0], bsdf.inputs['Base Color']); setv(bsdf, 'Roughness', .09); setv(bsdf, 'Coat Weight', .6); setv(bsdf, 'Coat Roughness', .03)
def granite(N, L, bsdf, co, v):
    vor = N.new('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = 70; L.new(mp(N, L, co, loc=(v * 2, v, 0)), vor.inputs['Vector'])
    big = N.new('ShaderNodeTexVoronoi'); big.inputs['Scale'].default_value = 22; L.new(mp(N, L, co, loc=(v * 5, 2, 0)), big.inputs['Vector'])
    small_c = ramp(N, L, vor.outputs['Color'], [(0, .1), (.3, .3), (.6, .45), (.85, .6), (1, .85)])
    big_c = ramp(N, L, big.outputs['Color'], [(0, .08), (.12, .08), (.13, .5), (.8, .5), (.81, .9), (1, .9)])          # occasional large dark / pale crystals
    crystals = mathn(N, L, 'MULTIPLY', mathn(N, L, 'ADD', small_c, mathn(N, L, 'MULTIPLY', big_c, 1.0)), .55)
    fine = ramp(N, L, noise(N, L, co, 140, 4).outputs['Fac'], [(.35, .8), (.65, 1.0)])
    tone = mathn(N, L, 'MULTIPLY', crystals, fine); comb = N.new('ShaderNodeCombineColor'); [L.new(tone, comb.inputs[i]) for i in range(3)]
    L.new(comb.outputs[0], bsdf.inputs['Base Color']); setv(bsdf, 'Roughness', .12); setv(bsdf, 'Coat Weight', .5); setv(bsdf, 'Coat Roughness', .04)
def walnut(N, L, bsdf, co, v):
    # flowing cathedral grain (smooth rings), strong fibres running along the board, and broad light/dark figure
    a = mp(N, L, co, loc=(.35 * (v - 1.5), 1.25 + .25 * v, 0), rot=(0, 0, .05 * (v - 1.5)), scale=(.5, 1, 1))   # ring centre far below: nested arches
    w = N.new('ShaderNodeTexWave'); w.wave_type = 'RINGS'; w.wave_profile = 'SAW'; w.inputs['Scale'].default_value = 2.4
    w.inputs['Distortion'].default_value = 1.3; w.inputs['Detail'].default_value = 3; w.inputs['Detail Scale'].default_value = .7; L.new(a, w.inputs['Vector'])
    rings = ramp(N, L, w.outputs['Fac'], [(0, 1.0), (.55, .9), (.85, .6), (.95, .42), (1, .75)])          # light earlywood fading into a dark latewood line
    fibres = ramp(N, L, noise(N, L, mp(N, L, co, loc=(v, 0, 0), scale=(1.4, 90, 1)), 3, 8, .65).outputs['Fac'], [(.3, .62), (.7, 1.0)])
    figure = ramp(N, L, noise(N, L, mp(N, L, co, loc=(v * 3, 1, 0), scale=(.7, 7, 1)), 2, 4).outputs['Fac'], [(.3, .7), (.7, 1.05)])
    tone = mathn(N, L, 'MULTIPLY', mathn(N, L, 'MULTIPLY', mathn(N, L, 'MULTIPLY', rings, fibres), figure), .34)
    comb = N.new('ShaderNodeCombineColor'); [L.new(tone, comb.inputs[i]) for i in range(3)]
    L.new(comb.outputs[0], bsdf.inputs['Base Color']); setv(bsdf, 'Roughness', .38); setv(bsdf, 'Coat Weight', .45); setv(bsdf, 'Coat Roughness', .1)
    bump(N, L, bsdf, fibres, .1)
def chrome(N, L, bsdf, co, v):
    bsdf.inputs['Base Color'].default_value = (.92, .92, .92, 1); setv(bsdf, 'Metallic', 1.0); setv(bsdf, 'Roughness', .1) # polished, with clear dark reflections
def lava(N, L, bsdf, co, v):
    nz = noise(N, L, mp(N, L, co, loc=(v * 2.7, v * 1.3, 0)), 3.0, 6)
    warp = N.new('ShaderNodeVectorMath'); warp.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Color'], warp.inputs[0]); warp.inputs[1].default_value = (.2, .2, .2); L.new(mp(N, L, co, loc=(v * 5.1, v * 3.3, 0)), warp.inputs[2])
    vor = N.new('ShaderNodeTexVoronoi'); vor.feature = 'DISTANCE_TO_EDGE'; vor.inputs['Scale'].default_value = 2.1; L.new(warp.outputs[0], vor.inputs['Vector'])
    crack = ramp(N, L, vor.outputs['Distance'], [(0, 1), (.01, .7), (.025, .15), (.045, 0)])
    heat = ramp(N, L, noise(N, L, mp(N, L, co, loc=(v * 3, 0, 0)), 1.2, 3).outputs['Fac'], [(.3, .35), (.72, 1)])
    glow = mathn(N, L, 'MULTIPLY', crack, heat)
    crust = noise(N, L, co, 9, 10, .7).outputs['Fac']
    rock = ramp(N, L, crust, [(.3, .005), (.5, .02), (.7, .045)]); comb = N.new('ShaderNodeCombineColor'); [L.new(rock, comb.inputs[i]) for i in range(3)]
    L.new(comb.outputs[0], bsdf.inputs['Base Color']); setv(bsdf, 'Roughness', .9)
    setv(bsdf, 'Emission Color', (1, 1, 1, 1)); ems = mathn(N, L, 'MULTIPLY', glow, 6.0); L.new(ems, bsdf.inputs['Emission Strength'])
    height = mathn(N, L, 'ADD', mathn(N, L, 'MULTIPLY', ramp(N, L, vor.outputs['Distance'], [(0, 0), (.05, 1)]), .7), mathn(N, L, 'MULTIPLY', crust, .3))
    bump(N, L, bsdf, height, .8, .03)

MATS = {'marble': (marble, 1.0, 0), 'granite': (granite, 1.0, 0), 'walnut': (walnut, .8, 0), 'chrome': (chrome, 1.1, 1), 'lava': (lava, .25, 0)}
for name, (build, strip_k, extra) in MATS.items():
    if ONLY and name not in ONLY: continue
    for v in range(VARIANTS):
        sc = scene_base(128 if name == 'chrome' else 96)
        strips(sc, math.radians(-28 + v * 23 + (12 if name == 'chrome' else 0)), 8.0 * strip_k, 4 if extra else 3)
        mat, N, L, bsdf, co = new_mat(name); build(N, L, bsdf, co, v); hex_tile(sc, mat)
        sc.render.filepath = os.path.join(OUT, f'm-{name}-{v}.png'); bpy.ops.render.render(write_still=True); print('wrote', f'm-{name}-{v}.png')

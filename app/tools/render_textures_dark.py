# Renders the premium dark-style tiles (run: blender -b --factory-startup -P tools/render_textures_dark.py).
# Shares the helpers in render_textures.py. Greyscale maps, so the folder's own colour still sets the hue:
#   ember-crack-N.png  white = molten crack (with a soft halo), used as a glow mask in the folder's colour
#   ember-rock-N.png   lit, bumpy basalt around mid-grey (overlay over a near-black fill)
#   grain.png          fine sandblasted grain around mid-grey (overlay), for Graphite
import os
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'render_textures.py'), encoding='utf-8').read()
exec(src.split('# ---------- marble veins')[0])  # helpers only: reset, emission_plane, mapping, ramp, math_node, noise, render ...

def voronoi_edge(N, L, vec, scale, rand=1.0):
    v = N.new('ShaderNodeTexVoronoi'); v.feature = 'DISTANCE_TO_EDGE'; v.inputs['Scale'].default_value = scale
    try: v.inputs['Randomness'].default_value = rand
    except Exception: pass
    L.new(vec, v.inputs['Vector']); return v.outputs['Distance']

def warped(N, L, co, v, amt=0.18):  # wobble the cells so cracks aren't straight lines
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 3.0; nz.inputs['Detail'].default_value = 6
    L.new(mapping(N, L, co, loc=(v * 2.7, v * 1.3, 0)), nz.inputs['Vector'])
    mix = N.new('ShaderNodeVectorMath'); mix.operation = 'MULTIPLY_ADD'
    L.new(nz.outputs['Color'], mix.inputs[0]); mix.inputs[1].default_value = (amt, amt, amt); L.new(mapping(N, L, co, loc=(v * 5.1, v * 3.3, 0)), mix.inputs[2])
    return mix.outputs[0]

for v in range(VARIANTS):
    sc = reset(); sc.cycles.samples = 16
    def crack(N, L, co, v=v):
        w = warped(N, L, co, v)
        big = ramp(N, L, voronoi_edge(N, L, w, 1.6), [(0, 1), (0.012, 0.85), (0.035, 0.3), (0.085, 0)])          # a few wide fissures with a glow
        small = ramp(N, L, voronoi_edge(N, L, w, 4.2), [(0, 0.35), (0.006, 0.12), (0.016, 0)])                 # faint hairlines
        heat = ramp(N, L, noise(N, L, mapping(N, L, co, loc=(v * 3, 0, 0)), 1.1, 3), [(0.3, 0.25), (0.72, 1)])  # some areas hotter
        return math_node(N, L, 'MULTIPLY', math_node(N, L, 'MAXIMUM', big, small), heat)
    emission_plane(crack); render(f'ember-crack-{v}.png')

# lit basalt: bumpy plane, low raking light; recentred so the average reads mid-grey
import bpy, math
for v in range(VARIANTS):
    sc = reset(); sc.cycles.samples = 48
    try: sc.cycles.use_denoising = True
    except Exception: pass
    sc.world.color = (0.2, 0.2, 0.2)
    me = bpy.data.meshes.new('p'); ob = bpy.data.objects.new('p', me); sc.collection.objects.link(ob)
    s = 1.2; me.from_pydata([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [], [(0, 1, 2, 3)])
    mat = bpy.data.materials.new('rock'); mat.use_nodes = True; nt = mat.node_tree; N, L = nt.nodes, nt.links; bsdf = N.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (0.5, 0.5, 0.5, 1); bsdf.inputs['Roughness'].default_value = 0.8
    tc = N.new('ShaderNodeTexCoord'); co = tc.outputs['Object']
    w = warped(N, L, co, v)
    cracks = ramp(N, L, voronoi_edge(N, L, w, 1.6), [(0, 0), (0.035, 1)])                                       # fissures sit lower
    grit = noise(N, L, mapping(N, L, co, loc=(v, v, 0)), 14, 10, .65)
    height = math_node(N, L, 'ADD', math_node(N, L, 'MULTIPLY', cracks, 0.7), math_node(N, L, 'MULTIPLY', grit, 0.3))
    bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.9; bump.inputs['Distance'].default_value = 0.04
    L.new(height, bump.inputs['Height']); L.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    ob.data.materials.append(mat)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
    sun.data.energy = 3.0; sun.rotation_euler = (math.radians(58), math.radians(-20), math.radians(-35))
    raw = os.path.join(OUT, f'ember-rock-raw.png'); sc.render.filepath = raw; bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(raw); px = list(img.pixels); vals = px[0::4]; mean = sum(vals) / len(vals); k = 0.5 / max(mean, 1e-4)
    for i in range(0, len(px), 4): val = min(1.0, px[i] * k); px[i] = px[i + 1] = px[i + 2] = val
    img.pixels = px; img.filepath_raw = os.path.join(OUT, f'ember-rock-{v}.png'); img.file_format = 'PNG'; img.save(); os.remove(raw); print('wrote', f'ember-rock-{v}.png')

# spun metal for Graphite: fine concentric brushing plus the two-lobed sheen spun metal shows under a light
sc = reset(); sc.cycles.samples = 32
def spun(N, L, co):
    sep = N.new('ShaderNodeSeparateXYZ'); L.new(co, sep.inputs[0])
    r = math_node(N, L, 'SQRT', math_node(N, L, 'ADD', math_node(N, L, 'MULTIPLY', sep.outputs[0], sep.outputs[0]), math_node(N, L, 'MULTIPLY', sep.outputs[1], sep.outputs[1])), 0.0)
    comb = N.new('ShaderNodeCombineXYZ'); L.new(r, comb.inputs[0]); comb.inputs[1].default_value = 0.37
    rings = ramp(N, L, noise(N, L, comb.outputs[0], 90, 4, .6), [(0.3, 0.38), (0.7, 0.62)])
    ang = math_node(N, L, 'ARCTAN2', sep.outputs[1], sep.outputs[0])
    lobes = math_node(N, L, 'COSINE', math_node(N, L, 'MULTIPLY', ang, 2.0), 0.0)                 # bright at two opposite angles
    sheen = math_node(N, L, 'ADD', math_node(N, L, 'MULTIPLY', lobes, 0.14), 0.5)
    return math_node(N, L, 'ADD', math_node(N, L, 'MULTIPLY', rings, 0.5), math_node(N, L, 'MULTIPLY', sheen, 0.5))
emission_plane(spun); render('spun.png')

#!/usr/bin/env python3
"""Render every Flight Check scene asset. See README.md.
  python3 tools/blender/render.py --all [--preview]
  python3 tools/blender/render.py --only wx-bg-dock3-dark,ac-m4td-light [--preview]"""
import sys, os, math, random, json, argparse, tempfile
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
OUT = os.path.normpath(os.path.join(HERE, "../../assets/scenes"))
import bpy, numpy as np
from mathutils import Vector, noise
from PIL import Image, ImageFilter
import models as m
from models import PI, M, box, cyl, lathe, tube, bend, mesh, ibeam, rail, lampost, grating, vessel_h, column, tank, empty

W, H = 1600, 900
AC = ["m4td", "m3td", "m400", "m300", "mavic3", "elios3"]; LD = ["struct", "terrain", "tank", "line"]; WX = ["dock3", "dock2", "field"]
NAMES = [f"{a}-{t}" for t in ("dark", "light") for a in ["wx-bg-" + d for d in WX] + ["ac-" + a for a in AC] + ["ld-bg-" + l for l in LD] + ["ld-m400l3"]]
AC_W = dict(m4td=.52, m3td=.49, m400=.52, m300=.51, mavic3=.48, elios3=.29)     # on-screen width, fraction of frame
AC_AT = (.645, .335)                                                               # on-screen centre
SPRITE_W = .37; V_LO, V_HI = .43, .315                                             # LiDAR sprite width; lens height on screen for lowest / highest setting
S = dict(struct=1., terrain=1., tank=1.12, line=.90)

# ---------- scene set-up ----------
def reset(preview):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; r = sc.render
    r.engine = "CYCLES"; c = sc.cycles; c.samples = 20 if preview else 26; c.use_denoising = True; c.denoiser = "OPENIMAGEDENOISE"; c.adaptive_threshold = .03 if preview else .04
    c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 4; c.transparent_max_bounces = 24; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 4; c.seed = 7
    r.resolution_x, r.resolution_y = W, H; r.resolution_percentage = 50 if preview else 100
    r.image_settings.file_format = "PNG"; r.image_settings.color_mode = "RGBA"; r.film_transparent = False; c.film_exposure = 1
    sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"; return sc

def world(sc, theme, seed=0.):
    """Procedural dusk or overcast sky, also the main fill light."""
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; nt = w.node_tree; N = nt.nodes; L = nt.links; bg = N["Background"]
    tc = N.new("ShaderNodeTexCoord"); sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Generated"], sep.inputs[0])
    def ramp(src, stops):
        r = N.new("ShaderNodeValToRGB"); e = r.color_ramp.elements
        while len(e) < len(stops): e.new(.5)
        for q, (p, c) in zip(e, stops): q.position = p; q.color = (*c, 1)
        L.new(src, r.inputs[0]); return r.outputs[0]
    mp = N.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1.1, 1.1, 6.5); mp.inputs["Location"].default_value = (seed, 1.7, .2); L.new(tc.outputs["Generated"], mp.inputs[0])
    n = N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 1.9; n.inputs["Detail"].default_value = 8; n.inputs["Roughness"].default_value = .55; n.inputs["Distortion"].default_value = .35; L.new(mp.outputs[0], n.inputs["Vector"])
    if theme == "dark":
        g = ramp(sep.outputs[2], [(0, (.095, .070, .066)), (.035, (.070, .064, .078)), (.12, (.026, .037, .062)), (.34, (.009, .016, .032)), (1, (.004, .008, .018))])
        k = ramp(n.outputs[0], [(.40, (0, 0, 0)), (.72, (1, 1, 1))]); cl = ramp(sep.outputs[2], [(0, (.12, .082, .072)), (.15, (.052, .058, .080)), (.6, (.018, .026, .045))]); amt = .75
    else:
        g = ramp(sep.outputs[2], [(0, (.62, .69, .77)), (.08, (.47, .58, .71)), (.35, (.25, .39, .58)), (1, (.13, .25, .45))])
        k = ramp(n.outputs[0], [(.34, (0, 0, 0)), (.66, (1, 1, 1))]); cl = ramp(sep.outputs[2], [(0, (.72, .76, .81)), (.3, (.72, .76, .81)), (1, (.60, .66, .74))]); amt = .82
    mx = N.new("ShaderNodeMix"); mx.data_type = "RGBA"; mu = N.new("ShaderNodeMath"); mu.operation = "MULTIPLY"; mu.inputs[1].default_value = amt; L.new(k, mu.inputs[0]); L.new(mu.outputs[0], mx.inputs[0]); L.new(g, mx.inputs[6]); L.new(cl, mx.inputs[7])
    L.new(mx.outputs[2], bg.inputs[0]); bg.inputs[1].default_value = 1.15 if theme == "dark" else .80

def area(loc, tgt, e, size, col=(1, 1, 1), size_y=None):
    l = bpy.data.lights.new("a", "AREA"); l.energy = e; l.size = size; l.color = col
    if size_y: l.shape = "RECTANGLE"; l.size_y = size_y
    o = bpy.data.objects.new("a", l); o.location = loc; o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); o.visible_camera = False; bpy.context.scene.collection.objects.link(o); return o

def point(loc, e, col=(1, .58, .26), r=.25):
    l = bpy.data.lights.new("p", "POINT"); l.energy = e; l.color = col; l.shadow_soft_size = r; o = bpy.data.objects.new("p", l); o.location = loc; o.visible_camera = False; bpy.context.scene.collection.objects.link(o)

def sun(e, d, ang, col=(1, 1, 1)):
    l = bpy.data.lights.new("s", "SUN"); l.energy = e; l.angle = math.radians(ang); l.color = col; o = bpy.data.objects.new("s", l); o.rotation_euler = Vector(d).to_track_quat("-Z", "Y").to_euler(); bpy.context.scene.collection.objects.link(o)

def camera(loc, yaw, lens, shift_y, clip=2000):
    """Level camera (verticals stay vertical); shift_y places the horizon."""
    c = bpy.data.cameras.new("c"); c.lens = lens; c.shift_y = shift_y; c.clip_end = clip; c.clip_start = .05; o = bpy.data.objects.new("c", c); o.location = loc; o.rotation_euler = (PI / 2, 0, yaw); sc = bpy.context.scene; sc.collection.objects.link(o); sc.camera = o; bpy.context.view_layer.update(); return o

def pmat(cam, w=W, h=H):
    """Row-major 3x4: world -> homogeneous (u, v, w), u and v in 0..1 with v down."""
    dg = bpy.context.evaluated_depsgraph_get(); q = cam.calc_matrix_camera(dg, x=w, y=h) @ cam.matrix_world.inverted(); a, b, _, d = [np.array(r) for r in q]
    return np.stack([(a + d) / 2, (d - b) / 2, d])
def proj(P3, X): q = P3 @ np.array([*X, 1.]); return q[0] / q[2], q[1] / q[2]

def haze(theme, D, amt=.9):
    """Distance haze baked into every material, matched to the sky at the horizon."""
    col = (.078, .064, .069) if theme == "dark" else (.60, .67, .75)
    for mt in bpy.data.materials:
        if not mt.node_tree: continue
        nt = mt.node_tree; N = nt.nodes; out = next((n for n in N if n.type == "OUTPUT_MATERIAL"), None); b = N.get("Principled BSDF")
        if not out or not b or b.inputs["Emission Strength"].default_value > 5: continue
        cd = N.new("ShaderNodeCameraData"); mu = N.new("ShaderNodeMath"); mu.operation = "MULTIPLY"; mu.inputs[1].default_value = -1 / D; nt.links.new(cd.outputs["View Distance"], mu.inputs[0])
        ex = N.new("ShaderNodeMath"); ex.operation = "EXPONENT"; nt.links.new(mu.outputs[0], ex.inputs[0]); inv = N.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1; nt.links.new(ex.outputs[0], inv.inputs[1])
        k = N.new("ShaderNodeMath"); k.operation = "MULTIPLY"; k.inputs[1].default_value = amt; nt.links.new(inv.outputs[0], k.inputs[0]); em = N.new("ShaderNodeEmission"); em.inputs[0].default_value = (*col, 1); mx = N.new("ShaderNodeMixShader")
        nt.links.new(k.outputs[0], mx.inputs[0]); nt.links.new(b.outputs[0], mx.inputs[1]); nt.links.new(em.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs[0])

def ground(mt, size=1400, z=0.): return mesh([(-size, -size, z), (size, -size, z), (size, size, z), (-size, size, z)], [(0, 1, 2, 3)], mt)

def finish(theme):
    bpy.context.scene.view_settings.exposure = 0. if theme == "dark" else .32
    for mt in bpy.data.materials:      # prop discs catch the rim light at night, read as dark streaks by day
        if mt.name.startswith("fc_blur"): mt.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.30, .33, .38, 1) if theme == "dark" else (.030, .033, .038, 1)
    for k in ("lamp", "lampw", "led_g", "led_r", "led_c"):
        mt = bpy.data.materials.get("fc_" + k)
        if mt: mt.cycles.emission_sampling = "NONE"; mt.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value *= {"dark": 1., "light": .10 if k == "lamp" else .55}[theme]

def shoot(sc, transparent=False):
    f = os.path.join(tempfile.gettempdir(), f"fc_{os.getpid()}.png"); sc.render.filepath = f; sc.render.film_transparent = transparent; bpy.ops.render.render(write_still=True); im = Image.open(f).convert("RGBA").copy(); os.remove(f); return im

def bloom(im, theme):
    if theme != "dark": return im
    a = np.asarray(im.convert("RGB")).astype("float32") / 255; hot = np.clip((a.max(2, keepdims=True) - .80) / .2, 0, 1) * a; h_ = Image.fromarray((hot * 255).astype("uint8")); k = im.width / 1600
    g = sum(np.asarray(h_.filter(ImageFilter.GaussianBlur(r * k))).astype("float32") / 255 * w for r, w in ((3, .55), (12, .6), (34, .6))); return Image.fromarray((np.clip(1 - (1 - a) * (1 - np.clip(g, 0, 1)), 0, 1) * 255).astype("uint8"))

def save(im, name, full_w, budget):
    """Full size and half size (-s) WebP, stepping quality down until the budget holds."""
    os.makedirs(OUT, exist_ok=True)
    for suf, w, lim in (("", full_w, budget), ("-s", full_w // 2, budget // 2)):
        r = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS) if im.width != w else im; p = os.path.join(OUT, f"{name}{suf}.webp")
        for q in (92, 88, 84, 80, 75, 70, 64, 58, 50):
            r.save(p, "WEBP", quality=q, method=6, alpha_quality=90)
            if os.path.getsize(p) <= lim * 1024: break

# ---------- weather ----------
def wx_cam(): return camera((0, -5.4, .98), 0, 46, .035)
def wx_lights(theme):
    if theme == "dark":
        area((-3.2, -4.6, 3.6), (-.2, 0, .8), 210, 2.4, (.86, .93, 1)); area((3.6, 2.6, 2.6), (.3, 0, 1), 420, 1.6, (.42, .70, 1), .9); area((-3.4, 2.4, 1.9), (-.4, 0, .9), 170, 1.2, (1, .66, .38)); area((2.6, -4.2, 1.2), (.8, 0, 1.2), 40, 1.6, (.75, .87, 1))
    else: sun(3.4, (.55, .75, -.95), 7, (1, .965, .91)); area((-3, -4.5, 3.4), (0, 0, .9), 120, 3.0)

def skyline(seed=3, near=95, far=230, lamps=True):
    rn = random.Random(seed)
    for i in range(15): x = rn.uniform(-95, 95); y = rn.uniform(near + 20, far); column((x, y, 0), rn.uniform(1.0, 2.2), rn.uniform(13, 30) * (y / 170), m=rn.choice(["pipew", "steel", "pipe"]), decks=rn.choice([3, 4, 5]), lamps=lamps, seed=i)
    for x, y, h in ((92, 225, 46), (23, 215, 52), (62, 200, 42)): lathe([(1.5, 0), (1.0, h), (.85, h), (1.2, 0)], (x, y, 0), "steel", n=28); lampost((x, y - 1.4, h - 1), m="led_r"); lampost((x + 1, y - 1, h * .6), m="led_r")
    for x, y, R, h in ((36, near + 25, 9, 9), (58, near + 32, 10, 10), (84, near + 40, 11, 9), (-70, near + 42, 10, 9), (12, near + 48, 7, 8)): tank((x, y, 0), R, h, stair=False, lamps=lamps)
    for k, y in enumerate((near, near + 34)):   # long pipe racks
        for x in range(-100, 101, 10):
            for q in (0, 5): ibeam((x, y + q, 0), (x, y + q, 8), .3)
            for z in (5, 7.8): ibeam((x, y, z), (x, y + 5, z), .28)
            if lamps and (x // 10 + k) % 2 == 0: lampost((x, y - .3, 6.4))
        for z in (5.3, 8.1):
            for q in range(4): tube([(-105, y + .7 + q * 1.2, z), (105, y + .7 + q * 1.2, z)], .16 + .1 * ((q + k) % 3), rn.choice(["pipe", "pipew", "pipe"]))
    for i in range(9): x = rn.uniform(-90, 90); vessel_h((x, near + rn.uniform(8, 60), 3.4), rn.uniform(1.2, 1.9), rn.uniform(7, 13), axis=rn.uniform(-.3, .3))

def fence(y, x0=-60, x1=60):
    for x in np.arange(x0, x1 + .1, 3): tube([(x, y, 0), (x, y, 2.2)], .035, "steel", n=6)
    for z in (.1, 1.1, 2.15): tube([(x0, y, z), (x1, y, z)], .022, "steel", n=6)

def wx_bg(kind, theme, prev):
    sc = reset(prev); world(sc, theme, .6); cam = wx_cam(); wx_lights(theme); ground("grass"); skyline(); fence(46)
    mesh([(-80, 20, .02), (80, 20, .02), (80, 30, .02), (-80, 30, .02)], [(0, 1, 2, 3)], "asphalt")
    rn = random.Random(5); T = []   # dry grass tufts around the pad
    for i in range(42000):
        a = rn.uniform(-3.6, 3.6); y = rn.uniform(-3.0, 7) ; h = rn.uniform(.025, .10) * (1.6 if y > 2.2 else 1)
        if (kind != "field" and abs(a + .62) < 1.34 and abs(y - .1) < 1.24) or (kind == "field" and abs(a) < 1.9 and abs(y - .1) < 1.5): continue
        t = rn.uniform(0, 2 * PI); d = .0035 * rn.uniform(.6, 1.6); b = len(T); lx, ly = rn.uniform(-.04, .04), rn.uniform(-.04, .04); T += [(a - d * math.cos(t), y - d * math.sin(t), 0), (a + d * math.cos(t), y + d * math.sin(t), 0), (a + lx, y + ly, h)]
    mesh(T, [(i, i + 1, i + 2) for i in range(0, len(T), 3)], m.mat("fc_blade", col=(.15, .125, .06), rough=.9, var=.45, vscale=2), smooth=0)
    if kind == "field":
        box((3.6, 2.8, .10), (0, .1, .03), "concpad", bevel=.018); lathe([(1.02, 0), (1.02, .003), (.94, .003), (.94, 0)], (0, .1, .081), "shell_lt", n=128)
        for a, b in (((.09, .74, .003), (-.22, .1, .083)), ((.09, .74, .003), (.22, .1, .083)), ((.44, .09, .003), (0, .1, .083))): box(a, b, "shell_lt", bevel=.001)
        for x in (-1.6, 1.6):
            for y in (-1.1, 1.3): cyl(.045, .09, (x, y, .12), "graph", bevel=.008); lathe([(.035, 0), (.035, .03), (.02, .045), (.0001, .05)], (x, y, .165), "led_c", n=24)
    else:
        box((2.5, 2.3, .10), (-.62, .1, .03), "concpad", bevel=.018); g = getattr(m, kind)(); g.location = (-.80, .10, .08); g.rotation_euler = (0, 0, math.radians(24)); g.scale = (1.06,) * 3 if kind == "dock3" else (1.16,) * 3
        tube(bend([(-.75, .55, .3), (-.75, .95, .3), (-.75, .95, .10), (.10, 1.10, .10), (.10, 1.3, .02)], .06), .018, "rubber")
    cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 5.2; cam.data.dof.aperture_fstop = 1.5
    if theme == "dark":
        rn = random.Random(1)
        for i in range(14): point((rn.uniform(-80, 80), rn.uniform(92, 170), rn.uniform(4, 14)), 5200, r=.6)
        point((-9, 38, 4.5), 700)
    finish(theme); haze(theme, 300 if theme == "dark" else 1500); save(bloom(shoot(sc), theme), f"wx-bg-{kind}-{theme}", 1600, 170)

def place(g, P3, tgt_w, at, y=0.):
    """Scale and position an aircraft so its projected silhouette has the wanted width and centre."""
    g.location = (.55, y, 1.45); dg = bpy.context.evaluated_depsgraph_get
    def ext():
        bpy.context.view_layer.update(); d = dg(); q = []
        for o in g.children_recursive:
            if o.type == "MESH" and o.dimensions.length > 0: e = o.evaluated_get(d); q += [proj(P3, e.matrix_world @ Vector(c)) for c in e.bound_box]
        q = np.array(q); return q.min(0), q.max(0)
    for _ in range(5):
        a, b = ext(); k = tgt_w / (b[0] - a[0]); g.scale = tuple(s * k for s in g.scale); a, b = ext(); c = (a + b) / 2; g.location.x += (at[0] - c[0]) * 4.2; g.location.z -= (at[1] - c[1]) * 4.2 * .5625

def ac(kind, theme, prev):
    sc = reset(prev); world(sc, theme, .6); cam = wx_cam(); wx_lights(theme); g = m.AIRCRAFT[kind](); from mathutils import Matrix; g.rotation_euler = (Matrix.Rotation(math.radians(-3), 3, 'Y') @ Matrix.Rotation(math.radians(17), 3, 'X') @ Matrix.Rotation(math.radians(-32), 3, 'Z')).to_euler(); place(g, pmat(cam), AC_W[kind], AC_AT)
    b = mesh([(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)], [(0, 1, 2, 3)], "concpad"); b.visible_camera = False; b.visible_shadow = False   # ground bounce
    finish(theme); im = shoot(sc, True); bb = im.getchannel("A").point(lambda v: 255 if v > 6 else 0).getbbox(); p = 3; bb = (max(0, bb[0] - p), max(0, bb[1] - p), min(im.width, bb[2] + p), min(im.height, bb[3] + p))
    meta("wx", kind, dict(x=bb[0] / im.width, y=bb[1] / im.height, w=(bb[2] - bb[0]) / im.width, h=(bb[3] - bb[1]) / im.height)); im = im.crop(bb); save(im, f"ac-{kind}-{theme}", im.width * (2 if prev else 1), 110)

# ---------- LiDAR ----------
YAW = math.radians(-24)
def ld_cam(k):
    s = S[k]; d = 97 * s; return camera((-math.sin(-YAW) * d, -math.cos(YAW) * d, 19 * s), YAW, 45, -.045)

def plant_far(lamps=True, y0=58):
    rn = random.Random(11)
    for i in range(12): x = rn.uniform(-40, 130); y = rn.uniform(y0, y0 + 90); column((x, y, 0), rn.uniform(1.1, 2.1), rn.uniform(14, 25), m=rn.choice(["pipew", "steel", "pipe"]), decks=4, lamps=lamps, seed=40 + i)
    for x, y, R, h in ((80, y0 + 12, 9, 9), (104, y0 + 26, 10, 10), (-22, y0 + 44, 8, 9), (56, y0 + 60, 9, 9)): tank((x, y, 0), R, h, stair=False, lamps=lamps)
    for x in range(-60, 171, 9):
        for q in (0, 5): ibeam((x, y0 + 30 + q, 0), (x, y0 + 30 + q, 7), .3)
    for z in (5, 7):
        for q in range(4): tube([(-70, y0 + 30.7 + q * 1.2, z), (175, y0 + 30.7 + q * 1.2, z)], .16 + .09 * (q % 3), "pipe" if q % 2 else "pipew")

def build_struct():
    ground("gravel"); mesh([(-60, -9, .03), (60, -9, .03), (60, 10, .03), (-60, 10, .03)], [(0, 1, 2, 3)], "conc"); mesh([(-400, -26, .02), (400, -26, .02), (400, -17, .02), (-400, -17, .02)], [(0, 1, 2, 3)], "asphalt")
    for x in range(-60, 60, 6): box((.05, 19, .02), (x, .5, .035), "seam", bevel=0)
    X = [-27 + 6 * i for i in range(10)]; Y = (-3.4, 3.4); Z = (3.6, 5.9, 8.0)
    for x in X:
        for y in Y: box((1.1, 1.1, .7), (x, y, .35), "conc", bevel=.05); ibeam((x, y, .7), (x, y, Z[2]), .40); box((.7, .7, .05), (x, y, .73), "steel", bevel=.01)
        for z in Z: ibeam((x, Y[0], z), (x, Y[1], z), .36)
    for y in Y:
        for z in Z: ibeam((X[0], y, z), (X[-1], y, z), .30)
        for i in (0, 4, 8): a, b = X[i], X[i + 1]; ibeam((a, y, .8), (b, y, Z[0]), .16); ibeam((b, y, .8), (a, y, Z[0]), .16)
        for i in (2, 6): a, b = X[i], X[i + 1]; ibeam((a, y, Z[0]), (b, y, Z[2]), .14); ibeam((b, y, Z[0]), (a, y, Z[2]), .14)
    sizes = [((-2.7, .16, "pipe"), (-2.1, .24, "pipew"), (-1.3, .32, "pipe"), (-.35, .30, "pipew"), (.5, .20, "pipeb"), (1.15, .24, "pipe"), (2.0, .34, "pipew"), (2.85, .16, "pipe")),
             ((-2.6, .28, "pipe"), (-1.7, .36, "pipew"), (-.7, .20, "pipe"), (0, .24, "pipe"), (.8, .30, "pipew"), (1.8, .36, "pipe"), (2.75, .20, "pipeb")),
             ((-2.65, .26, "pipe"), (-1.75, .40, "pipe"), (-.7, .24, "pipew"), (0.02, .30, "pipe"), (.8, .20, "pipew"), (1.5, .28, "pipe"))]
    for z, row in zip(Z, sizes):
        for k, (y, r, mt) in enumerate(row):
            zz = z + .18 + r + .06; e = 33 + (k % 3) * 1.6
            tube(bend([(-e, y, .5 if k % 2 else zz), (-e, y, zz), (e, y, zz), (e, y, zz if k % 2 else .5)], 1.1, 8), r, mt, n=28)
            for x in X: box((.22, r * 1.3, .10), (x, y, z + .22), "steel", bevel=.01)
            for x in (-18.5 + k * 1.9, 9.5 + k * 1.1): lathe([(r * 1.0, -.10), (r * 1.55, -.10), (r * 1.55, -.012), (r * 1.4, 0), (r * 1.55, .012), (r * 1.55, .10), (r, .10)], (x, y, zz), "steel", n=28, rot=(0, PI / 2, 0))
    grating(-27.4, 27.4, 2.2, 3.9, Z[2] + .25); rail([(-27.4, 3.9, 8.3), (27.4, 3.9, 8.3)]); rail([(-27.4, 2.2, 8.3), (-27.4, 3.9, 8.3)]); rail([(27.4, 2.2, 8.3), (27.4, 3.9, 8.3)])
    grating(-27.2, 27.2, -4.9, -3.7, Z[0] + .1); rail([(-27.2, -4.9, 3.75), (27.2, -4.9, 3.75)])
    for x in X: ibeam((x, -3.4, 3.0), (x, -4.9, 3.62), .10)
    n = 16   # stair tower
    for i in range(n): box((.28, 1.0, .05), (28.2 + 4.2 * (1 - i / n), -4.3, .22 + 3.5 * i / n), "steel", bevel=.005)
    for y in (-4.85, -3.75): tube([(32.6, y, .1), (28.1, y, 3.7)], .07, "yellow"); tube([(32.6, y, 1.15), (28.1, y, 4.75)], .035, "yellow"); [tube([(32.6 - 4.5 * t, y, .1 + 3.6 * t), (32.6 - 4.5 * t, y, 1.15 + 3.6 * t)], .03, "yellow", n=6) for t in (0, .33, .66, 1)]
    for i, x in enumerate(X[::2]): lampost((x + 3, -4.9, 5.1)); lampost((x, 3.9, 9.6))
    # equipment behind and beside
    column((-19, 24, 0), 1.7, 19, seed=1); column((-11, 28, 0), 1.2, 23, seed=2, m="pipe"); column((27, 26, 0), 1.9, 21, seed=3); column((37, 33, 0), 1.3, 25, seed=4, m="steel")
    tank((9, 34, 0), 8, 9.5, a0=-2.6); tank((55, 24, 0), 8, 9, a0=-2.9); tank((-42, 30, 0), 8.5, 9, a0=-2.2)
    for x, y in ((-3, 15), (5, 15), (17, 16)): vessel_h((x, y, 2.6), 1.1, 6.4)
    for x in (-22, -16, 24, 30): cyl(.55, 1.5, (x, 12, 1.0), "pipeb", axis="X", bevel=.05); box((2.6, 1.3, .4), (x, 12, .2), "conc", bevel=.04); tube(bend([(x + .9, 12, 1.2), (x + .9, 12, 2.6), (x + .9, 4, 2.6)], .4), .13, "pipe")
    plant_far()

def pile_h(x, y):
    z = 0
    for cx, cy, r, h, sq in ((-1, 0, 17, 8.2, 1.), (17, 3, 11, 5.0, 1.), (-26, 4, 13, 5.8, 1.), (-40, 16, 12, 5.2, 1.), (35, 17, 14, 6.4, 1.), (12, 27, 13, 5.6, 1.)):
        d = math.hypot((x - cx) * sq, y - cy) / r; w = noise.noise(Vector((x * .09, y * .09, cx))) * .16 + noise.noise(Vector((x * .32, y * .32, 3.))) * .05; d += w; z = max(z, h * max(0, 1 - d) ** .88)
    b = 50 + 3 * math.sin(x * .05); z = max(z, 3.6 * max(0, 1 - abs(y - b) / 9) ** .8); return z

def build_terrain():
    ground("gravel", z=-.05); nx, ny = 420, 260; x0, x1, y0, y1 = -75, 85, -30, 68; V = []
    for j in range(ny):
        for i in range(nx): x = x0 + (x1 - x0) * i / (nx - 1); y = y0 + (y1 - y0) * j / (ny - 1); h = pile_h(x, y); V.append((x, y, h + (noise.noise(Vector((x * 1.1, y * 1.1, 0))) * .22 + noise.noise(Vector((x * 2.7, y * 2.7, 5))) * .10) * min(1, .22 + h) - .02))
    F = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]; o = mesh(V, F, "gravel", smooth=0)
    for k in ("pileA", "pileB", "pileC", "grass"): o.data.materials.append(M(k))
    ix = np.zeros(len(F), "int32")
    for q, p in enumerate(o.data.polygons):
        c = p.center
        if c.z > .35: ix[q] = 4 if c.y > 39 else 2 if (c.x > 8.5 and c.y < 14) or (c.x < -30 and c.y > 9) else 3 if c.x > 21 or (c.y > 15 and c.x < 24) else 1
    o.data.polygons.foreach_set("material_index", ix)
    # radial stacker feeding the main pile, haul road, dozer
    a, b = Vector((30, 40, 1.8)), Vector((3, 6.5, 13.2)); d = (b - a).normalized(); s = d.cross(Vector((0, 0, 1))).normalized() * .75
    for sgn in (-1, 1):
        for up in (0, 1.2): tube([a + s * sgn + Vector((0, 0, up)), b + s * sgn + Vector((0, 0, up))], .09, "yellow")
        for i in range(18): t = i / 18; p = a.lerp(b, t) + s * sgn; tube([p, a.lerp(b, t + 1 / 18) + s * sgn + Vector((0, 0, 1.2))], .05, "yellow", n=6); tube([p, p + Vector((0, 0, 1.2))], .05, "yellow", n=6)
    mesh([a + s + Vector((0, 0, 1.0)), a - s + Vector((0, 0, 1.0)), b - s + Vector((0, 0, 1.0)), b + s + Vector((0, 0, 1.0))], [(0, 1, 2, 3)], "rubber"); q = a.lerp(b, .55); [ibeam(q + s * k, (q.x + k * 3, q.y, 0), .3, "yellow") for k in (-1, 1)]; box((4.4, 3.4, 2.6), (31, 41, 1.6), "steel", bevel=.08)
    mesh([(-300, -24, .02), (300, -24, .02), (300, -15.5, .02), (-300, -15.5, .02)], [(0, 1, 2, 3)], "asphalt")
    g = empty("dozer", (27, -10, 0)); g.rotation_euler = (0, 0, .5)
    for y in (-1.1, 1.1): box((4.2, .6, 1.1), (0, y, .6), "rubber", g, bevel=.3); [cyl(.32, .64, (x, y, .6), "steel", g, axis="Y", bevel=.03) for x in (-1.5, -.5, .5, 1.5)]
    box((3.0, 1.7, 1.0), (.3, 0, 1.4), "yellow", g, bevel=.12); box((1.5, 1.6, 1.25), (-.7, 0, 2.3), "gloss", g, bevel=.1); box((1.7, 1.8, .12), (-.7, 0, 2.98), "yellow", g, bevel=.04); box((.25, 3.4, 1.2), (2.7, 0, .75), "steel", g, bevel=.08); tube([(1.2, .4, 1.8), (1.2, .4, 2.7)], .07, "steel", g)
    for x in (-48, 60): tube([(x, 34, 0), (x, 34, 12)], .12, "steel"); lampost((x, 34, 12), m="lampw")
    plant_far(y0=92)

def build_tank():
    ground("gravel"); rn = random.Random(4); R, h = 12, 10; tank((0, 0, 0), R, h, a0=-2.75); tank((-34, 8, 0), 10.5, 9.5, a0=-2.5); tank((34, 9, 0), 10.5, 9.5, a0=-2.9); tank((12, 46, 0), 11, 10, a0=-2.4); tank((-22, 48, 0), 11, 10, a0=-2.2); tank((48, 50, 0), 11, 10)
    def dike(x0, x1, y0, y1, hh=1.7, w=3.4):
        P0 = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]; cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; pr = [(-w, 0), (-.6, hh), (.6, hh), (w, 0)]
        V = [(x + (1 if x > cx else -1) * o, y + (1 if y > cy else -1) * o, z) for x, y in P0 for o, z in pr]; mesh(V, [(i * 4 + k, ((i + 1) % 4) * 4 + k, ((i + 1) % 4) * 4 + k + 1, i * 4 + k + 1) for i in range(4) for k in range(3)], "conc", fix=True, smooth=0)
    dike(-52, 54, -19, 27); mesh([(-400, -38, .03), (400, -38, .03), (400, -29, .03), (-400, -29, .03)], [(0, 1, 2, 3)], "asphalt")
    for k, r in enumerate((.22, .30, .18)):
        y = -16.2 + k * .85; tube([(-50, y, .75), (52, y, .75)], r, ("pipe", "pipew", "pipe")[k], n=20)
        for x0 in (-34, 0, 34): tube(bend([(x0 + 3 + k * 1.2, y, .75), (x0 + 3 + k * 1.2, y + 1.0, .75), (x0 + 3 + k * 1.2, -R + .8 + (8 if x0 else 0), .95)], .4), r * .9, "pipe", n=16); lathe([(r, -.35), (r * 2.1, -.3), (r * 2.1, .3), (r, .35)], (x0 + 3 + k * 1.2, y + 1.6, .82), "pipeb", n=20, rot=(PI / 2, 0, 0)); lathe([(.24, 0), (.28, .03), (.24, .06)], (x0 + 3 + k * 1.2, y + 1.6, 1.55), "yellow", n=24); tube([(x0 + 3 + k * 1.2, y + 1.6, .8), (x0 + 3 + k * 1.2, y + 1.6, 1.6)], .04, "steel")
    for x in range(-48, 52, 7): box((.5, 3.0, .45), (x, -15.4, .22), "conc", bevel=.04)
    for x in (-17, 17): box((1.2, 7.4, .12), (x, -19, 1.9), "steel", bevel=.02); rail([(x - .6, -22.6, 1.95), (x - .6, -15.4, 1.95)]); rail([(x + .6, -22.6, 1.95), (x + .6, -15.4, 1.95)])
    plant_far(y0=92)

def tower(x, y, h=20, p=None):
    g = empty("tower", (x, y, 0)); g.parent = p; b, wst = 2.3, .75; zw = h * .66
    w = lambda z: b + (wst - b) * min(1, z / zw); C = lambda z: [(sx * w(z), sy * w(z), z) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; L = [0, 3.2, 5.9, zw, h * .80, h * .93]
    for i in range(4): ibeam(C(0)[i], C(zw)[i], .32, "galv", g); ibeam(C(zw)[i], C(L[-1])[i], .27, "galv", g); box((.9, .9, .6), (*C(0)[i][:2], .2), "conc", g, bevel=.05)
    for a, c in zip(L, L[1:]):
        A, B = C(a), C(c)
        for i in range(4): j = (i + 1) % 4; ibeam(A[i], B[j], .16, "galv", g); ibeam(A[j], B[i], .16, "galv", g); ibeam(B[i], B[j], .16, "galv", g)
    for i in range(4): ibeam(C(L[-1])[i], (0, 0, h), .16, "galv", g)
    for z, r in ((h * .72, 6.4), (h * .88, 4.8)):
        for s in (-1, 1):
            for q in (-.75, .75): ibeam((s * .75, q, z), (s * r, 0, z + .15), .19, "galv", g); ibeam((s * .75, q, z + 1.3), (s * r, 0, z + .15), .16, "galv", g)
            for k in range(3): t = (k + 1) / 4; ibeam((s * (.75 + (r - .75) * t), .75 * (1 - t), z + .15 * t), (s * (.75 + (r - .75) * t), .75 * (1 - t), z + 1.3 + (.15 - 1.3) * t), .10, "galv", g); ibeam((s * (.75 + (r - .75) * t), -.75 * (1 - t), z), (s * (.75 + (r - .75) * t), .75 * (1 - t), z), .10, "galv", g)
            lathe([(.05, 0)] + [q for i in range(9) for q in ((.16, -.16 * i - .04), (.06, -.16 * i - .12))] + [(.05, -1.55)], (s * r, 0, z + .05), "insul", g, n=18)
    return [(s * r, z - 1.5) for z, r in ((h * .72, 6.4), (h * .88, 4.8)) for s in (-1, 1)] + [(0, h)]

def build_line():
    ground(m.mat("fc_row", col=(.115, .105, .060), rough=.95, bump=1., bscale=3, var=.35, vscale=.35)); T = [-78, 0, 78, 156, 234]; hh = 13.6; att = None
    for y in T: att = tower(0, y, hh)
    for a, b in zip(T, T[1:]):
        for x, z in att:
            sag = 3.0 if x else 2.2; L_ = [(x + dx, a + (b - a) * t, z - sag * 4 * t * (1 - t)) for dx in (0,) for t in [i / 28 for i in range(29)]]; tube(L_, .075 if x else .045, "wire", n=8)
            if x: tube([(q[0] + .42, q[1], q[2]) for q in L_], .075, "wire", n=8)
    a, b = T[0], T[1]; WIRES[:] = [[round(x, 2), round(z, 2)] for x, z in att]
    mesh([(9, -400, .03), (16, -400, .03), (16, 900, .03), (9, 900, .03)], [(0, 1, 2, 3)], "gravel"); trees(); plant_far(y0=190)

WIRES = []
def trees():
    """Leafy trees and brush: four leaf-card meshes, instanced along the cleared corridor."""
    rn = random.Random(8); R_ = np.random.default_rng(8); leaf = m.mat("fc_leaf", col=(.050, .062, .024), rough=.8, var=.55, vscale=.9); src = []
    for k in range(4):
        n = 15000; blobs = [(rn.uniform(-1.5, 1.5), rn.uniform(-1.5, 1.5), rn.uniform(2.6, 5.0), rn.uniform(.9, 1.7)) for _ in range(9)]; q = np.array(blobs)[R_.integers(0, 9, n)]
        d = R_.normal(size=(n, 3)); d /= np.linalg.norm(d, axis=1)[:, None]; c = q[:, :3] + d * q[:, 3:] * (R_.random((n, 1)) ** .22) * [1, 1, .8]
        u = R_.normal(size=(n, 3)); u /= np.linalg.norm(u, axis=1)[:, None]; w = np.cross(u, d); s_ = R_.uniform(.09, .20, (n, 1)); V = np.stack([c - u * s_, c + u * s_, c + w * s_ * 1.3], 1).reshape(-1, 3); F = np.arange(3 * n).reshape(-1, 3)
        o = mesh(V.tolist(), F.tolist(), leaf, smooth=0); t = tube([(0, 0, 0), (.1, 0, 1.6), (0, .1, 3.4)], .16, "rust"); o.location.z = t.location.z = -500; src.append((o, t))
    for i in range(210):
        x = rn.choice([-1, 1]) * (24 + 100 * rn.random() ** 1.5); y = rn.uniform(-30, 260)
        if x < 0 and y < 5 and x > -70: continue
        k = rn.choice(src); sc_ = rn.uniform(.55, 1.35); r = rn.uniform(0, 6)
        for o in k: c = o.copy(); c.location = (x, y, 0); c.scale = (sc_, sc_, sc_ * rn.uniform(.85, 1.1)); c.rotation_euler = (0, 0, r); bpy.context.scene.collection.objects.link(c)

def ld_lights(theme, s):
    if theme == "dark":
        area((-60 * s, -70 * s, 62 * s), (0, 0, 4), 105000 * s * s, 34, (.74, .87, 1)); area((66 * s, 48 * s, 46 * s), (0, 0, 5), 125000 * s * s, 26, (.36, .66, 1)); area((-70 * s, 40 * s, 26 * s), (0, 0, 4), 34000 * s * s, 18, (1, .62, .34))
    else: sun(3.9, (.65, .70, -.95), 4, (1, .96, .90))

def ld_bg(kind, theme, prev, meta_only=False):
    sc = reset(prev); world(sc, theme, 2.2); cam = ld_cam(kind); globals()["build_" + kind](); bpy.context.view_layer.update(); P3 = pmat(cam); dg = bpy.context.evaluated_depsgraph_get()
    u = lambda x: proj(P3, (x, 0, 0))[0]; x0, x1 = -20., 20.
    while u(x0) > -.02 and x0 > -120: x0 -= 1
    while u(x1) < 1.02 and x1 < 120: x1 += 1
    pf = []
    for x in np.linspace(x0, x1, 97): hit, loc, *_ = sc.ray_cast(dg, Vector((x, 0, 300)), Vector((0, 0, -1))); pf.append([round(float(x), 2), round(loc.z if hit else 0., 2)])
    wires = None
    if kind == "line": wires = WIRES; pf = [[round(float(x), 2), 0. if abs(x) > 6.4 else 9.8 if abs(x) > 4.8 else 12. if abs(x) > .6 else 13.6] for x in sorted(list(np.linspace(x0, x1, 81)) + [-6.41, -6.39, -4.81, -4.79, -.61, -.59, .59, .61, 4.79, 4.81, 6.39, 6.41])]
    def zfor(v): a, b = 0., 200.; [((a := (a + b) / 2) if proj(P3, (0, 0, (a + b) / 2))[1] > v else (b := (a + b) / 2)) for _ in range(50)]; return round(a, 2)
    meta("ld", kind, dict(P=[round(float(q), 7) for q in P3.flatten()], targetTop=round(max(z for x, z in (wires or pf) if abs(x) < 14), 2), prof=pf, **({"wires": wires} if wires else {}), z=[zfor(V_LO), zfor(V_HI)], spriteW=SPRITE_W))
    if meta_only: return
    ld_lights(theme, S[kind])
    if theme == "dark":
        sp = {"struct": [(-21, -5.5, 5), (-9, -5.5, 5), (3, -5.5, 5), (15, -5.5, 5), (27, -5.5, 5), (-15, 3, 2.4), (9, 3, 2.4), (-18, 20, 9), (9, 23, 9), (28, 21, 9)], "terrain": [(-48, 33, 11), (60, 33, 11), (20, 36, 5)], "tank": [(-14, -13, 5), (15, -13, 5), (-18, 6, 6), (18, 6, 6), (0, 28, 6), (44, -4, 6), (-46, -4, 6)], "line": [(5, -9, 5), (-6, -7, 9), (3, 72, 6)]}[kind]
        for q in sp: point(q, 900 if kind != "terrain" else 2600, r=.3)
        rn = random.Random(1); [point((rn.uniform(-30, 120), rn.uniform(95, 160) + (90 if kind == "line" else 0), rn.uniform(4, 13)), 4200, r=.6) for _ in range(9)]
    finish(theme); haze(theme, 400 if theme == "dark" else 1900); save(bloom(shoot(sc), theme), f"ld-bg-{kind}-{theme}", 1600, 170)

def ld_sprite(theme, prev):
    """M400 with L3, seen from the LiDAR camera direction (slightly below eye level of the camera)."""
    sc = reset(prev); world(sc, theme, 2.2); g = m.AIRCRAFT["m400l3"](); c = bpy.data.cameras.new("c"); c.lens = 85; cam = bpy.data.objects.new("c", c); sc.collection.objects.link(cam); sc.camera = cam; e = math.radians(8); d = 4.2
    cam.location = (-math.sin(-YAW) * d, -math.cos(YAW) * d, -.05 + math.sin(e) * d); cam.rotation_euler = (Vector((0, 0, -.07)) - cam.location).to_track_quat("-Z", "Y").to_euler(); g.rotation_euler = (0, 0, math.radians(-9)); sc.render.resolution_x, sc.render.resolution_y = 1240, 800
    if theme == "dark": area((-2.6, -3.0, 2.8), (0, 0, 0), 150, 1.6, (.80, .90, 1)); area((2.6, 1.8, 1.9), (0, 0, 0), 330, 1.1, (.36, .66, 1)); area((-2.8, 1.6, .9), (0, 0, 0), 110, .8, (1, .62, .34)); area((1.4, -2.8, -.9), (0, 0, -.1), 16, 1., (.5, .8, 1))
    else: sun(3.4, (.65, .70, -.95), 6, (1, .96, .90)); area((0, -1, -3), (0, 0, 0), 34, 4)
    bpy.context.view_layer.update(); P3 = pmat(cam, 1240, 800); e_ = next(o for o in g.children_recursive if o.name.startswith("lens_pt")); lp = proj(P3, e_.matrix_world.translation)
    finish(theme); im = shoot(sc, True); bb = im.getchannel("A").point(lambda v: 255 if v > 6 else 0).getbbox(); w, h = bb[2] - bb[0], bb[3] - bb[1]
    meta("sprite", None, dict(aspect=round(w / h, 5), lens=[round((lp[0] * im.width - bb[0]) / w, 5), round((lp[1] * im.height - bb[1]) / h, 5)])); save(im.crop(bb), f"ld-m400l3-{theme}", 1000, 110)

# ---------- metadata ----------
META = os.path.join(OUT, "scenes.js")
def load_meta():
    try: t = open(META).read(); return json.loads(t[t.index("{"):t.rindex("}") + 1])
    except Exception: return {"wx": {"ac": {}}, "ld": {}, "sprite": {}}
def meta(sec, k, v):
    os.makedirs(OUT, exist_ok=True); d = load_meta()
    if sec == "wx": d["wx"]["ac"][k] = {a: round(b, 5) for a, b in v.items()}
    elif sec == "ld": d["ld"][k] = v
    else: d["sprite"] = v
    t = json.dumps(d, separators=(",", ":")); open(META, "w").write("/* Generated by tools/blender/render.py. Do not edit. */\nwindow.SCENES = " + t + ";\n")

def run(n, prev):
    a, theme = n.rsplit("-", 1)
    if a.startswith("wx-bg-"): wx_bg(a[6:], theme, prev)
    elif a.startswith("ac-"): ac(a[3:], theme, prev)
    elif a.startswith("ld-bg-"): ld_bg(a[6:], theme, prev)
    else: ld_sprite(theme, prev)

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--all", action="store_true"); ap.add_argument("--only", default=""); ap.add_argument("--preview", action="store_true"); ap.add_argument("--list", action="store_true"); ap.add_argument("--blend", action="store_true", help="save the model library as models.blend"); A = ap.parse_args()
    if A.list: print("\n".join(NAMES)); sys.exit()
    if A.blend:
        reset(True)
        for i, (k, f) in enumerate(list(m.AIRCRAFT.items()) + [("dock3", m.dock3), ("dock2", m.dock2), ("l3", m.l3)]): o = f(); o.name = k; o.location = (i % 5 * 1.7, i // 5 * 1.7, 0)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "models.blend"), compress=True); sys.exit()
    todo = NAMES if A.all else [x for x in A.only.split(",") if x]
    bad = [x for x in todo if x not in NAMES]
    if bad or not todo: sys.exit(f"Unknown or no names: {bad}. Use --list.")
    import time
    for n in todo: t = time.time(); run(n, A.preview); print(f"{n}  {time.time() - t:.0f}s", flush=True)

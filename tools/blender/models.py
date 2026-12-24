"""Parametric, unbranded aircraft, payload, dock and plant geometry for Flight Check.
Aircraft are built in metres, nose toward -Y, up +Z. Every builder returns an Empty that parents the parts."""
import bpy, bmesh, math, random
from mathutils import Vector

PI = math.pi
_M = {}

# ---------- materials ----------
def mat(name, col=(.5, .5, .5), rough=.5, metal=0., coat=0., emit=0., bump=0., bscale=400., spec=.5, var=0., vscale=3.):
    if name in bpy.data.materials: return bpy.data.materials[name]
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes["Principled BSDF"]; I = b.inputs
    I["Base Color"].default_value = (*col, 1); I["Roughness"].default_value = rough; I["Metallic"].default_value = metal
    I["Coat Weight"].default_value = coat; I["Coat Roughness"].default_value = .12; I["Specular IOR Level"].default_value = spec
    if emit: I["Emission Color"].default_value = (*col, 1); I["Emission Strength"].default_value = emit
    if bump or var: tc = nt.nodes.new("ShaderNodeTexCoord")
    if bump:
        n = nt.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = bscale; n.inputs["Detail"].default_value = 4
        bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = .0006 if bscale > 50 else .05
        nt.links.new(tc.outputs["Object"], n.inputs["Vector"]); nt.links.new(n.outputs["Fac"], bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], I["Normal"])
    if var:
        n = nt.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = vscale; n.inputs["Detail"].default_value = 9; n.inputs["Roughness"].default_value = .62
        r = nt.nodes.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].position = .32; r.color_ramp.elements[1].position = .7
        r.color_ramp.elements[0].color = (*[c * (1 - var) for c in col], 1); r.color_ramp.elements[1].color = (*[min(1, c * (1 + var)) for c in col], 1)
        nt.links.new(tc.outputs["Object"], n.inputs["Vector"]); nt.links.new(n.outputs["Fac"], r.inputs["Fac"]); nt.links.new(r.outputs["Color"], I["Base Color"])
    return m

P = dict(
    shell=dict(col=(.36, .375, .39), rough=.42, bump=.10, bscale=900, coat=.08),
    shell_lt=dict(col=(.52, .535, .55), rough=.42, bump=.10, bscale=900, coat=.08),
    graph=dict(col=(.075, .08, .088), rough=.46, bump=.12, bscale=900, coat=.06),
    slate=dict(col=(.13, .138, .15), rough=.42, bump=.10, bscale=900, coat=.08),
    black=dict(col=(.014, .015, .017), rough=.5, bump=.08, bscale=900),
    seam=dict(col=(.006, .006, .007), rough=.8),
    rubber=dict(col=(.02, .02, .021), rough=.8),
    gloss=dict(col=(.006, .007, .009), rough=.06, coat=1., spec=.7),
    glass=dict(col=(.008, .012, .022), rough=.03, coat=1., spec=1.),
    coatv=dict(col=(.03, .02, .09), rough=.05, metal=.8, coat=1.),
    coatg=dict(col=(.012, .05, .06), rough=.05, metal=.8, coat=1.),
    ir=dict(col=(.10, .035, .02), rough=.08, metal=.7, coat=1.),
    alu=dict(col=(.62, .63, .65), rough=.28, metal=1.),
    gun=dict(col=(.18, .185, .2), rough=.32, metal=1.),
    copper=dict(col=(.6, .26, .1), rough=.35, metal=1.),
    carbon=dict(col=(.022, .023, .026), rough=.33, coat=.5),
    led_g=dict(col=(.05, 1, .3), emit=14), led_r=dict(col=(1, .06, .04), emit=14), led_c=dict(col=(.15, .85, 1), emit=6),
    lamp=dict(col=(1, .55, .2), emit=30), lampw=dict(col=(1, .8, .55), emit=22),
    dock_l=dict(col=(.33, .35, .375), rough=.4, bump=.06, bscale=700, coat=.15), dock_w=dict(col=(.40, .415, .43), rough=.42, bump=.06, bscale=700, coat=.15),
    dock_d=dict(col=(.05, .055, .062), rough=.45, bump=.08, bscale=700, coat=.1), pad=dict(col=(.10, .105, .112), rough=.6),
    steel=dict(col=(.30, .32, .34), rough=.5, metal=.55, var=.25, vscale=.8), beam=dict(col=(.17, .195, .225), rough=.55, metal=.3, var=.2, vscale=.7),
    pipe=dict(col=(.62, .64, .66), rough=.3, metal=.9, var=.1, vscale=.5), pipew=dict(col=(.62, .63, .63), rough=.45, var=.1, vscale=.6),
    pipeb=dict(col=(.12, .22, .33), rough=.45, var=.15, vscale=.6), rust=dict(col=(.22, .11, .06), rough=.8, var=.4, vscale=1.5),
    yellow=dict(col=(.80, .46, .03), rough=.45), tank=dict(col=(.56, .58, .59), rough=.48, var=.10, vscale=.22, metal=.1), tankroof=dict(col=(.42, .44, .45), rough=.55, var=.14, vscale=.3),
    conc=dict(col=(.23, .233, .236), rough=.85, bump=.35, bscale=9, var=.22, vscale=1.4), concpad=dict(col=(.24, .243, .247), rough=.85, bump=.5, bscale=60, var=.2, vscale=2.2),
    gravel=dict(col=(.125, .126, .128), rough=.95, bump=1., bscale=5, var=.38, vscale=2.6), asphalt=dict(col=(.07, .072, .076), rough=.85, bump=.4, bscale=12, var=.25, vscale=.7),
    grass=dict(col=(.085, .078, .045), rough=.95, bump=1., bscale=3, var=.5, vscale=1.1), pileA=dict(col=(.23, .17, .115), rough=.95, bump=1., bscale=2.2, var=.4, vscale=.9),
    pileB=dict(col=(.05, .052, .056), rough=.9, bump=1., bscale=2.6, var=.4, vscale=1.2), pileC=dict(col=(.40, .385, .35), rough=.95, bump=1., bscale=2.4, var=.25, vscale=1.),
    galv=dict(col=(.60, .62, .64), rough=.45, metal=.25), wire=dict(col=(.70, .72, .74), rough=.35, metal=.4),
    insul=dict(col=(.05, .10, .10), rough=.2, coat=1.))
def M(k): return mat("fc_" + k, **P[k])

# ---------- mesh helpers ----------
def _add(ob, m, parent, smooth=35, bevel=0, seg=3):
    bpy.context.scene.collection.objects.link(ob)
    if m is not None: ob.data.materials.append(M(m) if isinstance(m, str) else m)
    if parent: ob.parent = parent
    ob.data.polygons.foreach_set("use_smooth", [True] * len(ob.data.polygons))
    if bevel:
        b = ob.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = seg; b.limit_method = "ANGLE"; b.angle_limit = math.radians(30)
        ob.modifiers.new("wn", "WEIGHTED_NORMAL").keep_sharp = True
    elif smooth: ob.data.set_sharp_from_angle(angle=math.radians(smooth))
    return ob

def mesh(v, f, m, parent=None, name="p", fix=False, **k):
    d = bpy.data.meshes.new(name); d.from_pydata([tuple(x) for x in v], [], f); d.update()
    if fix:
        b = bmesh.new(); b.from_mesh(d); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(d); b.free()
    return _add(bpy.data.objects.new(name, d), m, parent, **k)

def empty(name="root", loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e); e.location = loc; return e

def box(s, loc, m, parent=None, bevel=.004, rot=(0, 0, 0), seg=3, taper=1.):
    x, y, z = [a / 2 for a in s]; t = taper
    v = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x * t, -y * t, z), (x * t, -y * t, z), (x * t, y * t, z), (-x * t, y * t, z)]
    o = mesh(v, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], m, parent, bevel=min(bevel, min(s) * .45), seg=seg)
    o.location = loc; o.rotation_euler = rot; return o

def cyl(r, h, loc, m, parent=None, axis="Z", bevel=.0015, n=48, r2=None, rot=None):
    r2 = r if r2 is None else r2; v = []
    for z, rr in ((-h / 2, r), (h / 2, r2)):
        for i in range(n): a = 2 * PI * i / n; v.append((rr * math.cos(a), rr * math.sin(a), z))
    f = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    o = mesh(v, f, m, parent, bevel=min(bevel, h * .3, min(r, r2) * .4), seg=2); o.location = loc
    o.rotation_euler = rot if rot else {"Z": (0, 0, 0), "X": (0, PI / 2, 0), "Y": (PI / 2, 0, 0)}[axis]; return o

def lathe(prof, loc, m, parent=None, n=64, rot=(0, 0, 0)):
    v = [(r * math.cos(2 * PI * i / n), r * math.sin(2 * PI * i / n), z) for r, z in prof for i in range(n)]
    f = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(prof) - 1) for i in range(n)]
    o = mesh(v, f, m, parent, smooth=32); o.location = loc; o.rotation_euler = rot; return o

def sweep(path, dims, m, parent=None, n=40, exp=3.2, up=(0, 0, 1), sub=0, cap=.35, smooth=50):
    """Loft superellipse sections (width, height[, exponent]) along a path, with rounded end caps."""
    Q = [Vector(p) for p in path]; D = [tuple(d) + ((exp,) if len(d) == 2 else ()) for d in dims]
    if len(D) < len(Q): D = D + [D[-1]] * (len(Q) - len(D))
    if sub:   # Catmull-Rom smoothing of path and sections
        def cr(a, b, c, d, t): return .5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
        NP, ND = [], []; L = len(Q)
        for i in range(L - 1):
            I = [max(0, i - 1), i, i + 1, min(L - 1, i + 2)]
            for k in range(sub):
                t = k / sub; NP.append(Vector([cr(*[Q[q][c] for q in I], t) for c in range(3)])); ND.append(tuple(max(1e-4, cr(*[D[q][c] for q in I], t)) for c in range(3)))
        Q, D = NP + [Q[-1]], ND + [D[-1]]
    v, f = [], []; up = Vector(up); L = len(Q); rings = []
    for i in range(L):
        t = (Q[min(L - 1, i + 1)] - Q[max(0, i - 1)]).normalized(); s = t.cross(up).normalized(); u = s.cross(t).normalized(); rings.append((Q[i], t, s, u, D[i]))
    if cap:
        def capr(r, sg):
            p, t, s, u, (w, h, e) = r; q = min(w, h) * .5 * cap
            return [(p + t * sg * q * math.sin(a), t, s, u, (w - 2 * q * (1 - math.cos(a)), h - 2 * q * (1 - math.cos(a)), e)) for a in (PI / 6, PI / 3, PI / 2.05)]
        rings = capr(rings[0], -1)[::-1] + rings + capr(rings[-1], 1)
    for p, t, s, u, (w, h, e) in rings:
        for k in range(n):
            a = 2 * PI * k / n; c, q = math.cos(a), math.sin(a)
            v.append(p + s * (w / 2 * math.copysign(abs(c) ** (2 / e), c)) + u * (h / 2 * math.copysign(abs(q) ** (2 / e), q)))
    R = len(rings)
    f = [(j * n + k, (j + 1) * n + k, (j + 1) * n + (k + 1) % n, j * n + (k + 1) % n) for j in range(R - 1) for k in range(n)]
    f += [tuple(range(n)), tuple(range(R * n - 1, (R - 1) * n - 1, -1))]
    return mesh(v, f, m, parent, smooth=smooth, fix=True)

def tube(path, r, m, parent=None, n=14):
    c = bpy.data.curves.new("t", "CURVE"); c.dimensions = "3D"; c.bevel_depth = r; c.bevel_resolution = max(1, n // 4 - 1); c.use_fill_caps = True
    s = c.splines.new("POLY"); s.points.add(len(path) - 1)
    for p, q in zip(s.points, path): p.co = (*q, 1)
    s.use_smooth = True
    o = bpy.data.objects.new("t", c); bpy.context.scene.collection.objects.link(o); c.materials.append(M(m))
    if parent: o.parent = parent
    return o

def bend(pts, r, k=6):
    """Polyline with rounded corners of radius r."""
    Q = [Vector(p) for p in pts]; out = [Q[0]]
    for i in range(1, len(Q) - 1):
        a, b = (Q[i - 1] - Q[i]), (Q[i + 1] - Q[i]); q = min(r, a.length * .49, b.length * .49); A, B = Q[i] + a.normalized() * q, Q[i] + b.normalized() * q
        out += [(A * (1 - t) ** 2 + Q[i] * 2 * t * (1 - t) + B * t * t) for t in [j / k for j in range(k + 1)]]
    return out + [Q[-1]]

# ---------- aircraft parts ----------
def blur_mat(phase, dens=1.):
    """Spinning-prop look: a faint disc with two soft streaks where the blades dwell."""
    m = bpy.data.materials.new("fc_blur"); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links; b = N["Principled BSDF"]
    b.inputs["Base Color"].default_value = (.035, .037, .042, 1); b.inputs["Roughness"].default_value = .42
    tc = N.new("ShaderNodeTexCoord"); sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Object"], sep.inputs[0])
    def op(o, *a):
        n = N.new("ShaderNodeMath"); n.operation = o
        for i, x in enumerate(a):
            if isinstance(x, (int, float)): n.inputs[i].default_value = x
            else: L.new(x, n.inputs[i])
        return n.outputs[0]
    c = op("ABSOLUTE", op("COSINE", op("ADD", op("ARCTAN2", sep.outputs[1], sep.outputs[0]), phase)))
    r = op("SQRT", op("ADD", op("MULTIPLY", sep.outputs[0], sep.outputs[0]), op("MULTIPLY", sep.outputs[1], sep.outputs[1])))
    a = op("ADD", op("MULTIPLY", op("POWER", c, 26.), .70 * dens), op("MULTIPLY", op("POWER", c, 3.), .24 * dens))
    a = op("ADD", a, op("ADD", .10 * dens, op("MULTIPLY", op("POWER", r, 9.), .10)))
    a = op("MULTIPLY", op("MULTIPLY", a, op("SUBTRACT", 1., op("POWER", r, 40.))), op("MINIMUM", 1., op("MULTIPLY", r, 6.))); L.new(a, b.inputs["Alpha"]); return m

def rotor(parent, loc, R, mr, mh, body="graph", phase=0., cap="gun"):
    """Motor bell, prop hub, blade roots and a motion-blurred disc."""
    g = empty("rotor", loc); g.parent = parent
    cyl(mr * 1.04, mh * .34, (0, 0, mh * .17), body, g, bevel=mh * .05)
    cyl(mr * .84, mh * .16, (0, 0, mh * .40), "copper", g); cyl(mr, mh * .5, (0, 0, mh * .70), "gun", g, bevel=mh * .08)
    for i in range(12):
        a = i * PI / 6; box((mr * .12, mr * .30, mh * .02), (mr * .62 * math.cos(a), mr * .62 * math.sin(a), mh * .955), "seam", g, bevel=.0004, rot=(0, 0, a - PI / 2))
    cyl(mr * .40, mh * .34, (0, 0, mh * 1.10), "graph", g, bevel=mh * .06); cyl(mr * .20, mh * .16, (0, 0, mh * 1.32), cap, g)
    z = mh * 1.14; box((R * .24, mr * .5, mh * .13), (0, 0, z), "graph", g, bevel=mh * .05, rot=(0, 0, -phase))
    n = 96; v = [(0, 0, 0)] + [(math.cos(2 * PI * i / n), math.sin(2 * PI * i / n), 0) for i in range(n)]
    d = mesh(v, [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)], blur_mat(phase), g, name="blur"); d.scale = (R, R, R); d.location = (0, 0, z + mh * .05); d.visible_shadow = False
    return g

def lens(p, loc, r, d=None, glass="coatv", ring="black", rot=(PI / 2, 0, 0)):
    d = d or r * .5; g = empty("lens", loc); g.parent = p; g.rotation_euler = rot       # local +Z = out of the glass
    lathe([(r * 1.02, -d), (r * 1.02, d * .62), (r * .95, d * .78), (r * .82, d * .78), (r * .74, d * .35), (r * .60, d * .22)], (0, 0, 0), ring, g)
    lathe([(r * .62, d * .2), (r * .45, d * .34), (r * .22, d * .42), (.0001, d * .45)], (0, 0, 0), "glass", g); lathe([(r * .36, d * .43), (r * .2, d * .452), (.0001, d * .47)], (0, 0, 0), glass, g); return g

def eye(p, loc, r, yaw=0, pitch=0, m="black"):
    """Small fisheye vision sensor facing -Y, turned by yaw/pitch."""
    g = empty("eye", loc); g.parent = p; g.rotation_euler = (pitch, 0, yaw)
    cyl(r * 1.35, r * .7, (0, 0, 0), m, g, axis="Y"); lathe([(r, 0), (r * .85, r * .35), (r * .5, r * .6), (.0001, r * .7)], (0, -r * .3, 0), "glass", g, rot=(PI / 2, 0, 0)); return g

def screws(p, pts, r=.0022, axis="Z"):
    for q in pts: cyl(r, .0012, q, "gun", p, axis=axis, n=12, bevel=.0002)

def compact(name, L=.30, W=.118, H=.092, front=(.20, .165), rear=(.175, .19), R=.138, m1="shell", m2="graph", cam="m4", rtk=True, zf=.012, zr=-.012, legs=True):
    """Folding compact quad (Matrice 4TD, Matrice 3TD and Mavic 3 class)."""
    g = empty(name); hl = L / 2
    # fuselage: tapered nose, full waist, tucked tail
    sweep([(0, -hl, .002), (0, -hl * .78, .006), (0, -hl * .30, .008), (0, hl * .35, .006), (0, hl * .80, .004), (0, hl, .002)],
          [(W * .76, H * .50, 6), (W * .93, H * .72, 7), (W, H * .84, 8), (W * .98, H * .84, 8), (W * .86, H * .74, 7), (W * .70, H * .54, 6)], m1, g, n=88, sub=7, cap=.32, smooth=24)
    # lower hull in the darker plastic, stepped back behind a shadow gap
    sweep([(0, -hl * .93, -H * .17), (0, -hl * .30, -H * .16), (0, hl * .5, -H * .16), (0, hl * .95, -H * .12)], [(W * .84, H * .42, 7), (W * 1.015, H * .46, 8), (W * 1.0, H * .46, 8), (W * .74, H * .36, 7)], m2, g, n=88, sub=6, cap=.3, smooth=24)
    sweep([(0, -hl * .94, H * .045), (0, -hl * .30, H * .075), (0, hl * .5, H * .075), (0, hl * .96, H * .06)], [(W * .905, .0035, 9), (W * 1.021, .0035, 9), (W * 1.004, .0035, 9), (W * .80, .0035, 9)], "seam", g, n=88, sub=6, cap=0)
    # hood: raised centre panel with chamfered shoulders
    sweep([(0, -hl * .97, H * .22), (0, -hl * .72, H * .37), (0, -hl * .36, H * .43)], [(W * .46, H * .10, 6), (W * .56, H * .12, 6), (W * .62, H * .12, 6)], m1, g, n=48, sub=6, cap=.3, smooth=24)
    for s in (-1, 1): sweep([(s * W * .30, -hl * .93, H * .265), (s * W * .345, -hl * .72, H * .395), (s * W * .37, -hl * .40, H * .445)], [(.0030, .0030, 2)], "seam", g, n=8, sub=6, cap=0)
    # battery deck, proud of the shell, with seam and charge LEDs
    sweep([(0, -hl * .34, H * .36), (0, hl * .3, H * .38), (0, hl * .93, H * .27)], [(W * .72, H * .34, 5), (W * .74, H * .36, 5), (W * .56, H * .34, 5)], m2, g, n=48, sub=5, cap=.3)
    sweep([(0, -hl * .36, H * .345), (0, hl * .3, H * .36), (0, hl * .95, H * .25)], [(W * .755, H * .31, 5), (W * .775, H * .33, 5), (W * .59, H * .31, 5)], "seam", g, n=48, sub=5, cap=.3)
    for i in range(4): box((.004, .0085, .002), (-.012 + i * .008, hl * .06, H * .562), "led_g" if i < 3 else "shell", g, bevel=.0008)
    # belly tray, side vents and seams
    box((W * .72, L * .62, H * .22), (0, .012, -H * .42), m2, g, bevel=.008, taper=1.08)
    for s in (-1, 1):
        for i in range(7): box((.004, .0045, H * .24), (s * W * .492, hl * .02 + i * .0085, .012), "seam", g, bevel=.0008, rot=(.45, 0, 0))
        sweep([(s * W * .475, -hl * .62, H * .12), (s * W * .502, -hl * .2, H * .15), (s * W * .492, hl * .5, H * .13)], [(.0022, .0022)] * 3, "seam", g, n=8, sub=5, cap=0)
    # face: gloss visor with paired vision sensors
    sweep([(0, -hl * 1.035, H * .10), (0, -hl * .93, H * .115)], [(W * .72, H * .34, 5), (W * .82, H * .42, 5)], "gloss", g, n=48, sub=3, cap=.4)
    for s in (-1, 1):
        eye(g, (s * W * .27, -hl * 1.06, H * .12), H * .095, yaw=s * .22); eye(g, (s * W * .33, hl * .97, H * .10), H * .085, yaw=PI - s * .25)
        cyl(.0035, .003, (s * W * .08, -hl * 1.065, H * .12), "ir", g, axis="Y")
    if rtk:  # GNSS mast and beacon
        sweep([(0, hl * .42, H * .50), (0, hl * .42, H * .62)], [(W * .30, W * .36, 3), (W * .24, W * .30, 3)], m2, g, n=32, up=(0, 1, 0), cap=.2)
        lathe([(.0001, 0), (W * .22, 0), (W * .235, H * .04), (W * .235, H * .16), (W * .2, H * .22), (.0001, H * .235)], (0, hl * .42, H * .60), m1, g)
        lathe([(W * .237, H * .075), (W * .24, H * .09), (W * .237, H * .105)], (0, hl * .42, H * .60), "seam", g)
        cyl(W * .075, H * .10, (0, -hl * .18, H * .57), "gloss", g, bevel=.003); cyl(W * .055, H * .06, (0, -hl * .18, H * .63), "led_r", g, bevel=.003)
    # arms: front pair hinge high, rear pair tuck low
    for s in (-1, 1):
        fx, fy = front; rx, ry = rear; ex = W * .5 + (fx - W * .5) * .42
        cyl(.0175, H * .62, (s * W * .485, -hl * .47, .004), m2, g, bevel=.003); cyl(.0105, H * .66, (s * W * .485, -hl * .47, .004), "gun", g, bevel=.002)
        mid = (s * ex, -hl * .46 - (fy - hl * .46) * .55, zf + .003)
        sweep([(s * W * .44, -hl * .46, zf - .004), mid, (s * fx, -fy, zf)], [(.034, .036, 5), (.024, .026, 5), (.030, .022, 4)], m1, g, sub=8, cap=.5)
        cyl(.0165, H * .5, (s * W * .47, hl * .60, -.010), m2, g, bevel=.003); cyl(.0098, H * .54, (s * W * .47, hl * .60, -.010), "gun", g, bevel=.002)
        sweep([(s * W * .42, hl * .58, zr), (s * (W * .5 + (rx - W * .5) * .45), hl * .62 + (ry - hl * .62) * .42, zr + .003), (s * rx, ry, zr + .004)], [(.032, .031, 5), (.022, .024, 5), (.029, .021, 4)], m1, g, sub=8, cap=.5)
        for (x, y, z, led, ph) in ((s * fx, -fy, zf, "led_g", .5 + s * .9), (s * rx, ry, zr + .004, "led_r", 1.3 - s * .7)):
            cyl(.0215, .026, (x, y, z), m2, g, bevel=.004); rotor(g, (x, y, z + .012), R, .0195, .026, m2, ph)
            box((.012, .004, .006), (x, y - .0215 if y < 0 else y + .0215, z - .004), led, g, bevel=.0015)
            if legs:
                lz = -H * (.86 if y < 0 else .74) - z; sweep([(x, y, z - .010), (x + s * .003, y, z + lz * .55), (x + s * .004, y, z + lz)], [(.022, .030, 4), (.0095, .021, 4), (.012, .024, 4)], m1, g, sub=5, up=(0, 1, 0), cap=.4)
                box((.0135, .021, .008), (x + s * .004, y, z + lz), "rubber", g, bevel=.003)
    # gimbal and camera head
    cz, cy = -H * .30, -hl * 1.02
    if cam in ("m4", "m3"):
        k = 1. if cam == "m4" else .9
        box((.050 * k, .040, .012), (0, cy + .040, -H * .27), m2, g, bevel=.004)
        sweep(bend([(0, cy + .052, cz + .004), (.046 * k, cy + .052, cz + .001), (.046 * k, cy + .004, cz - .010)], .014), [(.011, .026, 4)], m1, g, n=24, cap=.4)
        box((.078 * k, .046, .066 * k), (0, cy - .002, cz - .010), m1, g, bevel=.012, seg=5); box((.070 * k, .006, .058 * k), (0, cy - .0245, cz - .010), "gloss", g, bevel=.0028, seg=4)
        f = cy - .029; c = cz - .010
        L_ = [(-.019, .013, .0125, "coatv"), (.018, .014, .0105, "coatg"), (-.019, -.015, .0095, "coatg"), (.0175, -.0145, .0125, "ir")] if cam == "m4" else [(-.016, .012, .0125, "coatv"), (.017, .013, .009, "coatg"), (.0, -.0155, .0115, "ir")]
        for x, z, r, gl in L_: lens(g, (x * k, f, c + z * k), r * k, .006, gl)
        if cam == "m4": cyl(.0042, .004, (0, f, c), "ir", g, axis="Y"); cyl(.003, .004, (0, f, c - .024), "glass", g, axis="Y"); cyl(.003, .004, (0, f, c + .024), "glass", g, axis="Y")
        cyl(.0145, .012, (.047 * k, cy - .002, cz - .010), m2, g, axis="X", bevel=.003)
    else:
        box((.030, .040, .012), (0, cy + .036, -H * .24), m2, g, bevel=.004); cyl(.012, .010, (.028, cy, cz), m2, g, axis="X", bevel=.002)
        box((.046, .040, .060), (0, cy - .002, cz), m1, g, bevel=.013, seg=5); box((.040, .005, .054), (0, cy - .0215, cz), "gloss", g, bevel=.0024)
        lens(g, (0, cy - .026, cz - .011), .0148, .006, "coatv"); lens(g, (0, cy - .026, cz + .0165), .0085, .005, "coatg")
    return g

def heavy(name, big=True, payload="cam"):
    """Large folding quad: M400 class (big) or M300 class."""
    g = empty(name); m1, m2 = ("slate", "graph") if big else ("graph", "black")
    L, W, H = (.47, .205, .150) if big else (.43, .185, .140); hl = L / 2
    sweep([(0, -hl, -.004), (0, -hl * .80, .002), (0, -hl * .30, .004), (0, hl * .5, .004), (0, hl, 0)],
          [(W * .74, H * .56, 5), (W * .92, H * .80, 5.4), (W, H * .92, 6), (W, H * .92, 6), (W * .88, H * .74, 5)], m1, g, n=72, sub=7, cap=.35)
    # upper spine and side battery lids
    sweep([(0, -hl * .60, H * .40), (0, -hl * .1, H * .47), (0, hl * .55, H * .43)], [(W * .64, H * .26, 6), (W * .72, H * .30, 6), (W * .60, H * .26, 6)], m2, g, n=48, sub=5, cap=.35)
    for s in (-1, 1):
        box((.012, L * .50, H * .60), (s * W * .497, hl * .16, .004), m2, g, bevel=.0055, seg=4)
        for i in range(9): box((.004, .0052, H * .40), (s * (W * .5 + .005), -hl * .14 + i * .0165, .006), "seam", g, bevel=.001, rot=(.42, 0, 0))
        box((.006, .046, .014), (s * (W * .5 + .0045), hl * .58, .02), "gun", g, bevel=.002)
        eye(g, (s * (W * .5 - .001), -hl * .66, .012), .0125, yaw=s * PI / 2); eye(g, (s * (W * .5 - .001), -hl * .50, .012), .0125, yaw=s * PI / 2)
    # nose: gloss visor, paired vision, FPV camera, landing lights
    sweep([(0, -hl - .018, .012), (0, -hl * .90, .014)], [(W * .72, H * .36, 6), (W * .84, H * .46, 6)], "gloss", g, n=48, sub=3, cap=.35)
    for s in (-1, 1): eye(g, (s * W * .29, -hl - .024, .014), .0135, yaw=s * .12); cyl(.008, .004, (s * W * .22, -hl - .010, -H * .30), "lampw", g, axis="Y")
    lens(g, (0, -hl - .026, .012), .0135, .007, "coatv"); box((.050, .010, .005), (0, -hl - .016, -.024), "led_c", g, bevel=.002)
    box((W * .66, L * .72, .026), (0, 0, -H * .47), m2, g, bevel=.008)
    for s in (-1, 1): sweep([(s * W * .27, -hl * .92, -H * .56), (s * W * .27, hl * .62, -H * .56)], [(.012, .012, 2)], "carbon", g, cap=.3)
    if big:  # rotating lidar and twin GNSS pucks
        lathe([(.034, 0), (.034, .012), (.030, .015), (.030, .038), (.034, .041), (.034, .050), (.028, .056), (.0001, .058)], (0, -hl * .50, H * .52), m2, g); lathe([(.0302, .016), (.0306, .026), (.0302, .037)], (0, -hl * .50, H * .52), "gloss", g)
        for s in (-1, 1): lathe([(.0001, 0), (.030, 0), (.032, .006), (.032, .018), (.026, .026), (.0001, .029)], (s * W * .27, hl * .66, H * .46), m1, g)
        cyl(.010, .016, (0, hl * .1, H * .64), "led_r", g, bevel=.004)
    else:
        box((.060, .075, .030), (0, -hl * .28, H * .64), m2, g, bevel=.01); cyl(.010, .014, (0, hl * .25, H * .62), "led_r", g, bevel=.004)
        for s in (-1, 1): box((.074, .150, .032), (s * .040, hl * .50, H * .56), "slate", g, bevel=.008)
    # arms: hinge block, lock collar, carbon tube, motor pod, rotor
    fx, fy, rx, ry, R = (.425, .335, .385, .355, .300) if big else (.340, .315, .340, .315, .262)
    for s in (-1, 1):
        for (x, y, y0, led, ph, lift) in ((s * fx, -fy, -hl * .66, "led_g", .45 + s * .85, .030), (s * rx, ry, hl * .66, "led_r", 1.2 - s * .6, .022)):
            a = Vector((s * W * .44, y0, .018)); b = Vector((x, y, .018 + lift)); d = b - a; q = lambda t: tuple(a + d * t)
            sweep([q(-.02), q(.15)], [(.062, .058, 5), (.050, .050, 4)], m2, g, sub=4, cap=.4)
            sweep([q(.13), q(.27)], [(.047, .047, 2.2), (.045, .045, 2.2)], m1, g, cap=.3); sweep([q(.17), q(.19)], [(.052, .052, 2)], "gun", g, cap=.3); sweep([q(.24), q(.255)], [(.050, .050, 2)], m2, g, cap=.3)
            sweep([q(.2), q(.97)], [(.034, .034, 2), (.030, .030, 2)], "carbon", g, cap=0)
            sweep([q(.84), q(1.0)], [(.036, .036, 2.4), (.046, .040, 2.6)], m2, g, sub=3, cap=.5)
            cyl(.036, .040, tuple(b + Vector((0, 0, -.002))), m2, g, bevel=.007); rotor(g, tuple(b + Vector((0, 0, .018))), R, .032, .040, m2, ph)
            u = d.normalized(); lp = b + u * .036; box((.010, .024, .014), tuple(lp - Vector((0, 0, .004))), led, g, bevel=.003, rot=(0, 0, math.atan2(u.y, u.x)))
            if not big and y > 0: sweep([tuple(b + Vector((0, 0, -.02))), tuple(b + Vector((0, 0, -.075)))], [(.030, .020, 3), (.022, .012, 3)], m1, g, up=(0, 1, 0), cap=.4)
            if not big and y < 0: cyl(.011, .062, tuple(b + Vector((s * .012, -.044, .022))), "graph", g, bevel=.004)
    # landing gear: raked legs on T-shaped skids
    foot = -.300 if big else -.255; sp = .235 if big else .190; reach = .150 if big else .135; ly = hl * .12
    for s in (-1, 1):
        k = Vector((s * W * .36, ly, -H * .40)); e = Vector((s * sp, ly, foot))
        box((.052, .070, .050), (s * W * .40, ly, -H * .42), m2, g, bevel=.012, rot=(0, -s * .42, 0))
        sweep([k, e], [(.030, .030, 2), (.026, .026, 2)], "carbon", g, up=(0, 1, 0), cap=.2); sweep([k.lerp(e, .22), k.lerp(e, .32)], [(.040, .040, 2)], m1, g, up=(0, 1, 0), cap=.3)
        sweep([(s * sp, ly - .030, foot), (s * sp, ly + .030, foot)], [(.038, .038, 3)], m2, g, cap=.4)
        sweep([(s * sp, ly - reach, foot), (s * sp, ly + reach, foot)], [(.022, .022, 2)], "carbon", g, cap=.2)
        for q in (-1, 1): sweep([(s * sp, ly + q * reach - .022, foot), (s * sp, ly + q * reach + .022, foot)], [(.032, .032, 2.2)], "rubber", g, cap=.6)
    p = l3() if payload == "l3" else h_cam(); p.parent = g; p.location = (0, -hl * .60, -H * .53); return g

def mount(g):
    lathe([(.036, 0), (.036, -.010), (.031, -.014), (.031, -.022), (.034, -.025), (.034, -.034), (.0001, -.034)], (0, 0, 0), "graph", g); lathe([(.0365, -.003), (.0375, -.0055), (.0365, -.008)], (0, 0, 0), "gun", g)

def l3():
    """Survey lidar: yoke, boxy head, wide dark scan window, twin mapping cameras."""
    g = empty("l3"); mount(g); box((.088, .060, .026), (0, .004, -.046), "slate", g, bevel=.009)
    for s in (-1, 1): sweep(bend([(s * .030, .008, -.046), (s * .094, .008, -.050), (s * .094, .002, -.112)], .020), [(.034, .018, 4)], "slate", g, up=(0, 1, 0), n=28, cap=.4); cyl(.021, .014, (s * .101, .002, -.112), "graph", g, axis="X", bevel=.004); cyl(.012, .004, (s * .1085, .002, -.112), "gun", g, axis="X", bevel=.001)
    box((.166, .148, .112), (0, -.002, -.122), "shell", g, bevel=.017, seg=5); box((.169, .096, .076), (0, .016, -.122), "graph", g, bevel=.012, seg=4)
    for i in range(8): box((.120, .003, .004), (0, .0745, -.150 + i * .008), "seam", g, bevel=.0008)
    box((.136, .010, .078), (0, -.0765, -.120), "black", g, bevel=.0045, seg=4); box((.082, .008, .058), (-.022, -.081, -.120), "gloss", g, bevel=.0035, seg=4)
    lathe([(.0255, 0), (.0235, .004), (.018, .0055), (.0001, .006)], (-.022, -.083, -.120), "coatg", g, rot=(PI / 2, 0, 0))
    lens(g, (.046, -.083, -.103), .0165, .009, "coatv"); lens(g, (.046, -.083, -.139), .0135, .008, "coatv")
    box((.112, .092, .010), (0, -.006, -.1795), "black", g, bevel=.004); box((.094, .070, .006), (0, -.006, -.1845), "gloss", g, bevel=.0026); e = empty("lens_pt", (0, -.02, -.187)); e.parent = g   # beam exit
    screws(g, [(x, -.0785, z) for x in (-.063, .063) for z in (-.0765, -.1635)], .0022, "Y"); return g

def h_cam():
    g = empty("cam"); mount(g); box((.076, .056, .022), (0, .004, -.044), "slate", g, bevel=.008)
    sweep(bend([(.020, .008, -.044), (.082, .008, -.048), (.082, 0, -.105)], .018), [(.030, .017, 4)], "slate", g, up=(0, 1, 0), n=28, cap=.4); cyl(.019, .014, (.088, 0, -.105), "graph", g, axis="X", bevel=.004)
    box((.140, .108, .104), (0, 0, -.108), "slate", g, bevel=.018, seg=5); box((.126, .008, .090), (0, -.055, -.108), "gloss", g, bevel=.0036, seg=4)
    for x, z, r, k in ((-.030, .018, .021, "coatv"), (.032, .020, .016, "coatg"), (-.030, -.026, .014, "coatg"), (.030, -.022, .021, "ir")): lens(g, (x, -.062, -.108 + z), r, .010, k)
    return g

def elios(name="elios3"):
    """Confined-space quad inside a geodesic carbon cage."""
    g = empty(name); R = .240; sq = .80
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=R)
    V = [Vector((v.co.x, v.co.y, v.co.z * sq)) for v in bm.verts]; E = [(e.verts[0].index, e.verts[1].index) for e in bm.edges]; bm.free()
    front = Vector((0, -1, -.05)).normalized(); gone = {i for i, v in enumerate(V) if v.normalized().dot(front) > .955}
    for a, b in E:
        if a not in gone and b not in gone: tube([V[a], V[b]], .0030, "carbon", g, 10)
    for i, v in enumerate(V):
        if i in gone: continue
        lathe([(.0085, -.004), (.0090, 0), (.0080, .0035), (.0001, .0045)], v, "black", g, n=20, rot=v.normalized().to_track_quat("Z", "Y").to_euler())
    sweep([(0, -.115, .0), (0, -.05, .004), (0, .06, .006), (0, .125, .004)], [(.062, .052, 4), (.084, .072, 4.5), (.084, .076, 4.5), (.060, .054, 4)], "shell", g, n=48, sub=6, cap=.4)
    box((.060, .110, .020), (0, .035, .045), "graph", g, bevel=.007); box((.050, .090, .022), (0, .02, -.040), "graph", g, bevel=.007)
    sweep([(-.105, -.118, .030), (0, -.142, .034), (.105, -.118, .030)], [(.020, .022, 4)], "graph", g, sub=6, cap=.4)
    for s in (-1, 1):
        for i in range(3): box((.022, .006, .013), (s * (.040 + i * .025), -.1475 + i * .0075, .032), "lampw", g, bevel=.003, rot=(0, 0, s * .17))
    box((.062, .044, .052), (0, -.140, -.008), "slate", g, bevel=.012, seg=5); lens(g, (-.010, -.167, -.004), .0165, .008, "coatv"); lens(g, (.019, -.166, .006), .0075, .005, "ir")
    lathe([(.026, 0), (.026, .010), (.0235, .012), (.0235, .036), (.026, .038), (.026, .046), (.0001, .049)], (0, .080, .050), "graph", g); lathe([(.0238, .013), (.0242, .024), (.0238, .035)], (0, .080, .050), "gloss", g)
    for s in (-1, 1):
        for q in (-1, 1):
            x, y = s * .118, q * .100 + .005; sweep([(s * .032, q * .040 + .01, .004), (x, y, 0)], [(.026, .020, 3), (.018, .014, 3)], "carbon", g, cap=.3)
            cyl(.0165, .020, (x, y, -.002), "graph", g, bevel=.003); rotor(g, (x, y, .004), .068, .0145, .020, "graph", .4 + s + q * .5)
            sweep([(x, y, 0), (x * 1.42, y * 1.42, 0)], [(.012, .010, 3), (.008, .007, 3)], "carbon", g, cap=.3)
    return g

AIRCRAFT = {
    "m4td": lambda: compact("m4td"),
    "m3td": lambda: compact("m3td", L=.27, W=.104, H=.082, front=(.185, .150), rear=(.165, .165), R=.125, m1="shell_lt", m2="slate", cam="m3"),
    "mavic3": lambda: compact("mavic3", L=.232, W=.098, H=.074, front=(.160, .130), rear=(.135, .145), R=.118, m1="slate", m2="graph", cam="mav", rtk=False, legs=False),
    "m400": lambda: heavy("m400"), "m300": lambda: heavy("m300", big=False), "elios3": elios, "m400l3": lambda: heavy("m400l3", payload="l3")}

# ---------- docks ----------
def prism(pts, y0, y1, m, p, bevel):
    n = len(pts); return mesh([(x, y, z) for y in (y0, y1) for x, z in pts], [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)], m, p, fix=True, bevel=bevel)

def dock3():
    """Tall graphite weather dock with deep clamshell covers swung out to each side."""
    g = empty("dock3"); W, D, H = .66, .74, .50
    box((W + .10, D + .06, .045), (0, 0, .0225), "dock_d", g, bevel=.012); box((W, D, H), (0, 0, .045 + H / 2), "dock_d", g, bevel=.030, seg=6)
    box((W - .085, .010, H - .115), (0, -D / 2 - .0005, .045 + H / 2 - .012), "seam", g, bevel=.004); box((W - .10, .016, H - .13), (0, -D / 2 - .003, .045 + H / 2 - .012), "dock_d", g, bevel=.0065)
    for i in range(9): box((W * .52, .008, .008), (0, -D / 2 - .010, .125 + i * .019), "seam", g, bevel=.002)
    box((.018, .008, .11), (W * .355, -D / 2 - .014, .36), "gun", g, bevel=.0035); box((W * .30, .006, .008), (0, -D / 2 - .010, .455), "led_c", g, bevel=.002)
    for s in (-1, 1):
        for i in range(8): box((.008, .15, .009), (s * (W / 2 + .001), .16, .12 + i * .021), "seam", g, bevel=.002)
        box((.03, D * .86, .05), (s * (W / 2 + .004), 0, .045 + H - .05), "gun", g, bevel=.008)
    top = .045 + H
    box((W - .05, D - .07, .012), (0, 0, top + .002), "pad", g, bevel=.005); box((W - .11, D - .13, .010), (0, 0, top + .007), "black", g, bevel=.004)
    lathe([(.155, 0), (.155, .0035), (.147, .0035), (.147, 0)], (0, 0, top + .0115), "shell_lt", g); box((.05, .012, .003), (0, 0, top + .0135), "shell_lt", g, bevel=.001); box((.012, .05, .003), (0, 0, top + .0135), "shell_lt", g, bevel=.001)
    for q in (-1, 1): box((W - .14, .022, .026), (0, q * .235, top + .022), "gun", g, bevel=.006); box((.022, D - .22, .020), (q * .235, 0, top + .018), "gun", g, bevel=.006)
    for s in (-1, 1):
        c = empty("cover", (s * (W / 2 + .030), 0, .345)); c.parent = g; c.rotation_euler = (0, s * math.radians(103), 0); w, d, h, t = W / 2 + .012, D + .012, .27, .022
        out = [(0, 0), (0, h * .62), (.055, h * .93), (.12, h), (w, h)]; inn = [(w, h - t), (.125, h - t), (.07, h * .93 - t * .8), (t, h * .60), (t, 0)]
        prism([(-s * x, z) for x, z in out + inn], -d / 2, d / 2, "dock_l", c, .006)
        side = [(t * .5, 0), (t * .5, h * .60), (.065, h * .92 - t * .5), (.12, h - t * .5), (w - .002, h - t * .5), (w - .002, 0)]
        for q in (-1, 1): prism([(-s * x, z) for x, z in side], q * (d / 2 - .011) - .011, q * (d / 2 - .011) + .011, "dock_l", c, .004)
        box((w * .62, d * .72, .006), (-s * w * .60, 0, h - t - .002), "dock_d", c, bevel=.002)
        # full-length hinge barrel, dark gasket lip, and lift arms tying each cover to the base
        cyl(.017, D * .92, (s * (W / 2 + .018), 0, .335), "gun", g, axis="Y", bevel=.003); [cyl(.024, .07, (s * (W / 2 + .018), y, .335), "dock_d", g, axis="Y", bevel=.004) for y in (-.26, 0, .26)]
        box((.030, D * .92, .060), (s * (W / 2 + .004), 0, .315), "dock_d", g, bevel=.008); box((.014, d - .006, .016), (-s * (w + .003), 0, h - .012), "rubber", c, bevel=.004)
        for q in (-1, 1):
            y = q * (d / 2 + .010); box((.012, .012, h - .06), (-s * (w + .001), q * (d / 2 - .014), h / 2 - .02), "rubber", c, bevel=.004)
            sweep([(s * (W / 2 - .085), y, .225), (s * (W / 2 + .015), y, .36), (s * (W / 2 + .105), y, .47)], [(.014, .040, 5), (.014, .046, 5), (.014, .036, 5)], "gun", g, up=(0, 1, 0), sub=5, cap=.3); cyl(.026, .020, (s * (W / 2 - .085), y, .225), "alu", g, axis="Y", bevel=.004); cyl(.022, .020, (s * (W / 2 + .105), y, .47), "alu", g, axis="Y", bevel=.004)
    tube(bend([(W * .30, D / 2 - .05, .30), (W * .30, D / 2 + .05, .30), (W * .30, D / 2 + .05, 1.02)], .03), .011, "gun", g); lathe([(.0001, 0), (.030, 0), (.034, .02), (.034, .06), (.0001, .085)], (W * .30, D / 2 + .05, 1.02), "shell_lt", g)
    return g

def dock2():
    """Lower, lighter dock: squat rounded cabinet with shallow lids folded right out."""
    g = empty("dock2"); W, D, H = .60, .60, .36
    for x in (-1, 1):
        for y in (-1, 1): cyl(.026, .05, (x * W * .40, y * D * .40, .025), "rubber", g)
    box((W, D, H), (0, 0, .05 + H / 2), "dock_w", g, bevel=.045, seg=7); box((W + .012, D + .012, .040), (0, 0, .05 + H - .045), "dock_d", g, bevel=.012)
    box((W * .56, .010, H * .48), (0, -D / 2 - .001, .185), "dock_d", g, bevel=.0045)
    for i in range(7): box((W * .48, .008, .010), (0, -D / 2 - .005, .118 + i * .022), "seam", g, bevel=.002)
    box((.10, .006, .008), (0, -D / 2 - .003, .305), "led_c", g, bevel=.002); top = .05 + H
    for s in (-1, 1):
        for i in range(6): box((.008, D * .44, .009), (s * (W / 2 + .001), 0, .13 + i * .024), "seam", g, bevel=.002)
    box((W - .06, D - .06, .012), (0, 0, top + .002), "pad", g, bevel=.005); lathe([(.150, 0), (.150, .004), (.138, .004), (.138, 0)], (0, 0, top + .008), "yellow", g); lathe([(.06, 0), (.06, .004), (.05, .004), (.05, 0)], (0, 0, top + .008), "yellow", g)
    for q in (-1, 1): box((W - .12, .018, .020), (0, q * .20, top + .016), "gun", g, bevel=.005)
    for s in (-1, 1):
        c = empty("lid", (s * (W / 2 + .004), 0, top - .004)); c.parent = g; c.rotation_euler = (0, s * math.radians(118), 0); w = W / 2 + .004
        box((w, D + .008, .060), (-s * w / 2, 0, .052), "dock_w", c, bevel=.026, seg=6); box((w - .05, D - .05, .012), (-s * w / 2, 0, .020), "dock_d", c, bevel=.005)
        for y in (-.2, .2): cyl(.012, .06, (0, y, .006), "gun", c, axis="Y")
    x, y = -W * .42, D / 2 - .03; tube([(x, y, top), (x, y, top + .42)], .008, "gun", g); cyl(.022, .035, (x, y, top + .43), "dock_w", g, bevel=.006)
    for i in range(3): a = i * 2 * PI / 3; q = (x + .055 * math.cos(a), y + .055 * math.sin(a), top + .36); tube([(x, y, top + .36), q], .003, "gun", g); lathe([(.014, 0), (.010, .012), (.0001, .015)], q, "black", g, n=20)
    return g

# ---------- plant kit (metres) ----------
def ibeam(a, b, s, m="beam", p=None, web=.18):
    A, B = Vector(a), Vector(b); d = B - A; L = d.length; t = s * web * .5
    pr = [(-s / 2, -s / 2), (s / 2, -s / 2), (s / 2, -s / 2 + t), (t / 2, -s / 2 + t), (t / 2, s / 2 - t), (s / 2, s / 2 - t), (s / 2, s / 2), (-s / 2, s / 2), (-s / 2, s / 2 - t), (-t / 2, s / 2 - t), (-t / 2, -s / 2 + t), (-s / 2, -s / 2 + t)]
    n = 12; o = mesh([(x, y, z) for z in (-L / 2, L / 2) for x, y in pr], [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], m, p, smooth=20)
    o.location = (A + B) / 2; o.rotation_euler = d.to_track_quat("Z", "Y").to_euler(); return o

def rail(pts, p=None, h=1.05, m="yellow", gap=1.5, r=.032):
    Q = [Vector(q) for q in pts]
    for k in (h, h * .52): tube([q + Vector((0, 0, k)) for q in Q], r, m, p, 8)
    for a, b in zip(Q, Q[1:]):
        n = max(1, round((b - a).length / gap))
        for i in range(n + 1): q = a.lerp(b, i / n); tube([q, q + Vector((0, 0, h))], r, m, p, 8)

def lampost(loc, p=None, m="lamp"): return lathe([(.0001, .12), (.09, .1), (.13, 0), (.09, -.1), (.0001, -.13)], loc, m, p, n=12)
def grating(x0, x1, y0, y1, z, p=None): return box((x1 - x0, y1 - y0, .09), ((x0 + x1) / 2, (y0 + y1) / 2, z), "steel", p, bevel=.01)

def vessel_h(loc, r, L, m="pipew", p=None, axis=0):
    g = empty("vh", loc); g.parent = p; g.rotation_euler = (0, 0, axis); k = [(max(.0001, r * math.sin(PI / 2 * i / 8)), L / 2 + r * .5 * math.cos(PI / 2 * i / 8)) for i in range(9)]
    lathe([(a, -b) for a, b in k] + k[::-1], (0, 0, 0), m, g, rot=(0, PI / 2, 0))
    for s in (-1, 1): box((.35, r * 1.5, r * 1.3), (s * L * .32, 0, -r * 1.1), "conc", g, bevel=.03); lathe([(r * 1.01, -.06), (r * 1.03, -.06), (r * 1.03, .06), (r * 1.01, .06)], (s * L * .32, 0, 0), "steel", g, rot=(0, PI / 2, 0))
    cyl(.35, .5, (0, 0, r + .15), m, g, bevel=.02); return g

def column(loc, r, H, p=None, m="pipew", decks=4, lamps=True, seed=0):
    g = empty("col", loc); g.parent = p; rn = random.Random(seed)
    lathe([(r * 1.25, 0), (r * 1.25, .5), (r, 1.4), (r, H * .62), (r * .8, H * .66), (r * .8, H - .4), (r * .6, H), (.0001, H + r * .25)], (0, 0, 0), m, g, n=40); tube([(0, 0, H), (0, 0, H + 1.6)], r * .16, "steel", g)
    for i in range(int(H * .6 / 2.2)): lathe([(r * 1.0, 0), (r * 1.03, .03), (r * 1.0, .06)], (0, 0, 2 + i * 2.2), "steel", g, n=40)
    for i in range(decks):
        z = H * (.25 + .7 * i / max(1, decks - 1)); rr = r * (1 if z < H * .62 else .8); a0 = rn.random() * 6; R = rr + 1.0
        lathe([(rr, 0), (R, 0), (R, .09), (rr, .09)], (0, 0, z), "steel", g, n=32); rail([(R * math.cos(a0 + t * 5.4 / 16), R * math.sin(a0 + t * 5.4 / 16), z + .09) for t in range(17)], g, gap=9, r=.04)
        if lamps: lampost((R * math.cos(a0 + 1), R * math.sin(a0 + 1), z + 1.3), g); lampost((R * math.cos(a0 + 4), R * math.sin(a0 + 4), z + 1.3), g)
    for s in (0, 1): a = rn.random() * 6; c, q = math.cos(a), math.sin(a); tube(bend([(c * r * .7, q * r * .7, H - .3), (c * (r + .55), q * (r + .55), H - .3), (c * (r + .55), q * (r + .55), .8), (c * (r + 3), q * (r + 3), .8)], .5), .16 + .08 * s, "pipe", g)
    for y in (-.22, .22): tube([(r * 1.35 + .1, y, 0), (r * 1.35 + .1, y, H * .9)], .03, "yellow", g, 8)
    return g

def tank(loc, R, H, p=None, stair=True, a0=-2.4, lamps=True, cone=.10):
    g = empty("tank", loc); g.parent = p; pr = [(R * 1.03, 0), (R * 1.03, .12), (R, .12)]
    for i in range(1, 7): z = H * i / 7; pr += [(R, z - .02), (R * 1.0025, z), (R, z + .02)]
    lathe(pr + [(R, H), (R * 1.012, H), (R * 1.012, H + .10), (R * .99, H + .12)], (0, 0, 0), "tank", g, n=128); lathe([(R * .99, H + .12), (R * .5, H + .12 + R * cone * .55), (.0001, H + .12 + R * cone)], (0, 0, 0), "tankroof", g, n=96)
    rail([(R * .985 * math.cos(2 * PI * i / 72), R * .985 * math.sin(2 * PI * i / 72), H + .1) for i in range(73)], g, gap=9, r=.035)
    cyl(.35, .5, (0, 0, H + R * cone + .3), "steel", g, bevel=.03); cyl(.45, .35, (R * .55, 0, H + R * cone * .55), "steel", g, bevel=.03)
    for i in range(24): a = 2 * PI * i / 24; tube([(R * .985 * math.cos(a), R * .985 * math.sin(a), H + .1), (.4 * math.cos(a), .4 * math.sin(a), H + .13 + R * cone)], .035, "steel", g, 6)
    if stair:
        n = int(H / .24); da = (H * 1.25) / R; Rm = R + .55; rr = R + 1.02
        for i in range(n): a = a0 + da * i / n; box((.95, .30, .05), (Rm * math.cos(a), Rm * math.sin(a), .2 + H * i / n), "steel", g, bevel=.005, rot=(0, 0, a))
        sw = [(rr * math.cos(a0 + da * i / 40), rr * math.sin(a0 + da * i / 40), .2 + H * i / 40) for i in range(41)]; tube(sw, .06, "yellow", g, 8)
        for k in (.55, 1.05): tube([(x, y, z + k) for x, y, z in sw], .035, "yellow", g, 8)
        for x, y, z in sw[::3]: tube([(x, y, z), (x, y, z + 1.05)], .03, "yellow", g, 6)
        a = a0 + da; box((1.6, 1.6, .08), (Rm * math.cos(a + .06), Rm * math.sin(a + .06), H + .1), "steel", g, bevel=.01, rot=(0, 0, a))
    cyl(.42, .3, (R * math.cos(a0 + 2.2), R * math.sin(a0 + 2.2), 1.1), "steel", g, rot=(0, PI / 2, a0 + 2.2))
    if lamps:
        for k in (0, 1.1, 2.4, 4): lampost(((R + .2) * math.cos(a0 + k), (R + .2) * math.sin(a0 + k), H + 1.35), g)
    return g

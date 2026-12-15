"""Author the Fenice view model, colosseum, and goal spires in Blender.

    blender --background --python scripts/build-world.py

Blender is Z-up. glTF export (Y-up) maps Blender (x, y, z) to Three.js (x, z, -y),
so a Three.js point (x, y, z) is built at Blender (x, -z, y).
Meshes are original. Leather, wood, and stone maps are assigned at runtime from the CC0 set.
"""

from __future__ import annotations

import math
import os

import bpy
import bmesh

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'public', 'models'))
TAU = math.pi * 2


def t3(x: float, y: float, z: float) -> tuple[float, float, float]:
    return (x, -z, y)


def clear() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def activate(obj: bpy.types.Object) -> None:
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def join(objects: list[bpy.types.Object], name: str) -> bpy.types.Object:
    objects = [obj for obj in objects if obj]
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    return obj


def fuse(objects: list[bpy.types.Object], name: str, voxel: float) -> bpy.types.Object:
    obj = join(objects, name)
    activate(obj)
    mod = obj.modifiers.new('Remesh', 'REMESH')
    mod.mode = 'VOXEL'
    mod.voxel_size = voxel
    mod.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    smooth = obj.modifiers.new('Smooth', 'SMOOTH')
    smooth.iterations = 5
    smooth.factor = 0.6
    bpy.ops.object.modifier_apply(modifier=smooth.name)
    return obj


def sphere(loc: tuple[float, float, float], radius: float, scale=(1.0, 1.0, 1.0)) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=radius, location=loc)
    obj = bpy.context.object
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    return obj


def curve_tube(points: list[tuple[float, float, float]], radius: float) -> bpy.types.Object:
    curve = bpy.data.curves.new('tube', 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 3
    curve.resolution_u = 8
    spline = curve.splines.new('POLY')
    spline.points.add(len(points) - 1)
    for i, point in enumerate(points):
        spline.points[i].co = (point[0], point[1], point[2], 1.0)
    obj = bpy.data.objects.new('Tube', curve)
    bpy.context.collection.objects.link(obj)
    activate(obj)
    bpy.ops.object.convert(target='MESH')
    return bpy.context.object


def lathe(tail, tip, profile: list[tuple[float, float]], sides: int = 20) -> bpy.types.Object:
    ax = [tip[i] - tail[i] for i in range(3)]
    span = math.sqrt(sum(v * v for v in ax)) or 1
    ax = [v / span for v in ax]
    up = (0.0, 1.0, 0.0)
    if abs(ax[0] * up[0] + ax[1] * up[1] + ax[2] * up[2]) > 0.9:
        up = (1.0, 0.0, 0.0)
    sx = ax[1] * up[2] - ax[2] * up[1]
    sy = ax[2] * up[0] - ax[0] * up[2]
    sz = ax[0] * up[1] - ax[1] * up[0]
    sl = math.sqrt(sx * sx + sy * sy + sz * sz) or 1
    sx, sy, sz = sx / sl, sy / sl, sz / sl
    ux = sy * ax[2] - sz * ax[1]
    uy = sz * ax[0] - sx * ax[2]
    uz = sx * ax[1] - sy * ax[0]
    mesh = bpy.data.meshes.new('Lathe')
    obj = bpy.data.objects.new('Lathe', mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    rings = []
    for t, radius in profile:
        center = [tail[i] + (tip[i] - tail[i]) * t for i in range(3)]
        ring = []
        for i in range(sides):
            ang = i / sides * TAU
            c, s = math.cos(ang), math.sin(ang)
            p = (
                center[0] + (sx * c + ux * s) * radius,
                center[1] + (sy * c + uy * s) * radius,
                center[2] + (sz * c + uz * s) * radius,
            )
            ring.append(bm.verts.new(t3(*p)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            bm.faces.new((a[i], b[i], b[j], a[j]))
    bm.to_mesh(mesh)
    bm.free()
    return obj


def cylinder(a: tuple[float, float, float], b: tuple[float, float, float], radius: float, verts=12) -> bpy.types.Object:
    ax, ay, az = a
    bx, by, bz = b
    dx, dy, dz = bx - ax, by - ay, bz - az
    length = math.sqrt(dx * dx + dy * dy + dz * dz) or 0.001
    mid = ((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2)
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=length, location=mid)
    obj = bpy.context.object
    obj.rotation_mode = 'QUATERNION'
    up = (0.0, 0.0, 1.0)
    direction = (dx / length, dy / length, dz / length)
    quat = direction_quat(up, direction)
    obj.rotation_quaternion = quat
    return obj


def direction_quat(a, b):
    ax, ay, az = a
    bx, by, bz = b
    cx, cy, cz = ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx
    dot = max(-1.0, min(1.0, ax * bx + ay * by + az * bz))
    if dot > 0.9999:
        return (1.0, 0.0, 0.0, 0.0)
    if dot < -0.9999:
        return (0.0, 1.0, 0.0, 0.0)
    w = 1.0 + dot
    length = math.sqrt(cx * cx + cy * cy + cz * cz + w * w)
    return (w / length, cx / length, cy / length, cz / length)


def glove(origin, axis, up, side_sign: float) -> list[bpy.types.Object]:
    ax, ay, az = axis
    length = math.sqrt(ax * ax + ay * ay + az * az) or 1
    ax, ay, az = ax / length, ay / length, az / length
    ux, uy, uz = up
    ul = math.sqrt(ux * ux + uy * uy + uz * uz) or 1
    ux, uy, uz = ux / ul, uy / ul, uz / ul
    sx = ay * uz - az * uy
    sy = az * ux - ax * uz
    sz = ax * uy - ay * ux
    sl = math.sqrt(sx * sx + sy * sy + sz * sz) or 1
    sx, sy, sz = sx / sl * side_sign, sy / sl * side_sign, sz / sl * side_sign

    def at(along, lateral, lift):
        lateral += 0.034
        return t3(
            origin[0] + ax * along + sx * lateral + ux * lift,
            origin[1] + ay * along + sy * lateral + uy * lift,
            origin[2] + az * along + sz * lateral + uz * lift,
        )

    parts = [
        cylinder(at(-0.1, 0.0, 0.02), at(-0.045, 0.0, 0.032), 0.034, 16),
        sphere(at(-0.01, 0.0, 0.042), 0.03, (1.45, 1.2, 0.7)),
    ]
    for finger in range(4):
        lateral = (finger - 1.5) * 0.02
        parts.append(sphere(at(0.02, lateral, 0.058), 0.012, (0.85, 0.75, 0.7)))
        parts.append(curve_tube([
            at(0.01, lateral, 0.056),
            at(0.045, lateral, 0.06),
            at(0.08, lateral, 0.04),
            at(0.07, lateral * 0.35, 0.01),
        ], 0.01))
        parts.append(sphere(at(0.078, lateral, 0.042), 0.012, (0.9, 0.8, 0.75)))
    parts.append(sphere(at(-0.01, 0.042, 0.034), 0.014, (1.05, 0.7, 0.65)))
    parts.append(curve_tube([
        at(-0.02, 0.036, 0.034),
        at(0.015, 0.055, 0.016),
        at(0.03, 0.034, 0.0),
    ], 0.011))
    return parts


def build_broom() -> None:
    clear()
    tail = (-0.742, -0.568, 0.45)
    tip = (0.15, 0.074, -0.371)
    axis = (tip[0] - tail[0], tip[1] - tail[1], tip[2] - tail[2])
    span = math.sqrt(sum(v * v for v in axis)) or 1
    direction = tuple(v / span for v in axis)

    def along(t):
        return tuple(tail[i] + axis[i] * t for i in range(3))

    wood = lathe(tail, along(0.9), [(0.0, 0.011), (0.35, 0.01), (0.7, 0.0095), (0.92, 0.0085), (1.0, 0.008)])
    wood.name = 'Wood'
    sleeve = along(0.9)
    gold_body = lathe(
        sleeve,
        tip,
        [
            (0.0, 0.016),
            (0.1, 0.034),
            (0.18, 0.04),
            (0.32, 0.032),
            (0.7, 0.034),
            (0.88, 0.028),
            (1.0, 0.016),
        ],
    )
    ax, ay, az = direction
    ux, uy, uz = -0.02, 0.28, 0.42
    ul = math.sqrt(ux * ux + uy * uy + uz * uz) or 1
    ux, uy, uz = ux / ul, uy / ul, uz / ul
    sx = ay * uz - az * uy
    sy = az * ux - ax * uz
    sz = ax * uy - ay * ux
    sl = math.sqrt(sx * sx + sy * sy + sz * sz) or 1
    sx, sy, sz = sx / sl, sy / sl, sz / sl
    scrolls = [gold_body]

    def around(t, ang, radius):
        center = along(t)
        c, s = math.cos(ang), math.sin(ang)
        return t3(
            center[0] + (sx * c + ux * s) * radius,
            center[1] + (sy * c + uy * s) * radius,
            center[2] + (sz * c + uz * s) * radius,
        )

    for i in range(4):
        ang = -0.7 + i * 0.45
        scrolls.append(curve_tube([
            around(0.93, ang, 0.03),
            around(0.955, ang + 0.55, 0.042),
            around(0.975, ang + 0.1, 0.034),
            around(0.99, ang - 0.25, 0.024),
        ], 0.008))
        scrolls.append(curve_tube([
            around(0.94, ang + 0.2, 0.028),
            around(0.96, ang - 0.35, 0.04),
            around(0.985, ang + 0.15, 0.026),
        ], 0.006))
    gold = join(scrolls, 'Gold')
    up = (-0.02, 0.28, 0.42)
    right = join(glove(along(0.88), direction, up, 1), 'GloveR')
    left = join(glove(along(0.76), direction, up, -1), 'GloveL')
    join([right, left], 'Leather')
    bristle_bits = []
    for i in range(14):
        ang = i / 14 * TAU
        start = t3(tail[0] + math.cos(ang) * 0.01, tail[1], tail[2] + math.sin(ang) * 0.01)
        end = t3(tail[0] + math.cos(ang) * 0.06, tail[1] - 0.02, tail[2] + math.sin(ang) * 0.05 + 0.12)
        bristle_bits.append(cylinder(start, end, 0.004, 4))
    join(bristle_bits, 'Bristle')
    export(os.path.join(ROOT, 'broom.glb'))


def ellipse(angle: float, rx: float, rz: float) -> tuple[float, float]:
    return (math.cos(angle) * rx, math.sin(angle) * rz)


def outward(angle: float, rx: float, rz: float) -> tuple[float, float]:
    nx = math.cos(angle) / (rx * rx)
    nz = math.sin(angle) / (rz * rz)
    length = math.hypot(nx, nz) or 1
    return (nx / length, nz / length)


def place_cube(center, size, yaw: float) -> bpy.types.Object:
    loc = t3(*center)
    width, height, depth = size
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.scale = (width, depth, height)
    obj.rotation_euler[2] = yaw
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    return obj


def wall_ring(rx: float, rz: float, y0: float, y1: float, thick: float, segs: int = 96) -> bpy.types.Object:
    """Continuous elliptical wall. Vertices are written in Blender space via t3."""
    mesh = bpy.data.meshes.new('Wall')
    obj = bpy.data.objects.new('Wall', mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    rows = []
    for i in range(segs + 1):
        angle = i / segs * TAU
        ix, iz = ellipse(angle, rx, rz)
        nx, nz = outward(angle, rx, rz)
        ox, oz = ix + nx * thick, iz + nz * thick
        rows.append([
            bm.verts.new(t3(ix, y0, iz)),
            bm.verts.new(t3(ix, y1, iz)),
            bm.verts.new(t3(ox, y1, oz)),
            bm.verts.new(t3(ox, y0, oz)),
        ])
    uv = bm.loops.layers.uv.new('UVMap')
    bm.verts.index_update()
    span = (rx + rz) * 0.5
    tile = 6.5
    around = TAU * span / tile
    for i in range(segs):
        a, b = rows[i], rows[i + 1]
        u0 = (i / segs) * around
        u1 = ((i + 1) / segs) * around
        left = {vert.index for vert in a}
        faces = [
            bm.faces.new((a[0], b[0], b[1], a[1])),
            bm.faces.new((a[2], a[3], b[3], b[2])),
            bm.faces.new((a[1], b[1], b[2], a[2])),
        ]
        for face in faces:
            for loop in face.loops:
                height = loop.vert.co.z
                u = u0 if loop.vert.index in left else u1
                loop[uv].uv = (u, (height - y0) / tile)
    bm.to_mesh(mesh)
    bm.free()
    return obj


def arch_story(rx: float, rz: float, y0: float, y1: float, bays: int) -> list[bpy.types.Object]:
    """Bevelled arch mouldings and round piers. No boxes."""
    parts = []
    story_h = y1 - y0
    for i in range(bays):
        a0 = i / bays * TAU
        a1 = (i + 1) / bays * TAU
        mid = (a0 + a1) / 2
        x, z = ellipse(mid, rx, rz)
        nx, nz = outward(mid, rx, rz)
        tx, tz = -nz, nx
        inset = 2.6
        x, z = x - nx * inset, z - nz * inset
        width = math.hypot(ellipse(a1, rx, rz)[0] - ellipse(a0, rx, rz)[0], ellipse(a1, rx, rz)[1] - ellipse(a0, rx, rz)[1])
        arch_r = max(2.2, width * 0.3)
        spring = y0 + max(2.4, story_h * 0.34)
        pa = a0 + (a1 - a0) * 0.1
        pier = ellipse(pa, rx, rz)
        px, pz = pier[0] - nx * inset, pier[1] - nz * inset
        parts.append(cylinder(t3(px, y0, pz), t3(px, y1, pz), 0.95, 12))
        pts = []
        for step in range(14):
            ang = math.pi * step / 13
            pts.append(t3(x + tx * math.cos(ang) * arch_r, spring + math.sin(ang) * arch_r, z + tz * math.cos(ang) * arch_r))
        parts.append(curve_tube(pts, 0.55))
    return parts


def arch_mouths(rx: float, rz: float, y0: float, y1: float, bays: int) -> bpy.types.Object:
    """Dark opening behind each arch so the pier-and-arch silhouette reads."""
    mesh = bpy.data.meshes.new('Void')
    obj = bpy.data.objects.new('Void', mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    story_h = y1 - y0
    for i in range(bays):
        a0 = i / bays * TAU
        a1 = (i + 1) / bays * TAU
        mid = (a0 + a1) / 2
        x, z = ellipse(mid, rx, rz)
        nx, nz = outward(mid, rx, rz)
        tx, tz = -nz, nx
        inset = 1.15
        x, z = x - nx * inset, z - nz * inset
        width = math.hypot(ellipse(a1, rx, rz)[0] - ellipse(a0, rx, rz)[0], ellipse(a1, rx, rz)[1] - ellipse(a0, rx, rz)[1])
        arch_r = max(1.7, width * 0.24)
        spring = y0 + max(2.6, story_h * 0.42)
        bl = bm.verts.new(t3(x + tx * arch_r, y0 + 0.15, z + tz * arch_r))
        br = bm.verts.new(t3(x - tx * arch_r, y0 + 0.15, z - tz * arch_r))
        tr = bm.verts.new(t3(x - tx * arch_r, spring, z - tz * arch_r))
        tl = bm.verts.new(t3(x + tx * arch_r, spring, z + tz * arch_r))
        bm.faces.new((bl, br, tr, tl))
        prev = tl
        for step in range(1, 9):
            ang = math.pi * step / 8
            nxt = bm.verts.new(t3(
                x + tx * math.cos(ang) * arch_r,
                spring + math.sin(ang) * arch_r,
                z + tz * math.cos(ang) * arch_r,
            ))
            bm.faces.new((tr, prev, nxt))
            prev = nxt
    bm.to_mesh(mesh)
    bm.free()
    return obj


def banner(angle: float, rx: float, rz: float, top: float, height: float, width: float) -> bpy.types.Object:
    x, z = ellipse(angle, rx, rz)
    nx, nz = outward(angle, rx, rz)
    cx, cz = x - nx * 2.4, z - nz * 2.4
    tx, tz = -nz, nx
    y0, y1 = top, top - height
    mesh = bpy.data.meshes.new('Banner')
    obj = bpy.data.objects.new('Banner', mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    coords = [
        t3(cx - tx * width, y0, cz - tz * width),
        t3(cx + tx * width, y0, cz + tz * width),
        t3(cx + tx * width, y1, cz + tz * width),
        t3(cx - tx * width, y1, cz - tz * width),
    ]
    verts = [bm.verts.new(c) for c in coords]
    face = bm.faces.new(verts)
    uv = bm.loops.layers.uv.new('UVMap')
    for loop, pair in zip(face.loops, ((0, 1), (1, 1), (1, 0), (0, 0))):
        loop[uv].uv = pair
    bm.to_mesh(mesh)
    bm.free()
    return obj


def spire(x: float, z: float, crown: float, ring: float) -> tuple[list[bpy.types.Object], list[bpy.types.Object]]:
    foot = crown - ring - 0.35
    base = cylinder(t3(x, 0, z), t3(x, 1.6, z), 2.1, 16)
    shaft = cylinder(t3(x, 1.6, z), t3(x, foot - 1.1, z), 1.15, 14)
    capital = cylinder(t3(x, foot - 1.1, z), t3(x, foot, z), 1.7, 14)
    neck = cylinder(t3(x, foot, z), t3(x, crown - ring, z), 0.28, 10)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=ring,
        minor_radius=0.48,
        major_segments=48,
        minor_segments=14,
        location=t3(x, crown, z),
    )
    ring_obj = bpy.context.object
    ring_obj.rotation_euler = (math.radians(90), 0, 0)
    bpy.ops.object.transform_apply(rotation=True)
    return [base, shaft, capital], [neck, ring_obj]


def crowd_cards() -> bpy.types.Object:
    mesh = bpy.data.meshes.new('Crowd')
    obj = bpy.data.objects.new('Crowd', mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    color = bm.loops.layers.color.new('Color')
    uv = bm.loops.layers.uv.new('UVMap')
    bays, steps, per = 56, 7, 5
    for s in range(steps):
        rx = 34.0 + s * 1.9
        rz = 46.0 + s * 2.5
        y = 2.4 + s * 1.25
        for bay in range(bays):
            for k in range(per):
                a = (bay + (k + 0.5) / per) / bays * TAU
                nx, nz = outward(a, rx, rz)
                px, pz = ellipse(a, rx, rz)
                cx, cz = px - nx * 0.35, pz - nz * 0.35
                tx, tz = -nz, nx
                tint = ((0.78, 0.16, 0.18, 1), (0.86, 0.62, 0.28, 1), (0.9, 0.82, 0.68, 1), (0.55, 0.18, 0.16, 1))[(bay + k + s) % 4]
                for quad, lift, half_w, half_h in ((0, 0.95, 0.28, 0.95),):
                    corners = []
                    for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                        wx = cx + tx * su * half_w - nx * 0.05
                        wz = cz + tz * su * half_w - nz * 0.05
                        wy = y + lift + sv * half_h
                        corners.append(bm.verts.new(t3(wx, wy, wz)))
                    face = bm.faces.new(corners)
                    for loop, pair in zip(face.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
                        loop[uv].uv = pair
                        loop[color] = tint
    bm.to_mesh(mesh)
    bm.free()
    return obj


def build_colosseum() -> None:
    clear()
    stone = []
    timber = []
    rx, rz = 50.0, 68.0
    stone.append(wall_ring(rx, rz, 0.0, 11.0, 3.6))
    stone.append(wall_ring(rx + 1.2, rz + 1.6, 11.4, 19.5, 3.2))
    stone.append(wall_ring(rx + 2.2, rz + 2.8, 19.8, 26.5, 2.8))
    stone += arch_story(rx - 0.2, rz - 0.3, 0.0, 11.0, 28)
    stone += arch_story(rx + 1.0, rz + 1.3, 11.4, 19.5, 28)
    mouths = [
        arch_mouths(rx - 0.2, rz - 0.3, 0.0, 11.0, 28),
        arch_mouths(rx + 1.0, rz + 1.3, 11.4, 19.5, 28),
    ]
    for step in range(7):
        stone.append(wall_ring(34 + step * 1.9, 46 + step * 2.5, 1.5 + step * 1.25, 2.45 + step * 1.25, 1.7, 64))
    timber.append(wall_ring(rx - 0.4, rz - 0.5, 10.7, 11.35, 1.1, 80))
    timber.append(wall_ring(rx + 0.6, rz + 0.8, 19.15, 19.75, 1.0, 80))
    join(stone, 'Stone')
    join(timber, 'Timber')
    join(mouths, 'Void')
    banners = []
    for angle in (-2.35, -1.85, -1.35, -0.85, -0.35, 0.2, 0.75, 1.35, 1.9, 2.45, 2.95):
        banners.append(banner(angle, rx - 1.4, rz - 1.6, 18.6, 8.4, 2.4))
    join(banners, 'Banner')
    goals = [(-10, -40, 14.2, 3.8), (0, -42, 15.2, 3.4), (10, -40, 14.8, 3.6)]
    gold = []
    posts = []
    for x, z, crown, ring in goals:
        for end in (z, -z):
            stone_bits, gold_bits = spire(x, end, crown, ring)
            posts.extend(stone_bits)
            gold.extend(gold_bits)
    join(posts, 'Spire')
    join(gold, 'SpireGold')
    crowd_cards()
    export(os.path.join(ROOT, 'colosseum.glb'))


def export(path: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    kwargs = dict(filepath=path, export_format='GLB', export_yup=True, export_apply=True)
    try:
        bpy.ops.export_scene.gltf(**kwargs, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
    except TypeError:
        bpy.ops.export_scene.gltf(**kwargs)
    print('wrote', path, os.path.getsize(path))


if __name__ == '__main__':
    build_broom()
    build_colosseum()

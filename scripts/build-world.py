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
        return t3(
            origin[0] + ax * along + sx * lateral + ux * lift,
            origin[1] + ay * along + sy * lateral + uy * lift,
            origin[2] + az * along + sz * lateral + uz * lift,
        )

    parts = [
        sphere(at(0.0, 0.0, 0.03), 0.036, (1.4, 0.9, 0.72)),
        sphere(at(-0.05, 0.0, 0.018), 0.034, (1.05, 0.95, 0.8)),
    ]
    for finger in range(4):
        along = -0.028 + finger * 0.02
        spread = (finger - 1.5) * 0.014
        pts = []
        for step, ang in enumerate((0.35, 1.05, 1.85, 2.55)):
            radius = 0.046 - step * 0.006
            pts.append(at(along + step * 0.01, spread + math.sin(ang) * 0.008, math.cos(ang) * radius))
        parts.append(curve_tube(pts, 0.011))
    parts.append(curve_tube([at(0.0, 0.02, 0.01), at(0.02, 0.046, 0.028), at(0.03, 0.02, -0.01)], 0.012))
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

    wood = lathe(tail, along(0.9), [(0.0, 0.011), (0.35, 0.01), (0.7, 0.0095), (0.92, 0.008), (1.0, 0.007)])
    wood.name = 'Wood'
    gold_body = lathe(
        along(0.9),
        tip,
        [(0.0, 0.012), (0.15, 0.02), (0.35, 0.026), (0.55, 0.02), (0.75, 0.028), (0.9, 0.016), (1.0, 0.006)],
    )
    scrolls = [gold_body]
    for i in range(8):
        t = 0.945 + i * 0.006
        center = along(t)
        ang = i * 0.9
        offset = (
            math.cos(ang) * 0.02,
            math.sin(ang) * 0.012,
            math.cos(ang * 1.7) * 0.012,
        )
        start = t3(center[0] + offset[0], center[1] + offset[1], center[2] + offset[2])
        nxt = along(t + 0.012)
        end = t3(nxt[0] - offset[0] * 0.4, nxt[1] - offset[1] * 0.4, nxt[2] + 0.01)
        scrolls.append(cylinder(start, end, 0.0035, 6))
    gold = join(scrolls, 'Gold')
    up = (-0.02, 0.28, 0.42)
    right = join(glove(along(0.86), direction, up, 1), 'GloveR')
    left = join(glove(along(0.78), direction, up, -1), 'GloveL')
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
    span = (rx + rz) * 0.5
    for i in range(segs):
        a, b = rows[i], rows[i + 1]
        u0 = (i / segs) * span / 3.5
        u1 = ((i + 1) / segs) * span / 3.5
        faces = [
            bm.faces.new((a[0], b[0], b[1], a[1])),
            bm.faces.new((a[2], a[3], b[3], b[2])),
            bm.faces.new((a[1], b[1], b[2], a[2])),
        ]
        for face in faces:
            for loop in face.loops:
                height = loop.vert.co.z
                loop[uv].uv = (u0 if loop.vert in (a[0], a[1], a[2], a[3]) else u1, (height - y0) / 3.5)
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
        width = math.hypot(ellipse(a1, rx, rz)[0] - ellipse(a0, rx, rz)[0], ellipse(a1, rx, rz)[1] - ellipse(a0, rx, rz)[1])
        arch_r = max(1.8, width * 0.32)
        spring = y0 + max(2.2, story_h * 0.38)
        pier = ellipse(a0 + (a1 - a0) * 0.12, rx, rz)
        parts.append(cylinder(t3(pier[0], y0, pier[1]), t3(pier[0], y1, pier[1]), 0.55, 10))
        pts = []
        for step in range(12):
            ang = math.pi * step / 11
            pts.append(t3(x + tx * math.cos(ang) * arch_r, spring + math.sin(ang) * arch_r, z + tz * math.cos(ang) * arch_r))
        parts.append(curve_tube(pts, 0.32))
    return parts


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


def spire(x: float, z: float, crown: float, ring: float) -> list[bpy.types.Object]:
    foot = crown - ring - 0.6
    shaft = cylinder(t3(x, 0, z), t3(x, foot, z), 1.15, 12)
    shaft.scale = (1.0, 1.0, 1.0)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=ring,
        minor_radius=0.28,
        major_segments=48,
        minor_segments=12,
        location=t3(x, crown, z),
    )
    ring_obj = bpy.context.object
    ring_obj.rotation_euler = (math.radians(90), 0, 0)
    bpy.ops.object.transform_apply(rotation=True)
    return [shaft, ring_obj]


def crowd_cards() -> bpy.types.Object:
    mesh = bpy.data.meshes.new('Crowd')
    obj = bpy.data.objects.new('Crowd', mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    color = bm.loops.layers.color.new('Color')
    uv = bm.loops.layers.uv.new('UVMap')
    rx, rz = 43.5, 58.5
    bays, steps, per = 40, 7, 4
    for s in range(steps):
        inset = 2.2 + s * 1.5
        y = 4.2 + s * 1.35
        for bay in range(bays):
            for k in range(per):
                a = (bay + (k + 0.5) / per) / bays * TAU
                nx, nz = outward(a, rx, rz)
                px, pz = ellipse(a, rx, rz)
                cx, cz = px - nx * inset, pz - nz * inset
                tx, tz = -nz, nx
                tint = ((0.78, 0.12, 0.16, 1), (0.93, 0.78, 0.4, 1), (0.95, 0.9, 0.82, 1), (0.15, 0.1, 0.08, 1))[(bay + k + s) % 4]
                for quad, lift, half_w, half_h in (
                    (0, 0.55, 0.28, 0.48),
                    (1, 1.15, 0.16, 0.16),
                ):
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
    stone += arch_story(rx - 0.2, rz - 0.3, 0.0, 11.0, 24)
    stone += arch_story(rx + 1.0, rz + 1.3, 11.4, 19.5, 24)
    for step in range(6):
        stone.append(wall_ring(rx - 4 - step * 1.7, rz - 5 - step * 2.1, 2.4 + step * 1.15, 3.15 + step * 1.15, 1.5, 48))
    timber.append(wall_ring(rx - 0.6, rz - 0.8, 11.0, 12.1, 4.4, 64))
    timber.append(wall_ring(rx + 0.4, rz + 0.6, 19.4, 20.4, 4.0, 64))
    join(stone, 'Stone')
    join(timber, 'Timber')
    banners = []
    for angle in (-2.2, -1.57 - 0.55, -1.57 + 0.55, -0.7, 0.45, 1.8, 2.6, -2.8):
        banners.append(banner(angle, rx - 1.0, rz - 1.2, 20.5, 7.2, 4.6))
    join(banners, 'Banner')
    goals = [(-16, -54, 16, 4.8), (0, -56, 22, 3.8), (16, -54, 18, 4.4)]
    gold = []
    posts = []
    for x, z, crown, ring in goals:
        for end in (z, -z):
            bits = spire(x, end, crown, ring)
            posts.append(bits[0])
            gold.append(bits[1])
    join(posts, 'Stone.spire')
    # Merge spire shafts into the stone mesh name the loader expects.
    stone_obj = bpy.data.objects['Stone']
    spire_obj = bpy.data.objects['Stone.spire']
    join([stone_obj, spire_obj], 'Stone')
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

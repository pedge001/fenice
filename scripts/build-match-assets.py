"""Build the quaffle and hoop glTF files from CC0 Poly Haven maps.

Run with Blender 4.2:

    FENICE_TEX=/tmp/textures FENICE_OUT=public/assets \
      blender --background --python scripts/build-match-assets.py

The meshes are original. Textures are Poly Haven CC0 (see ASSETS.md).
The fire-gold albedo is metal_plate's albedo multiplied by a warm tint.
"""

from __future__ import annotations

import json
import math
import os
import struct

import bpy
import bmesh
import numpy as np

TEX = os.environ.get('FENICE_TEX', '/tmp/textures')
OUT = os.environ.get('FENICE_OUT', os.path.join(os.path.dirname(__file__), '..', 'public', 'assets'))

TUBE = 0.08
BASE_H = 0.46
CAPITAL_H = 0.36
SHAFT_H = 8.0


def load_image(path: str, color: bool):
    image = bpy.data.images.load(path)
    image.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
    return image


def tinted_albedo(src_name: str, base: tuple[float, float, float], dest_name: str, keep: float):
    src = bpy.data.images.load(os.path.join(TEX, src_name))
    src.colorspace_settings.name = 'Non-Color'
    width, height = src.size
    raw = np.empty(width * height * 4, dtype=np.float32)
    src.pixels.foreach_get(raw)
    px = raw.reshape(-1, 4)
    mean = px[:, :3].mean(axis=0)
    variation = px[:, :3] - mean
    px[:, :3] = np.clip(np.array(base) + variation * keep, 0.0, 1.0)
    image = bpy.data.images.new(dest_name, width, height, alpha=True)
    image.colorspace_settings.name = 'sRGB'
    image.pixels.foreach_set(px.reshape(-1))
    dest = os.path.join(TEX, dest_name)
    image.filepath_raw = dest
    image.file_format = 'JPEG'
    image.save()
    bpy.data.images.remove(src)
    bpy.data.images.remove(image)
    return load_image(dest, True)


def gltf_group():
    name = 'glTF Material Output'
    existing = bpy.data.node_groups.get(name)
    if existing:
        return existing
    group = bpy.data.node_groups.new(name, 'ShaderNodeTree')
    group.interface.new_socket('Occlusion', socket_type='NodeSocketFloat')
    thickness = group.interface.new_socket('Thickness', socket_type='NodeSocketFloat')
    thickness.default_value = 0.0
    group.nodes.new('NodeGroupOutput')
    node = group.nodes.new('NodeGroupInput')
    node.location = (-200, 0)
    return group


def pbr(name: str, albedo, normal: str, rough: str, ao: str, metallic: float, metal_map: str | None, tile: float, emission: float):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Emission Strength'].default_value = emission

    uv = nodes.new('ShaderNodeUVMap')
    mapping = nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (tile, tile, tile)
    links.new(uv.outputs['UV'], mapping.inputs['Vector'])

    def tex(image, color: bool):
        node = nodes.new('ShaderNodeTexImage')
        node.image = image if not isinstance(image, str) else load_image(os.path.join(TEX, image), color)
        links.new(mapping.outputs['Vector'], node.inputs['Vector'])
        return node

    albedo_node = tex(albedo, True)
    links.new(albedo_node.outputs['Color'], bsdf.inputs['Base Color'])
    if emission > 0:
        links.new(albedo_node.outputs['Color'], bsdf.inputs['Emission Color'])

    normal_node = tex(normal, False)
    nmap = nodes.new('ShaderNodeNormalMap')
    links.new(normal_node.outputs['Color'], nmap.inputs['Color'])
    links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])

    rough_node = tex(rough, False)
    links.new(rough_node.outputs['Color'], bsdf.inputs['Roughness'])

    if metal_map:
        metal_node = tex(metal_map, False)
        links.new(metal_node.outputs['Color'], bsdf.inputs['Metallic'])

    ao_node = tex(ao, False)
    separate = nodes.new('ShaderNodeSeparateColor')
    links.new(ao_node.outputs['Color'], separate.inputs['Color'])
    group = nodes.new('ShaderNodeGroup')
    group.node_tree = gltf_group()
    occlusion = next(sock for sock in group.inputs if sock.name == 'Occlusion')
    links.new(separate.outputs['Red'], occlusion)
    return mat


def new_bmesh() -> bmesh.types.BMesh:
    bm = bmesh.new()
    bm.loops.layers.uv.new('UVMap')
    return bm


def put(name: str, bm: bmesh.types.BMesh, material, smooth: bool):
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for poly in mesh.polygons:
            poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(material)
    return obj


def uv_of(bm: bmesh.types.BMesh):
    return bm.loops.layers.uv.active


def seal_cylinder(coords: list[tuple[float, float]]) -> list[tuple[float, float]]:
    us = [u for u, _v in coords]
    span = max(us) - min(us)
    if span > 0.5:
        return [(u + 1 if u < 0.5 else u, v) for u, v in coords]
    return coords


def assign(bm: bmesh.types.BMesh, face, coords: list[tuple[float, float]]):
    layer = uv_of(bm)
    for loop, coord in zip(face.loops, coords):
        loop[layer].uv = coord


def add_box(bm: bmesh.types.BMesh, sx: float, sy: float, z0: float, z1: float, tiles: float):
    x = sx / 2
    y = sy / 2
    verts = [
        bm.verts.new(c)
        for c in (
            (-x, -y, z0),
            (x, -y, z0),
            (x, y, z0),
            (-x, y, z0),
            (-x, -y, z1),
            (x, -y, z1),
            (x, y, z1),
            (-x, y, z1),
        )
    ]
    faces = [
        (0, 1, 2, 3),
        (4, 7, 6, 5),
        (0, 4, 5, 1),
        (1, 5, 6, 2),
        (2, 6, 7, 3),
        (3, 7, 4, 0),
    ]
    height = max(z1 - z0, 0.05)
    for a, b, c, d in faces:
        face = bm.faces.new((verts[a], verts[b], verts[c], verts[d]))
        coords = []
        for index in (a, b, c, d):
            co = verts[index].co
            coords.append(((co.x / sx + 0.5) * tiles, (co.z - z0) / height * tiles))
        assign(bm, face, coords)


def add_fluted_shaft(bm: bmesh.types.BMesh):
    flutes = 18
    segs = flutes * 2
    rings = 24
    grid = []
    for ri in range(rings + 1):
        t = ri / rings
        z = t * SHAFT_H
        entasis = math.sin(math.pi * t) * 0.012
        radius = (0.34 * (1 - t) + 0.28 * t) + entasis
        if ri == 0 or ri == rings:
            radius += 0.02
        row = []
        for i in range(segs):
            angle = 2 * math.pi * i / segs
            groove = 0.9 if i % 2 else 1.0
            row.append(bm.verts.new((math.cos(angle) * radius * groove, math.sin(angle) * radius * groove, z)))
        grid.append(row)
    for ri in range(rings):
        for i in range(segs):
            v00 = grid[ri][i]
            v01 = grid[ri][(i + 1) % segs]
            v11 = grid[ri + 1][(i + 1) % segs]
            v10 = grid[ri + 1][i]
            face = bm.faces.new((v00, v01, v11, v10))
            coords = []
            for vert in (v00, v01, v11, v10):
                angle = math.atan2(vert.co.y, vert.co.x)
                u = (angle + math.pi) / (2 * math.pi)
                v = vert.co.z / 0.72
                coords.append((u, v))
            assign(bm, face, seal_cylinder(coords))
    bottom = grid[0]
    top = grid[-1]
    center_b = bm.verts.new((0, 0, 0))
    center_t = bm.verts.new((0, 0, SHAFT_H))
    for i in range(segs):
        face = bm.faces.new((center_b, bottom[(i + 1) % segs], bottom[i]))
        assign(bm, face, [(0.5, 0.5), (0.5, 0.2), (0.8, 0.5)])
        face = bm.faces.new((center_t, top[i], top[(i + 1) % segs]))
        assign(bm, face, [(0.5, 0.5), (0.5, 0.8), (0.8, 0.5)])


def add_cylinder(bm: bmesh.types.BMesh, radius: float, z0: float, z1: float, segs: int, tiles: float):
    bottom = []
    top = []
    for i in range(segs):
        angle = 2 * math.pi * i / segs
        x = math.cos(angle) * radius
        y = math.sin(angle) * radius
        bottom.append(bm.verts.new((x, y, z0)))
        top.append(bm.verts.new((x, y, z1)))
    height = max(z1 - z0, 0.05)
    for i in range(segs):
        v00 = bottom[i]
        v01 = bottom[(i + 1) % segs]
        v11 = top[(i + 1) % segs]
        v10 = top[i]
        face = bm.faces.new((v00, v01, v11, v10))
        coords = []
        for vert in (v00, v01, v11, v10):
            angle = math.atan2(vert.co.y, vert.co.x)
            u = (angle + math.pi) / (2 * math.pi) * tiles
            v = (vert.co.z - z0) / height * max(tiles * 0.35, 0.4)
            coords.append((u, v))
        assign(bm, face, seal_cylinder([(u / tiles, v) for u, v in coords]))
        # restore tile scale after seam fix
        layer = uv_of(bm)
        for loop, (u, v) in zip(face.loops, coords):
            uu = u
            if max(c[0] for c in coords) - min(c[0] for c in coords) > tiles * 0.5 and uu < tiles * 0.5:
                uu += tiles
            loop[layer].uv = (uu, v)


def add_torus(bm: bmesh.types.BMesh, major: float, minor: float, major_seg: int, minor_seg: int, vertical: bool, tiles: float):
    grid = []
    for i in range(major_seg):
        angle = 2 * math.pi * i / major_seg
        row = []
        for j in range(minor_seg):
            tube = 2 * math.pi * j / minor_seg
            radial = minor * math.cos(tube)
            side = minor * math.sin(tube)
            if vertical:
                radius = major + radial
                co = (math.cos(angle) * radius, side, math.sin(angle) * radius)
            else:
                radius = major + radial
                co = (math.cos(angle) * radius, math.sin(angle) * radius, side)
            row.append(bm.verts.new(co))
        grid.append(row)
    for i in range(major_seg):
        for j in range(minor_seg):
            v00 = grid[i][j]
            v01 = grid[i][(j + 1) % minor_seg]
            v11 = grid[(i + 1) % major_seg][(j + 1) % minor_seg]
            v10 = grid[(i + 1) % major_seg][j]
            face = bm.faces.new((v00, v01, v11, v10))
            assign(
                bm,
                face,
                [
                    (i / major_seg * tiles, j / minor_seg),
                    (i / major_seg * tiles, (j + 1) / minor_seg),
                    ((i + 1) / major_seg * tiles, (j + 1) / minor_seg),
                    ((i + 1) / major_seg * tiles, j / minor_seg),
                ],
            )


def add_sphere(bm: bmesh.types.BMesh, center: tuple[float, float, float], radius: float, seg: int, rings: int, wobble: float):
    verts = []
    for ri in range(rings + 1):
        v_ang = math.pi * ri / rings
        row = []
        for si in range(seg if 0 < ri < rings else 1):
            u_ang = 2 * math.pi * si / seg
            n = (
                math.sin(v_ang) * math.cos(u_ang),
                math.sin(v_ang) * math.sin(u_ang),
                math.cos(v_ang),
            )
            bump = 1 + wobble * math.sin(n[0] * 17) * math.sin(n[1] * 13) * math.cos(n[2] * 11)
            row.append(bm.verts.new((center[0] + n[0] * radius * bump, center[1] + n[1] * radius * bump, center[2] + n[2] * radius * bump)))
        verts.append(row)
    for ri in range(rings):
        for si in range(seg):
            if ri == 0:
                face = bm.faces.new((verts[0][0], verts[1][si], verts[1][(si + 1) % seg]))
            elif ri == rings - 1:
                face = bm.faces.new((verts[ri][si], verts[ri + 1][0], verts[ri][(si + 1) % seg]))
            else:
                face = bm.faces.new(
                    (
                        verts[ri][si],
                        verts[ri + 1][si],
                        verts[ri + 1][(si + 1) % seg],
                        verts[ri][(si + 1) % seg],
                    )
                )
            coords = []
            for loop in face.loops:
                co = loop.vert.co
                u = 0.5 + math.atan2(co.y - center[1], co.x - center[0]) / (2 * math.pi)
                z = max(-1, min(1, (co.z - center[2]) / radius))
                v = 0.5 - math.asin(z) / math.pi
                coords.append((u, v))
            us = [u for u, _v in coords]
            if max(us) - min(us) > 0.5:
                coords = [(u + 1 if u < 0.5 else u, v) for u, v in coords]
            assign(bm, face, coords)


def join(name: str, objects: list):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    objects[0].name = name
    objects[0].data.name = name
    return objects[0]


def export(path: str, objects: list):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
    )


def glb_doc(path: str) -> dict:
    data = open(path, 'rb').read()
    length = struct.unpack_from('<I', data, 12)[0]
    return json.loads(data[20 : 20 + length])


def require_pbr(path: str):
    doc = glb_doc(path)
    materials = doc.get('materials') or []
    if not materials:
        raise SystemExit(f'{path} exported without materials')
    for mat in materials:
        pbr = mat.get('pbrMetallicRoughness') or {}
        if 'baseColorTexture' not in pbr:
            raise SystemExit(f"{path} material {mat.get('name')} has no albedo")
        if 'metallicRoughnessTexture' not in pbr:
            raise SystemExit(f"{path} material {mat.get('name')} has no roughness")
        if 'normalTexture' not in mat:
            raise SystemExit(f"{path} material {mat.get('name')} has no normal")
        if 'occlusionTexture' not in mat:
            raise SystemExit(f"{path} material {mat.get('name')} has no ambient occlusion")
    print('pbr ok', path, [mat.get('name') for mat in materials])


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    gltf_group()
    gold_albedo = tinted_albedo('metal_plate_diff_1k.jpg', (0.93, 0.72, 0.36), 'fire_gold_albedo.jpg', 0.85)
    ember_albedo = tinted_albedo('metal_plate_diff_1k.jpg', (0.82, 0.28, 0.08), 'ember_albedo.jpg', 0.45)
    gold = pbr('FireGold', gold_albedo, 'metal_plate_nor_gl_1k.jpg', 'metal_plate_rough_1k.jpg', 'metal_plate_ao_1k.jpg', 1.0, 'metal_plate_metal_1k.jpg', 1.0, 0.0)
    ember = pbr('Ember', ember_albedo, 'metal_plate_nor_gl_1k.jpg', 'metal_plate_rough_1k.jpg', 'metal_plate_ao_1k.jpg', 0.45, 'metal_plate_metal_1k.jpg', 1.0, 4.0)
    stone = pbr(
        'Sandstone',
        'sandstone_blocks_05_diff_1k.jpg',
        'sandstone_blocks_05_nor_gl_1k.jpg',
        'sandstone_blocks_05_rough_1k.jpg',
        'sandstone_blocks_05_ao_1k.jpg',
        0.0,
        None,
        1.0,
        0.0,
    )
    leather = pbr(
        'Leather',
        'brown_leather_albedo_1k.jpg',
        'brown_leather_nor_gl_1k.jpg',
        'brown_leather_rough_1k.jpg',
        'brown_leather_ao_1k.jpg',
        0.0,
        None,
        1.0,
        0.0,
    )

    base_bm = new_bmesh()
    add_box(base_bm, 1.08, 1.08, 0.0, 0.18, 2.0)
    add_cylinder(base_bm, 0.4, 0.22, BASE_H, 24, 2.0)
    base_torus = new_bmesh()
    add_torus(base_torus, 0.5, 0.045, 48, 12, False, 6.0)
    for vert in base_torus.verts:
        vert.co.z += 0.2
    base = join('Base', [put('BaseStone', base_bm, stone, False), put('BaseGold', base_torus, gold, True)])

    shaft_bm = new_bmesh()
    add_fluted_shaft(shaft_bm)
    shaft = put('Shaft', shaft_bm, stone, False)

    capital_bm = new_bmesh()
    add_cylinder(capital_bm, 0.32, 0.0, 0.14, 24, 2.0)
    add_cylinder(capital_bm, 0.42, 0.12, 0.26, 28, 2.0)
    add_box(capital_bm, 0.78, 0.78, 0.24, 0.32, 2.0)
    collar = new_bmesh()
    add_torus(collar, 0.3, 0.028, 40, 12, False, 8.0)
    # Lift the collar to the top of the capital. Verts were authored around z=0.
    for vert in collar.verts:
        vert.co.z += CAPITAL_H - 0.03
    capital = join('Capital', [put('CapitalStone', capital_bm, stone, False), put('CapitalGold', collar, gold, True)])

    ring_bm = new_bmesh()
    add_torus(ring_bm, 1.0, TUBE, 96, 16, True, 12.0)
    for i in range(28):
        angle = 2 * math.pi * i / 28
        radius = 1.0 + TUBE * 0.85
        add_sphere(ring_bm, (math.cos(angle) * radius, 0.0, math.sin(angle) * radius), 0.048, 10, 8, 0.0)
    ember_bm = new_bmesh()
    add_torus(ember_bm, 0.93, 0.02, 80, 12, True, 10.0)
    ring = join('Ring', [put('RingGold', ring_bm, gold, True), put('RingEmber', ember_bm, ember, True)])

    hoop_path = os.path.join(OUT, 'hoop.glb')
    export(hoop_path, [base, shaft, capital, ring])
    require_pbr(hoop_path)

    for obj in (base, shaft, capital, ring):
        bpy.data.objects.remove(obj, do_unlink=True)

    ball_bm = new_bmesh()
    add_sphere(ball_bm, (0, 0, 0), 0.22, 48, 24, 0.012)
    bands = new_bmesh()
    add_torus(bands, 0.224, 0.008, 64, 10, False, 8.0)
    add_torus(bands, 0.224, 0.007, 64, 10, True, 8.0)
    # Third band, circle in YZ.
    grid_major = 64
    grid_minor = 10
    # Reuse vertical torus rotated by building it with X as the axis.
    verts = []
    for i in range(grid_major):
        angle = 2 * math.pi * i / grid_major
        row = []
        for j in range(grid_minor):
            tube = 2 * math.pi * j / grid_minor
            radial = 0.007 * math.cos(tube)
            side = 0.007 * math.sin(tube)
            radius = 0.224 + radial
            row.append(bands.verts.new((side, math.cos(angle) * radius, math.sin(angle) * radius)))
        verts.append(row)
    for i in range(grid_major):
        for j in range(grid_minor):
            face = bands.faces.new(
                (
                    verts[i][j],
                    verts[i][(j + 1) % grid_minor],
                    verts[(i + 1) % grid_major][(j + 1) % grid_minor],
                    verts[(i + 1) % grid_major][j],
                )
            )
            assign(
                bands,
                face,
                [
                    (i / grid_major * 8, j / grid_minor),
                    (i / grid_major * 8, (j + 1) / grid_minor),
                    ((i + 1) / grid_major * 8, (j + 1) / grid_minor),
                    ((i + 1) / grid_major * 8, j / grid_minor),
                ],
            )
    quaffle = join('Quaffle', [put('QuaffleLeather', ball_bm, leather, True), put('QuaffleGold', bands, gold, True)])
    quaffle_path = os.path.join(OUT, 'quaffle.glb')
    export(quaffle_path, [quaffle])
    require_pbr(quaffle_path)
    print('wrote', hoop_path, quaffle_path)


if __name__ == '__main__':
    build()

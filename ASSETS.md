# Assets

Fenice art is original or CC0. Nothing here is taken from Harry Potter, Hogwarts, or Quidditch Champions.

## Match pieces

The quaffle and the hoop posts are original meshes built in Blender. Their surfaces use CC0 PBR maps from [Poly Haven](https://polyhaven.com). Poly Haven distributes these under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

| Poly Haven id | Author | Use |
| --- | --- | --- |
| [brown_leather](https://polyhaven.com/a/brown_leather) | Rob Tuytel | Quaffle leather |
| [metal_plate](https://polyhaven.com/a/metal_plate) | Rob Tuytel | Fire-gold rings, capital collars, and the quaffle filigree. The albedo is this map multiplied by a warm gold tint. Metalness, roughness, normal, and AO are the CC0 maps unchanged. The inner ring uses the same maps with a darker ember tint and textured emission. |
| [sandstone_blocks_05](https://polyhaven.com/a/sandstone_blocks_05) | Rob Tuytel | Hoop posts: base, fluted shaft, and capital |

Files: `public/assets/quaffle.glb`, `public/assets/hoop.glb`.

Rebuild with Blender 4.2:

```bash
FENICE_TEX=/path/to/1k-jpgs FENICE_OUT=public/assets \
  blender --background --python scripts/build-match-assets.py
```

The script expects the 1K JPGs named as Poly Haven ships them (`*_albedo_1k.jpg` or `*_diff_1k.jpg`, `*_nor_gl_1k.jpg`, `*_rough_1k.jpg`, `*_ao_1k.jpg`, and `metal_plate_metal_1k.jpg`).

Quaffle is the name of the match ball.

## Original

| File | What |
| --- | --- |
| `docs/art/concept-stadium.jpg` | Patrick's approved colosseum frame. Reference only. |
| `docs/art/concept-pov.jpg` | Patrick's approved glove-and-shaft frame. Reference only. |
| `public/models/colosseum.glb` | Blender colosseum: three arcade tiers, banners, crowd cards, and the goal spires. Draco-compressed. Authored at 1×. |
| `public/models/broom.glb` | Blender shaft, gold tip, and remeshed leather gloves. Draco-compressed. Tip is ahead (−Z), bristles behind. |
| Banner albedo | Drawn at runtime: crimson cloth and a gold abstract phoenix. Not a house crest. |
| `scripts/build-world.py` | Headless Blender (`bpy`) rebuild of the stadium and the view model. |
| `public/draco/` | Draco decoder from three.js (Google Draco, Apache 2.0) so the phone can read the compressed GLBs. |

## Poly Haven (CC0) for the bowl

https://polyhaven.com/license — CC0 1.0. Credit is requested, not required.

| Files | Asset |
| --- | --- |
| `public/hdri/kiara_8_sunset_1k.hdr` | kiara_8_sunset, 1K HDR |
| `public/textures/pbr/stone_*` and `public/textures/ktx2/stone_*` | rough_block_wall |
| `public/textures/pbr/wood_*` and `public/textures/ktx2/wood_*` | wood_cabinet_worn_long |
| `public/textures/pbr/leather_*` and `public/textures/ktx2/leather_*` | brown_leather |
| `public/textures/pbr/grass_*` and `public/textures/ktx2/grass_*` | aerial_grass_rock |
| `public/textures/pbr/rock_*` and `public/textures/ktx2/rock_*` | rock_face_03 |
| `public/textures/pbr/fabric_*` and `public/textures/ktx2/fabric_*` | fabric_pattern_07 (normal and roughness) |

JPEG sets are the high tier. KTX2/Basis (ETC1S) sets are the phone and low tiers (`?quality=medium` or `low`, or a coarse pointer).

## three.js Basis transcoder

`public/basis/basis_transcoder.js` and `basis_transcoder.wasm` ship with three.js (MIT) so the phone tier can decode KTX2.

## Code

three.js is MIT. Cinzel is SIL OFL 1.1. See `licenses/` and `THIRD_PARTY_NOTICES.md`.

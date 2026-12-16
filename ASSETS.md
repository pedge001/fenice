# Match assets

The quaffle and the hoop posts are original meshes built in Blender. Their surfaces use CC0 PBR maps from [Poly Haven](https://polyhaven.com): albedo, normal (OpenGL), roughness, and ambient occlusion. Poly Haven distributes these under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

| Poly Haven id | Author | Use |
| --- | --- | --- |
| [industrial_sunset_puresky](https://polyhaven.com/a/industrial_sunset_puresky) | Sergej Majboroda and Jarod Guest | Sky and reflections. The upper hemisphere of the tone-mapped panorama is packed as a 4096 × 1024 WebP. |
| [brown_leather](https://polyhaven.com/a/brown_leather) | Rob Tuytel | Quaffle leather |
| [metal_plate](https://polyhaven.com/a/metal_plate) | Rob Tuytel | Fire-gold rings, capital collars, and the quaffle filigree. The albedo is this map multiplied by a warm gold tint. Metalness, roughness, normal, and AO are the CC0 maps unchanged. The inner ring uses the same maps with a darker ember tint and textured emission. |
| [sandstone_blocks_05](https://polyhaven.com/a/sandstone_blocks_05) | Rob Tuytel | Hoop posts: base, fluted shaft, and capital |

Files: `public/assets/quaffle.glb`, `public/assets/hoop.glb`, `public/assets/sunset.webp`.

Rebuild with Blender 4.2:

```bash
FENICE_TEX=/path/to/1k-jpgs FENICE_OUT=public/assets \
  blender --background --python scripts/build-match-assets.py
```

The script expects the 1K JPGs named as Poly Haven ships them (`*_albedo_1k.jpg` or `*_diff_1k.jpg`, `*_nor_gl_1k.jpg`, `*_rough_1k.jpg`, `*_ao_1k.jpg`, and `metal_plate_metal_1k.jpg`).

No Harry Potter, Hogwarts, or Warner marks. Quaffle is the name of the match ball.

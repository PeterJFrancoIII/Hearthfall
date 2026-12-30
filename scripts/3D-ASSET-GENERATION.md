# 3D asset generation (TRELLIS.2)

`generate_3d_assets.py` queues a real native ComfyUI image-to-GLB graph and writes verified models into `public/models/`. It uses Python's standard library plus Pillow (already available on this workstation / in the ComfyUI environment).

## Run

```powershell
python scripts/generate_3d_assets.py
```

The script acquires/releases the ComfyUI GPU lease through MJOLNIR Router (`:18080`), uploads masked concepts to ComfyUI (`:8188`), waits for `/history`, fetches the saved GLB via `/view`, validates headers/chunks/JSON, and verifies the bytes again after writing. `--only wayfarer|mist-warden|hearth-core|watch-turret|wayfarer-ally` (repeatable), `--voxel-res` (default 1024), `--target-tris` (default 8000), and `--engine trellis2|pixal3d` are available.

## Native graph and differences

Inspected template: installed `comfyui_workflow_templates_json/templates/3d_pixal3d_trellis2_image_to_model.json`. The script reproduces its core generation passes (`Trellis2Conditioning`, `EmptyTrellis2LatentStructure`, `VaeDecodeStructureTrellis2`, `Trellis2ShapeStage`, `Trellis2UpsampleStage`, `Trellis2TextureStage`, `KSampler`, `VaeDecodeShapeTrellis`, `VaeDecodeTextureTrellis`) with the template's CFG override/rescale/model-sampling chains and seeds, then ends with `DecimateMesh` (`--target-tris`, default 8000 target triangles, not a universal 8000-face description), `MeshSmoothNormals`, `PaintMesh`, and `SaveGLB`.

- Installed clip vision `dino_v3_vit_l.safetensors` has no `naf.` weights and the template's `dino_v3_L_naf_fp32.safetensors` is absent, so the Pixal3D conditioning branch requires extra weights; TRELLIS.2 (`--engine trellis2`) was used and succeeded.
- MoGe (`geometry_estimation`) and BiRefNet (`background_removal`) model options are empty, so the template's optional FoV/background-removal nodes cannot run. The script computes a flat-background mask locally (border-median threshold) and uses the default camera FoV if Pixal3D is invoked.
- The verified assets use a vertex-color mesh (glTF `POSITION`, `COLOR_0`, `NORMAL`, indexed triangles) and omit the template's optional high-poly remesh/UV-unwrap/bake texture post-processing.
- External LLM-Stack bridge files were neither edited nor replaced; ComfyUI runtime staging/output is created under `LLM-Stack/engines/comfyui/input` and `output/csg3d/` through the HTTP API. The generation script and the concept PNGs referenced by its `JOBS` entries are local project artifacts. The fourth unreferenced concept, `z-image_232791791_mjolnir_2d_00004_.png`, is not deleted because it is retained QA evidence. Python bytecode under `scripts/__pycache__/` is ignored temporary output.

## Verified outputs

| Path | Bytes | GLB header | Triangles | SHA-256 |
| --- | --- | --- | --- | --- |
| `public/models/wayfarer.glb` | 108,724 | `glTF`; version 2; declared = actual; `asset.version=2.0`; JSON+BIN chunks | 2,663 | `cd0af360a6ffdc571e250764bc7c489124c76075344adc63b325254172fd3d8b` |
| `public/models/mist-warden.glb` | 113,468 | `glTF`; version 2; declared = actual; `asset.version=2.0`; JSON+BIN chunks | 2,677 | `18055c21e749432beb7c769eeb4f288a4d80b2c8b583efc07681da3f321c714e` |
| `public/models/hearth-core.glb` | 110,400 | `glTF`; version 2; declared = actual; `asset.version=2.0`; JSON+BIN chunks | 2,688 | `f246d328fee21f60ab30a46af71ac73e3af38806f3ca2a9c344cab7885347e6e` |
| `public/models/watch-turret.glb` | 171,448 | `glTF`; version 2; declared = actual; `asset.version=2.0`; JSON+BIN chunks | 4,250 | `f951356e371460b55d502bb503c4ae040167a22af62073874385f83ef7061e16` |
| `public/models/wayfarer-ally.glb` | 181,796 | `glTF`; version 2; declared = actual; `asset.version=2.0`; JSON+BIN chunks | 4,446 | `cf42c9a4528f434a3cd44be5a9b30b332ad700103fc77559526526efc620b95c` |

The generation script checks GLB structure and rejects position bounds with a degenerate axis. The current Wayfarer source bounds are approximately `0.532 × 0.956 × 0.396`; after renderer normalization its browser-observed bounds are approximately `1.002 × 1.800 × 0.745` world units. The Watch Turret was generated with TRELLIS.2 from the retained `z-image_645148906_mjolnir_2d_00008_.png` concept using a 5,000-triangle target; its normalized browser-observed bounds are approximately `0.543 × 1.500 × 0.622` world units. The Wayfarer Ally was generated from the retained `z-image_2123324657_mjolnir_2d_00009_.png` concept using TRELLIS.2 with a 5,000-triangle target; its normalized browser-observed bounds are approximately `0.915 × 1.800 × 0.301` world units. It is used for remote avatars, with the existing sprite fallback retained if model loading fails.

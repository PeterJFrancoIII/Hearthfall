#!/usr/bin/env python3
"""Queue the native ComfyUI TRELLIS.2 image-to-GLB graph and copy verified GLBs.

ComfyUI exposes native model nodes, not the stub in LLM-Stack's asset-forge MCP.
This script mirrors the native `3d_pixal3d_trellis2_image_to_model.json` template
(core generation passes and vertex-color export) and validates GLB headers before
writing only into this project's public/models/ directory.
"""
import argparse
import hashlib
import io
import json
import os
import struct
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONCEPTS = ROOT / "tests" / "asset-forge-output" / "concepts"
MODELS = ROOT / "public" / "models"
COMFY_URL = os.environ.get("MJOLNIR_COMFY_URL", "http://127.0.0.1:8188").rstrip("/")
ROUTER_URL = os.environ.get("MJOLNIR_ROUTER_URL", "http://127.0.0.1:18080").rstrip("/")
COMFY_OUTPUT = Path(os.environ.get(
    "MJOLNIR_COMFY_OUTPUT",
    str(ROOT.parent.parent / "LLM-Stack" / "engines" / "comfyui" / "output"),
))
JOBS = (
    ("wayfarer", "wayfarer.glb", "z-image_481516_mjolnir_2d_00007_.png"),
    ("mist-warden", "mist-warden.glb", "z-image_1445131566_mjolnir_2d_00005_.png"),
    ("hearth-core", "hearth-core.glb", "z-image_873159814_mjolnir_2d_00006_.png"),
    ("watch-turret", "watch-turret.glb", "z-image_645148906_mjolnir_2d_00008_.png"),
    ("wayfarer-ally", "wayfarer-ally.glb", "z-image_2123324657_mjolnir_2d_00009_.png"),
)


def request_json(url, payload=None, timeout=60):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        url, data=data, method="POST" if data is not None else "GET",
        headers={"Content-Type": "application/json"} if data is not None else {},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {exc.code} {url}: {body}") from exc


def request_bytes(url, timeout=60):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            return resp.read()
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"HTTP {exc.code} {url}: {exc.read().decode('utf-8', errors='replace')}") from exc


def upload_image(filename, png_bytes):
    boundary = "----mjolnir" + uuid.uuid4().hex
    body = bytearray()
    body += f"--{boundary}\r\n".encode()
    body += f'Content-Disposition: form-data; name="image"; filename="{filename}"\r\n'.encode()
    body += b"Content-Type: image/png\r\n\r\n"
    body += png_bytes
    body += f"\r\n--{boundary}\r\n".encode()
    body += b'Content-Disposition: form-data; name="overwrite"\r\n\r\nfalse\r\n'
    body += f"--{boundary}--\r\n".encode()
    req = urllib.request.Request(
        f"{COMFY_URL}/upload/image", data=bytes(body), method="POST",
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def prepare_rgb_alpha(concept_path):
    """Invert a flat-background mask into PNG alpha so ComfyUI LoadImage emits mask 1 on subject."""
    from PIL import Image

    original = Image.open(concept_path).convert("RGB")
    w, h = original.size
    pixels = list(original.getdata())
    strips = []
    margin = min(16, w, h)
    for y in range(margin):
        strips.extend(pixels[y * w:(y + 1) * w])
        strips.extend(pixels[(h - 1 - y) * w:(h - y) * w])
    for x in range(margin):
        strips.extend(pixels[y * w + x] for y in range(h))
        strips.extend(pixels[y * w + (w - 1 - x)] for y in range(h))
    bg = [sorted(p[c] for p in strips)[len(strips) // 2] for c in range(3)]
    # Concept prompts specify a flat solid neutral light gray background; threshold 30 separates it robustly.
    fg_flags = []
    count = 0
    for p in pixels:
        d2 = (p[0] - bg[0]) ** 2 + (p[1] - bg[1]) ** 2 + (p[2] - bg[2]) ** 2
        fg = d2 > 30 ** 2
        fg_flags.append(fg)
        count += int(fg)
    if count == 0:
        raise ValueError(f"Background mask had no foreground pixels for {concept_path}")
    # LoadImage computes mask = 1 - alpha. ComfyUI's mask convention here treats 1 as foreground.
    rgba_alpha = Image.new("L", (w, h))
    rgba_alpha.putdata([0 if is_fg else 255 for is_fg in fg_flags])
    prepared = original.convert("RGBA")
    prepared.putalpha(rgba_alpha)
    out = io.BytesIO()
    prepared.save(out, format="PNG", compress_level=3)
    return out.getvalue(), {"background_rgb": bg, "foreground_fraction": round(count / len(pixels), 4)}


def build_workflow(engine, input_name, filename_prefix, voxel_res=1024, target_tris=8000):
    """Native TRELLIS.2/Pixal3D graph. Mirrors template core passes and vertex-color export."""
    is_pixal = engine == "pixal3d"
    unet = "pixal3d_int8_convrot.safetensors" if is_pixal else "trellis_2_int8_convrot.safetensors"
    cond_class = "Pixal3DConditioning" if is_pixal else "Trellis2Conditioning"
    pad_factor = 1.1 if is_pixal else 1.0  # native node tooltips: Pixal3D 1.1, TRELLIS.2 1.0

    # Shared model wiring from the native template switch's selected UNETLoader.
    # Structure pass: CFGOverride(cfg=1, start=.667,end=1) -> RescaleCFG(.7) -> ModelSamplingSD3(shift=5).
    # Shape passes: CFGOverride(cfg=1, start=.769,end=1) -> RescaleCFG(.5).
    # Texture pass: raw model (template node 12, cfg=1).
    wf = {
        "unet_loader": {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}},
        "shape_vae_loader": {"class_type": "VAELoader", "inputs": {"vae_name": "trellis_2_shape_vae_bf16.safetensors"}},
        "texture_vae_loader": {"class_type": "VAELoader", "inputs": {"vae_name": "trellis_2_texture_vae_bf16.safetensors"}},
        "clip_vision_loader": {"class_type": "CLIPVisionLoader", "inputs": {"clip_name": "dino_v3_vit_l.safetensors"}},
        "load_image": {"class_type": "LoadImage", "inputs": {"image": input_name}},
        "crop_to_mask": {
            "class_type": "ImageCropToMask",
            "inputs": {
                "images": ["load_image", 0], "masks": ["load_image", 1],
                "width": 1024, "height": 1024, "pad_factor": pad_factor,
                "grow_mask": 0, "background": "#000000",
            },
        },
        "conditioning": {
            "class_type": cond_class,
            "inputs": {"clip_vision_model": ["clip_vision_loader", 0], "image": ["crop_to_mask", 0]},
        },
        "empty_structure_latent": {"class_type": "EmptyTrellis2LatentStructure", "inputs": {"batch_size": 1}},
        "cfg_structure": {
            "class_type": "CFGOverride",
            "inputs": {"model": ["unet_loader", 0], "cfg": 1.0, "start_percent": 0.667, "end_percent": 1.0},
        },
        "rescale_structure": {"class_type": "RescaleCFG", "inputs": {"model": ["cfg_structure", 0], "multiplier": 0.7}},
        "sampling_structure": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["rescale_structure", 0], "shift": 5.0}},
        "cfg_shape": {
            "class_type": "CFGOverride",
            "inputs": {"model": ["unet_loader", 0], "cfg": 1.0, "start_percent": 0.769, "end_percent": 1.0},
        },
        "rescale_shape": {"class_type": "RescaleCFG", "inputs": {"model": ["cfg_shape", 0], "multiplier": 0.5}},
        "ks_structure": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["sampling_structure", 0], "seed": 56, "steps": 12, "cfg": 7.5,
                "sampler_name": "euler", "scheduler": "normal", "denoise": 1.0,
                "positive": ["conditioning", 0], "negative": ["conditioning", 1],
                "latent_image": ["empty_structure_latent", 0],
            },
        },
        "decode_structure": {
            "class_type": "VaeDecodeStructureTrellis2",
            "inputs": {"samples": ["ks_structure", 0], "vae": ["shape_vae_loader", 0], "resolution": "32"},
        },
        "shape_stage": {
            "class_type": "Trellis2ShapeStage",
            "inputs": {"positive": ["conditioning", 0], "negative": ["conditioning", 1],
                       "voxel": ["decode_structure", 0]},
        },
        "ks_shape_512": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["rescale_shape", 0], "seed": 42, "steps": 20, "cfg": 7.5,
                "sampler_name": "euler", "scheduler": "normal", "denoise": 1.0,
                "positive": ["shape_stage", 0], "negative": ["shape_stage", 1],
                "latent_image": ["shape_stage", 2],
            },
        },
        "upsample_stage": {
            "class_type": "Trellis2UpsampleStage",
            "inputs": {"positive": ["shape_stage", 0], "negative": ["shape_stage", 1],
                       "shape_latent": ["ks_shape_512", 0], "vae": ["shape_vae_loader", 0],
                       "target_resolution": voxel_res},
        },
        "ks_shape_high": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["rescale_shape", 0], "seed": 42, "steps": 12, "cfg": 7.5,
                "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0,
                "positive": ["upsample_stage", 0], "negative": ["upsample_stage", 1],
                "latent_image": ["upsample_stage", 2],
            },
        },
        "decode_shape": {
            "class_type": "VaeDecodeShapeTrellis",
            "inputs": {"samples": ["ks_shape_high", 0], "vae": ["shape_vae_loader", 0]},
        },
        "texture_stage": {
            "class_type": "Trellis2TextureStage",
            "inputs": {"positive": ["upsample_stage", 0], "negative": ["upsample_stage", 1],
                       "shape_latent": ["ks_shape_high", 0]},
        },
        "ks_texture": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["unet_loader", 0], "seed": 43, "steps": 12, "cfg": 1.0,
                "sampler_name": "euler", "scheduler": "normal", "denoise": 1.0,
                "positive": ["texture_stage", 0], "negative": ["texture_stage", 1],
                "latent_image": ["texture_stage", 2],
            },
        },
        "decode_texture": {
            "class_type": "VaeDecodeTextureTrellis",
            "inputs": {"samples": ["ks_texture", 0], "vae": ["texture_vae_loader", 0],
                       "shape_subdivides": ["decode_shape", 1]},
        },
        "decimate": {
            "class_type": "DecimateMesh",
            "inputs": {"mesh": ["decode_shape", 0], "target_face_count": target_tris,
                       "placement_mode": "midpoint"},
        },
        "smooth_normals": {
            "class_type": "MeshSmoothNormals",
            "inputs": {"mesh": ["decimate", 0], "crease_angle": 180.0},
        },
        "paint_vertex_colors": {
            "class_type": "PaintMesh",
            "inputs": {"mesh": ["smooth_normals", 0], "voxel_colors": ["decode_texture", 0]},
        },
        "save_glb": {
            "class_type": "SaveGLB",
            "inputs": {"mesh": ["paint_vertex_colors", 0], "filename_prefix": filename_prefix},
        },
    }
    if is_pixal:
        wf["conditioning"]["inputs"]["camera_angle_x"] = 49.13
    return wf


def inspect_glb(data):
    if len(data) < 12:
        raise ValueError(f"GLB is too small ({len(data)} bytes)")
    magic, version, declared_length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF":
        raise ValueError(f"Invalid GLB magic {magic!r}; expected b'glTF'")
    if version != 2:
        raise ValueError(f"Unsupported GLB container version {version}; expected 2")
    if declared_length != len(data):
        raise ValueError(f"GLB header length {declared_length} != actual {len(data)}")
    offset = 12
    chunk_types = []
    json_doc = {}
    while offset + 8 <= len(data):
        chunk_length, chunk_type = struct.unpack_from("<I4s", data, offset)
        if offset + 8 + chunk_length > len(data):
            raise ValueError(f"GLB chunk {chunk_type!r} overruns file (offset={offset}, len={chunk_length})")
        if chunk_type == b"JSON":
            try:
                json_doc = json.loads(data[offset + 8:offset + 8 + chunk_length].decode("utf-8"))
            except Exception as exc:
                raise ValueError(f"GLB JSON chunk invalid: {exc}") from exc
        chunk_types.append(chunk_type.decode("ascii", errors="replace"))
        offset += 8 + chunk_length
    if "JSON" not in chunk_types or not json_doc:
        raise ValueError("GLB has no usable JSON chunk")
    if json_doc.get("asset", {}).get("version") != "2.0":
        raise ValueError(f"GLB asset version is not 2.0: {json_doc.get('asset')}")
    meshes = json_doc.get("meshes", [])
    accessors = json_doc.get("accessors", [])
    dimensions = []
    for mesh in meshes:
        for primitive in mesh.get("primitives", []):
            position = (primitive.get("attributes") or {}).get("POSITION")
            if isinstance(position, int) and position < len(accessors):
                accessor = accessors[position]
                if all(key in accessor for key in ("min", "max")):
                    dimensions.append([high - low for high, low in zip(accessor["max"], accessor["min"])])
    if not dimensions or min(min(axis) for axis in dimensions) <= 0.001:
        raise ValueError(f"GLB has a degenerate mesh; position bounds: {dimensions}")
    vertices = 0
    triangles = 0
    indexed = []
    for mesh in meshes:
        for primitive in mesh.get("primitives", []):
            position = (primitive.get("attributes") or {}).get("POSITION")
            if position is not None and str(position).isdigit() and int(position) < len(accessors):
                vertices += int(accessors[int(position)].get("count", 0))
            index_accessor = primitive.get("indices")
            if isinstance(index_accessor, int) and index_accessor < len(accessors):
                triangles += int(accessors[index_accessor].get("count", 0)) // 3
            else:
                if position is not None and str(position).isdigit() and int(position) < len(accessors):
                    triangles += int(accessors[int(position)].get("count", 0)) // 3
            indexed.append(primitive)
    return {
        "magic": magic.decode("ascii"),
        "version": version,
        "declared_bytes": declared_length,
        "actual_bytes": len(data),
        "chunks": chunk_types,
        "asset_version": json_doc.get("asset", {}).get("version"),
        "mesh_count": len(meshes),
        "position_dimensions": dimensions,
        "vertices": vertices,
        "triangles": triangles,
        "has_joints": len(json_doc.get("skins", [])) > 0,
        "sha256": hashlib.sha256(data).hexdigest(),
    }


def saved_glb_candidates(history_entry):
    candidates = []
    def visit(value):
        if isinstance(value, dict):
            filename = value.get("filename")
            if isinstance(filename, str) and filename.lower().endswith(".glb"):
                subfolder = value.get("subfolder") or ""
                candidates.append({
                    "filename": filename, "subfolder": subfolder,
                    "type": value.get("type") or "output",
                })
            for child in value.values():
                if isinstance(child, (dict, list)):
                    visit(child)
        elif isinstance(value, list):
            for child in value:
                if isinstance(child, (dict, list)):
                    visit(child)
    visit(history_entry.get("outputs") or {})
    return candidates


def wait_for_history(prompt_id, timeout_s):
    started = time.time()
    last_log = started
    while True:
        hist = request_json(f"{COMFY_URL}/history/{prompt_id}", timeout=20)
        entry = hist.get(prompt_id)
        if entry:
            status = entry.get("status") or {}
            if status.get("status_str") == "error":
                raise RuntimeError("ComfyUI execution error: " + json.dumps(status.get("messages") or status))
            if status.get("status_str") == "success" or status.get("completed") is True:
                return entry
            if entry.get("outputs"):
                return entry
        if time.time() - started > timeout_s:
            raise TimeoutError(f"Prompt {prompt_id} did not finish within {timeout_s}s")
        now = time.time()
        if now - last_log >= 15:
            print(f"  waiting on ComfyUI prompt {prompt_id} ({int(now - started)}s elapsed)", flush=True)
            last_log = now
        time.sleep(2)


def run_job(job, engine, voxel_res, target_tris, timeout_s):
    slug, filename, concept_name = job
    concept = CONCEPTS / concept_name
    if not concept.is_file():
        raise FileNotFoundError(f"Concept image not found: {concept}")
    png_bytes, mask_info = prepare_rgb_alpha(concept)
    staged_name = f"csg3d_{slug}_{hashlib.sha256(png_bytes).hexdigest()[:10]}.png"
    uploaded = upload_image(staged_name, png_bytes)
    input_name = uploaded.get("name") or staged_name
    print(f"  staged {concept.name} -> ComfyUI input/{input_name}; mask fg_fraction={mask_info['foreground_fraction']}", flush=True)
    prefix = f"csg3d/{slug}"
    workflow = build_workflow(engine, input_name, prefix, voxel_res=voxel_res, target_tris=target_tris)
    result = request_json(f"{COMFY_URL}/prompt", {"prompt": workflow}, timeout=30)
    prompt_id = result.get("prompt_id")
    if not prompt_id:
        raise RuntimeError(f"ComfyUI rejected workflow: {json.dumps(result)}")
    print(f"  queued prompt {prompt_id} ({len(workflow)} nodes)", flush=True)
    history_entry = wait_for_history(prompt_id, timeout_s)
    candidates = saved_glb_candidates(history_entry)
    if not candidates:
        raise RuntimeError("Execution completed but SaveGLB exposed no GLB output: " + json.dumps(history_entry.get("outputs")))
    candidate = next((c for c in candidates if c["filename"].endswith(".glb") and c["filename"].startswith(slug)), candidates[0])
    query = urllib.parse.urlencode({
        "filename": candidate["filename"],
        "subfolder": candidate["subfolder"],
        "type": candidate["type"],
    })
    glb_bytes = request_bytes(f"{COMFY_URL}/view?{query}", timeout=120)
    fallback_path = COMFY_OUTPUT / candidate["subfolder"] / candidate["filename"] if candidate["subfolder"] else COMFY_OUTPUT / candidate["filename"]
    validation = inspect_glb(glb_bytes)
    MODELS.mkdir(parents=True, exist_ok=True)
    destination = MODELS / filename
    destination.write_bytes(glb_bytes)
    persisted = destination.read_bytes()
    if persisted != glb_bytes:
        raise RuntimeError(f"Write verification failed for {destination}")
    inspect_glb(persisted)  # re-check on disk before reporting success
    return {
        "status": "generated", "asset": slug, "concept": str(concept),
        "engine": engine, "prompt_id": prompt_id,
        "comfy_save_path": str(fallback_path), "comfy_staged_input": input_name,
        "destination": str(destination), "mask": mask_info, "validation": validation,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=("trellis2", "pixal3d"), default="trellis2")
    parser.add_argument("--voxel-res", type=int, default=1024, choices=(1024, 1152, 1280, 1408, 1536, 1664, 1792, 1920, 2048), help="Trellis2UpsampleStage target; native range is 1024–2048")
    parser.add_argument("--target-tris", type=int, default=8000)
    parser.add_argument("--timeout", type=int, default=1800, help="Seconds to wait per prompt")
    parser.add_argument("--only", action="append", choices=[j[0] for j in JOBS], help="Generate selected assets only (repeatable)")
    parser.add_argument("--free-ram", action="store_true", help="Ask Router to free DDR5 RAM after release")
    args = parser.parse_args()
    selected_jobs = [j for j in JOBS if not args.only or j[0] in args.only]
    results, failures = [], []
    acquired = False
    try:
        print("acquiring ComfyUI GPU lease through MJOLNIR Router...", flush=True)
        acquire = request_json(f"{ROUTER_URL}/vram/acquire", {"owner": "comfyui"}, timeout=90)
        acquired = True
        print("router acquire:", json.dumps(acquire), flush=True)
        # Retry one time on validation failure only when --only isn't used? No; keep failures visible.
        for job in selected_jobs:
            try:
                print(f"=== {job[0]} ===", flush=True)
                results.append(run_job(job, args.engine, args.voxel_res, args.target_tris, args.timeout))
            except Exception as exc:
                print(f"ERROR [{job[0]}]: {type(exc).__name__}: {exc}", flush=True)
                failures.append({"asset": job[0], "error": f"{type(exc).__name__}: {exc}"})
    finally:
        if acquired:
            try:
                release = request_json(f"{ROUTER_URL}/vram/release", {"owner": "comfyui", "free_ram": args.free_ram}, timeout=60)
                print("router release:", json.dumps(release), flush=True)
            except Exception as exc:
                print(f"router release error: {type(exc).__name__}: {exc}", flush=True)
    report = {"engine": args.engine, "voxel_res": args.voxel_res, "target_tris": args.target_tris,
              "ok": not failures, "results": results, "failures": failures}
    print("=== REPORT ===")
    print(json.dumps(report, indent=2))
    if failures:
        print(f"FAILED: {len(failures)} job(s) failed", flush=True)
        raise SystemExit(1)
    if not selected_jobs:
        print("No jobs selected", flush=False)


if __name__ == "__main__":
    main()


"""Read and validate Noct-Q ComfyUI PNG receipts. Does not execute a graph."""
import argparse
import copy
import json
import math
import re
from pathlib import Path

from PIL import Image
from noctq_config import CONFIG
from noctq_graph import POSE_STRENGTH, SHAPING, TURBO_SAMPLER, TURBO_SHIFT, picture_nodes, second_seed
from noctq_sizes import OWN, REFINE, TEXT, own_render, text_size

_SCHEMA = "noctq-comfy-replay/1"
_SIZE_LIMIT = 72 * 1024 * 1024  # More than any picture that is drawn here.
_GRAPH_LIMIT = 64 * 1024
_NOCT_MODELS = {
    "UNETLoader": dict(unet_name=CONFIG.unet, weight_dtype="default"),
    "CLIPLoader": dict(clip_name=CONFIG.clip, type="qwen_image", device="default"),
    "VAELoader": dict(vae_name=CONFIG.vae),
}
_TURBO_MODELS = {CONFIG.turbo_lora, "chatrlabs-omni-turbo-8step-fp32.safetensors"} - {""}
_STEM = re.compile(r"[0-9a-f]{32}\.png", re.ASCII)
_SAFE_PREFIX = re.compile(r"NoctQ_(?:Ref|Wide|Replay)_[0-9a-f]{32}", re.ASCII)


def _name(value):
    # Only controlled files staged by the existing ComfyUI upload endpoint.
    if not isinstance(value, str) or not _STEM.fullmatch(value):
        raise ValueError("Expected the basename of a staged local PNG.")
    return value


def _int(v, lo, hi, label):
    if type(v) is not int or not lo <= v <= hi:
        raise ValueError(f"Invalid {label}")
    return v


def validate_settings(*, seed, steps, cfg, width, height, max_side=2048):
    """Workbench limits. Zero seed is valid; booleans and nonfinite values are not."""
    _int(seed, 0, 2**32 - 1, "seed")
    _int(steps, 1, 100, "steps")
    if type(cfg) not in (int, float) or not 0 <= cfg <= 20 or not math.isfinite(cfg):
        raise ValueError("Invalid CFG")
    _int(width, 256, max_side, "width")
    _int(height, 256, max_side, "height")
    return dict(seed=seed, steps=steps, cfg=cfg, width=width, height=height)


def _node(graph, ident, kind, keys):
    n = graph.get(ident)
    if not isinstance(n, dict) or n.get("class_type") != kind or not isinstance(n.get("inputs"), dict):
        raise ValueError(f"Unsupported workflow node {ident}")
    if set(n) - {"class_type", "inputs", "is_changed", "_meta"}:
        raise ValueError(f"Unsupported fields in node {ident}")
    if set(n["inputs"]) != set(keys):
        raise ValueError(f"Unexpected inputs for {kind}")
    return n["inputs"]


def _fixed(g, ident, kind, expected):
    fields = _node(g, ident, kind, expected)
    if fields != expected:
        raise ValueError(f"Unsupported inputs for {kind}")
    return fields


def _decoded(graph, *, tile=False, alpha=False):
    """Check node 7 and the nodes around it. Return the picture that the next node must read, and the extra node ids."""
    extra, vae, picture = set(), ["3",0], ["7",0]
    if tile:
        _fixed(graph, "24", "SeamlessTilingVAE", dict(vae=vae, tile_x=True, tile_y=True))
        extra.add("24")
        vae = ["24",0]
    _fixed(graph, "7", "VAEDecode", dict(samples=["6",0], vae=vae))
    # Pictures made before 2026-12-22 kept the model's alpha channel.
    if "25" in graph:
        _fixed(graph, "25", "SplitImageWithAlpha", dict(image=picture))
        extra.add("25")
        picture = ["25",0]
    return picture, extra


def _typed(latent_size, size=None):
    """Whether a size that the person typed can lead to this render. Without the size, whether any can."""
    size = size or tuple(latent_size)
    return (OWN["least"] <= min(size) <= max(size) <= min(OWN["most"], OWN["shape"]*min(size)*1.02)
            and any(own_render(p, size) == tuple(latent_size) for p in TEXT))


def _tiled_decode(graph, latent_size):
    overlap = graph.get("7",{}).get("inputs",{}).get("overlap")
    allowed = (64,128) if latent_size==[1536,864] and graph["1"]["inputs"]["unet_name"]==CONFIG.unet else (64,)
    if type(overlap) is not int or overlap not in allowed:
        raise ValueError("Unsupported VAE decode overlap.")
    _fixed(graph, "7", "VAEDecodeTiled", dict(samples=["6",0], vae=["3",0],
           tile_size=512, overlap=overlap, temporal_size=64, temporal_overlap=8))


def _led(graph, fixed, model):
    """The first steps come from the words alone, and the references join in for the rest. Returns what one sampler for all steps would have."""
    words = _node(graph, "38", "TextEncodeMingImageEdit", ("clip","prompt"))
    if words["clip"] != ["2",0] or not isinstance(words["prompt"], str) or not 0 < len(words["prompt"]) <= 8192:
        raise ValueError("Invalid prompt text.")
    shared = dict(sampler_name=fixed["sampler_name"], scheduler=fixed["scheduler"])
    names = ("model","positive","negative","latent_image","add_noise","noise_seed","steps","cfg","start_at_step","end_at_step","return_with_leftover_noise",*shared)
    first, rest = (_node(graph, i, "KSamplerAdvanced", names) for i in ("39","6"))
    turn = _int(first["end_at_step"], 1, 99, "steps")
    same = {n: rest[n] for n in ("steps","cfg")}
    if (rest["noise_seed"] not in (first["noise_seed"], second_seed(_int(first["noise_seed"], 0, 2**32 - 1, "seed")))  # Older pictures have one seed twice.
            or any(first[k] != v for k,v in dict(shared, **same, model=model, positive=["38",0], negative=["38",0], latent_image=fixed["latent_image"],
                                          add_noise="enable", start_at_step=0, return_with_leftover_noise="enable").items())
            or any(rest[k] != v for k,v in dict(shared, latent_image=["39",0], add_noise="disable", start_at_step=turn, end_at_step=rest["steps"],
                                                return_with_leftover_noise="disable").items())):
        raise ValueError("Unexpected sampler settings or links.")
    return {**{k: rest[k] for k in ("model","positive","negative",*shared,"steps","cfg")}, "latent_image": first["latent_image"], "denoise": 1.0, "seed": first["noise_seed"]}


def validate_graph(graph, size, *, allow_region_4k=False):
    """Allow exactly the verified reference, wide and native Noct-Q templates."""
    if not isinstance(graph, dict) or not all(isinstance(n, dict) for n in graph.values()):
        raise ValueError("Missing or invalid ComfyUI prompt graph")
    for ident, (kind, inputs) in enumerate(_NOCT_MODELS.items(), 1):
        if kind=='UNETLoader':
            fields=_node(graph,str(ident),kind,inputs)
            names=(CONFIG.unet,'NoctQ_V4_int8_convrot.safetensors','qwen-image-2.1-step90000-FP8-comfy.safetensors')
            if fields['weight_dtype']!='default' or fields['unet_name'] not in names: raise ValueError('Unsupported diffusion checkpoint.')
        else: _fixed(graph, str(ident), kind, inputs)
    kind = graph.get("4", {}).get("class_type")
    models, denoise, tile = [], 1.0, False
    # At cfg 1 the words are encoded once, by a node without excluded words.
    once = "TextEncodeMingImageEdit" in (kind, graph.get("5", {}).get("class_type"))
    encoders = ("TextEncodeQwenImage21", "TextEncodeMingImageEdit")
    last = None
    if kind == "LoadImage":
        mode = "reference"
        twin = "10" in graph
        triple = "11" in graph
        if triple and not twin:raise ValueError("Third reference requires a second reference.")
        masked = "13" in graph or "14" in graph
        if masked and (twin or not all(k in graph for k in ("13","14"))):
            raise ValueError("Masked outpaint needs a single image and its alpha mask.")
        reference_ids=["4"]+(["10"] if twin else [])+(["11"] if triple else [])
        while twin and not triple and (more := picture_nodes(len(reference_ids)+1)[0]) in graph: reference_ids.append(more)
        image_assets=reference_ids+(["13"] if masked else [])
        expected = set("12345678") | set(image_assets) | ({"14"} if masked else set())
        enc_id, latent, out_id = "5", ["14",0] if masked else ["5",2], "8"
        if masked:
            _fixed(graph,"14","VAEEncodeForInpaint",dict(pixels=["4",0],vae=["3",0],mask=["13",1],grow_mask_by=8))
        models = [_name(_node(graph, i, "LoadImage", ("image",))["image"]) for i in image_assets]
        refs = {f"images.image_{i}":[v,0] for i,v in enumerate(reference_ids,1)}
        encoder = dict(clip=["2",0], vae=["3",0], **refs)
        produced, extra = _decoded(graph)
        expected |= extra
        latent_size = None  # Reference encoder decides dimensions; PNG size may be padded later.
        if once:
            if triple or masked:
                raise ValueError("Unsupported references for a single encoder.")
            encoder, last, latent = dict(clip=["2",0]), ["5",0], ["37",0]
            for n, source in enumerate(reference_ids):
                scaled, coded, joined = picture_nodes(n+1)[1:]
                fields = _node(graph, scaled, "ImageScale", ("image","upscale_method","width","height","crop"))
                area = [_int(fields[k], 32, 4096, k) for k in ("width","height")]
                _fixed(graph, scaled, "ImageScale", dict(image=[source,0], upscale_method="lanczos", width=area[0], height=area[1], crop="disabled"))
                _fixed(graph, coded, "VAEEncode", dict(pixels=[scaled,0], vae=["3",0]))
                _fixed(graph, joined, "ReferenceLatent", dict(conditioning=last, latent=[coded,0]))
                encoder[f"images.image_{n+1}"], last = [scaled,0], [joined,0]
                latent_size = latent_size or area
                expected |= {scaled, coded, joined}
            sheet = _node(graph, "37", "EmptyLatentImage", ("width","height","batch_size"))
            area = [sheet["width"], sheet["height"]]
            # A new picture in the manner of its references has the size of any other new picture.
            if sheet["batch_size"] != 1 or area != latent_size and tuple(area) not in {tuple(r) for row in TEXT.values() for r in row.values()} and not _typed(area, tuple(size)):
                raise ValueError("Unsupported inputs for EmptyLatentImage")
            latent_size = area
            expected.add("37")
    elif kind in encoders and graph.get("5", {}).get("class_type") == "LoadImage":
        mode = "refine"
        expected = {"1","2","3","4","5","26","27","6","7","9"}
        enc_id, latent, out_id, denoise = "4", ["27",0], "9", REFINE["denoise"]
        encoder = dict(clip=["2",0])
        models = [_name(_node(graph, "5", "LoadImage", ("image",))["image"])]
        latent_size = list(size)
        if any(v % 16 for v in latent_size) or not latent_size[0]*latent_size[1] <= REFINE["pixels"]*1.02:
            raise ValueError("Unsupported refine dimensions.")
        _fixed(graph, "26", "ImageScale", dict(image=["5",0], upscale_method="lanczos", width=size[0], height=size[1], crop="center"))
        _fixed(graph, "27", "VAEEncode", dict(pixels=["26",0], vae=["3",0]))
        produced, extra = _decoded(graph)
        expected |= extra
    elif kind in encoders:
        expected = set("123456789")
        enc_id, latent, out_id = "4", ["5",0], "9"
        encoder = dict(clip=["2",0])
        l = _node(graph, "5", "EmptyLatentImage", ("width","height","batch_size"))
        if l["batch_size"] != 1:
            raise ValueError("Only single-image rendering is allowed.")
        latent_size = [l["width"], l["height"]]
        tile = "23" in graph
        if graph.get("7",{}).get("class_type") == "VAEDecode":
            produced, extra = _decoded(graph, tile=tile)
            expected |= extra
        else:
            produced = ["7",0]
            # Pictures made before 2026-12-22 were decoded in tiles.
            _tiled_decode(graph, latent_size)
        final = tuple(size)
        known = {(tuple(r), text_size(p, a)[1]) for p, row in TEXT.items() for a, r in row.items()}
        # A tile keeps its render size, because a crop would break the match between opposite edges.
        if (tuple(latent_size), final) not in known and not _typed(latent_size, final) and not (tile and tuple(latent_size) == final and (final in {r for r, _ in known} or _typed(final))):
            raise ValueError("Unsupported text-render dimensions.")
        mode = "native" if latent_size != [1536,864] else "wide"
        if tuple(latent_size) == final:
            expected.discard("8")
        else:
            post = dict(image=produced, width=final[0], height=final[1])
            if latent_size[0] == final[0] and latent_size[1] > final[1]:
                _fixed(graph, "8", "ImageCrop", dict(post, x=0, y=(latent_size[1]-final[1])//2))
            else:
                _fixed(graph, "8", "ImageScale", dict(post, upscale_method="lanczos", crop="disabled" if latent_size[0]*final[1] == latent_size[1]*final[0] else "center"))
            produced = ["8",0]
    else:
        raise ValueError("Not a supported Noct-Q template.")
    model, sampler = ["1",0], "euler"
    bare = model
    if "29" in graph or "30" in graph:
        lora = _node(graph, "29", "LoraLoaderModelOnly", ("model","lora_name","strength_model"))
        if lora["model"] != model or lora["lora_name"] not in _TURBO_MODELS or lora["strength_model"] != 1.0:
            raise ValueError("Unsupported inputs for LoraLoaderModelOnly")
        shift = _node(graph, "30", "ModelSamplingFlux", ("model",*TURBO_SHIFT,"width","height"))
        if shift["model"] != ["29",0] or any(shift[k] != v for k,v in TURBO_SHIFT.items()):
            raise ValueError("Unsupported inputs for ModelSamplingFlux")
        area = [_int(shift[k], 32, 4096, k) for k in ("width","height")]
        if latent_size and area != latent_size:
            raise ValueError("The noise schedule belongs to another size.")
        expected |= {"29","30"}
        model, sampler = ["30",0], TURBO_SAMPLER
        bare = model
    if tile:
        _fixed(graph, "23", "SeamlessTiling", dict(model=model, tile_x=True, tile_y=True))
        expected.add("23")
        model = ["23",0]
    if "28" in graph and mode == "reference":
        _fixed(graph, "28", "QwenImage21Cache", dict(model=model, device="cpu", dtype="int8"))
        expected.add("28")
        model = ["28",0]
    if "22" in graph:
        cache = _node(graph, "22", "EasyCache", ("model","reuse_threshold","start_percent","end_percent","verbose"))
        amounts = [cache[k] for k in ("reuse_threshold","start_percent","end_percent")]
        if (cache["model"] != model or cache["verbose"] is not False or any(type(v) not in (int,float) for v in amounts)
                or not 0 < amounts[0] <= .5 or not 0 <= amounts[1] < amounts[2] <= 1):
            raise ValueError("Unsupported inputs for EasyCache")
        expected.add("22")
        model = ["22",0]
    if "20" in graph or "21" in graph:
        # Guidance shaping has one fixed recipe, so a receipt cannot smuggle in other values.
        _fixed(graph, "20", "APG", dict(model=model, **{k: SHAPING[k] for k in ("eta","norm_threshold","momentum")}))
        _fixed(graph, "21", "FreSca", dict(model=["20",0], **{k: SHAPING[k] for k in ("scale_low","scale_high","freq_cutoff")}))
        expected |= {"20","21"}
        model = ["21",0]
    led = once and mode == "reference" and "39" in graph
    if led:
        expected |= {"38","39"}
    if "65" in graph and mode == "reference":
        # The person follows the pose of a photo: a figure, the picture and the part to draw.
        _node(graph, "61", "ModelPatchLoader", ("name",))
        for k, kind in (("62","LoadImage"),("63","LoadImage"),("64","LoadImageMask")):
            n = _node(graph, k, kind, ("image",) if kind == "LoadImage" else ("image","channel"))
            if not isinstance(n["image"],str) or not re.fullmatch(r"[a-f0-9]{32}\.png", n["image"]):
                raise ValueError("Unexpected picture for the pose.")
        _fixed(graph, "65", "ZImageFunControlnet", dict(model=model, model_patch=["61",0], vae=["3",0], image=["62",0], inpaint_image=["63",0], mask=["64",0],
                                                        strength=POSE_STRENGTH, start_percent=0.0, end_percent=1.0))
        expected |= {"61","62","63","64","65"}
        model = ["65",0]
    if set(graph) != expected:
        raise ValueError("Unexpected nodes in Noct-Q graph")

    e = _node(graph, enc_id, encoders[once], (*encoder, "prompt", *(() if once else ("negative_prompt", "resolution"))))
    if any(e[k] != v for k,v in encoder.items()):
        raise ValueError("Unexpected encoder links.")
    if not once:
        _int(e["resolution"], 256, 2080, "encoder resolution")
    for field in ("prompt", *(() if once else ("negative_prompt",))):
        if not isinstance(e[field], str) or len(e[field]) > 8192:
            raise ValueError("Invalid prompt text.")
    if not e["prompt"].strip():
        raise ValueError("Prompt is empty.")
    fixed = dict(model=model, positive=last or [enc_id,0], negative=last or [enc_id,0 if once else 1],
                 latent_image=latent, sampler_name=sampler, scheduler="simple", denoise=denoise)
    last_node = graph.get("6")
    said = last_node.get("inputs") if isinstance(last_node, dict) else None
    # Somebody may have chosen others. A picture that is made larger never has them.
    if mode != "refine" and isinstance(said, dict) and all(isinstance(said.get(k), str) and re.fullmatch(r"\w{1,60}", said[k]) for k in ("sampler_name","scheduler")):
        fixed.update({k: said[k] for k in ("sampler_name","scheduler")})
    if led:
        k = _led(graph, fixed, bare)
    else:
        k = _node(graph, "6", "KSampler", (*fixed, "seed", "steps", "cfg"))
    if any(k[i] != v for i,v in fixed.items()) or once and k["cfg"] != 1:
        raise ValueError("Unexpected sampler settings or links.")
    settings = validate_settings(seed=k["seed"], steps=k["steps"], cfg=k["cfg"],
                                 width=size[0], height=size[1], max_side=4096 if mode!="reference" or allow_region_4k else 2816)
    save = _node(graph, out_id, "SaveImage", ("images","filename_prefix"))
    if save["images"] != produced or not isinstance(save["filename_prefix"],str) or not _SAFE_PREFIX.fullmatch(save["filename_prefix"]):
        raise ValueError("Unsafe output path or unsupported output node.")
    return mode, settings, models, out_id, latent_size, e.get("resolution")


def export_png(png_path, *, authorized_root, allow_region_4k=False):
    """Caller must explicitly authorize a root and select a single file."""
    root = Path(authorized_root).resolve(strict=True)
    path = Path(png_path).resolve(strict=True)
    if path.parent != root or path.suffix.lower() != ".png":
        raise ValueError("Select one PNG directly within the authorized output folder.")
    if not path.is_file() or path.stat().st_size > _SIZE_LIMIT:
        raise ValueError("PNG is too large or missing.")
    with Image.open(path, formats=["PNG"]) as im:
        text=dict(im.text)
        is_verified_composite=(allow_region_4k and re.fullmatch(r"NoctQ_Ref_[a-f0-9]{32}_00003_\.png",path.name)
                               and text.get("region_lock","").startswith("roi-composite; "))
        edge=OWN["most"]
        if getattr(im, "is_animated", False) or not 256 <= min(im.size) <= max(im.size) <= edge:
            raise ValueError("Expected a supported still output PNG.")
        size = im.size
    with Image.open(path, formats=["PNG"]) as im:
        im.verify()
    raw = text.get("prompt")
    if not isinstance(raw, str) or len(raw.encode("utf-8")) > _GRAPH_LIMIT:
        raise ValueError("No supported ComfyUI prompt metadata.")
    def unique_keys(pairs):
        result = {}
        for key, val in pairs:
            if key in result:
                raise ValueError("Duplicate graph field.")
            result[key] = val
        return result
    graph = json.loads(raw, object_pairs_hook=unique_keys)
    mode, params, refs, output, raster, enc = validate_graph(graph,size,allow_region_4k=bool(is_verified_composite))
    warnings = []
    if mode == "refine":
        warnings.append("Replay requires the original picture.")
    if mode == "reference":
        warnings.append("Replay requires the original normalized ComfyUI input images in order.")
        if "region_lock" in text:
            warnings.append("Region-lock compositing is outside the ComfyUI graph; the original mask and compositor are needed for exact replay.")
        elif path.name.endswith("_00002_.png"):
            warnings.append("This output may include workbench crop or padding outside the ComfyUI graph; inspect the requested framing in the original job.")
        else:
            warnings.append("The encoder computes the render dimensions; decoded output dimensions are not necessarily the native render dimensions.")
    return {
        "schema": _SCHEMA, "mode": mode, "settings": params, "checkpoint": graph["1"]["inputs"]["unet_name"],
        "render_dimensions": raster, "encoder_resolution": enc,
        "reference_count": len(refs), "reference_assets": [
            dict(slot=i+1, basename=name, sha256=_png_reference_sha(graph[node]))
            for i,(node,name) in enumerate(zip(("5",) if mode=="refine" else ("4","13") if "14" in graph else ("4","10","11"),refs))], "warnings": warnings,
        "workflow_api": {key: {i: copy.deepcopy(node[i]) for i in ("class_type", "inputs")}
                         for key,node in graph.items()},
    }


def _png_reference_sha(node):
    digest = node.get("is_changed")
    if isinstance(digest,list) and len(digest)==1 and isinstance(digest[0],str) and re.fullmatch(r"[0-9a-f]{64}",digest[0]):
        return digest[0]
    return None


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("png", type=Path)
    cli.add_argument("--root", required=True, type=Path)
    cli.add_argument("--api-only", action="store_true", help="Print only the ComfyUI API-format graph, not its receipt envelope.")
    options = cli.parse_args()
    receipt = export_png(options.png, authorized_root=options.root)
    print(json.dumps(receipt["workflow_api"] if options.api_only else receipt, ensure_ascii=True, indent=2))




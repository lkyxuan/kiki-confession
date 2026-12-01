#!/usr/bin/env python3
"""Wan2.2 I2V batch generator via ComfyUI API.

Usage: python gen.py jobs.json [only_name ...]
Job fields:
  name      output basename (no extension)
  image     source image path (already sized/prepped)
  prompt    positive prompt
  w, h      generation size (multiples of 16)
  frames    frame count (4n+1)
  loop      true -> first/last frame = same image (seamless loop)
  end_image optional explicit end frame
  key       "green" | "blue" | null -> flatten background to pure key colour
  out_w, out_h  final encode size
  seed
"""
import json, os, sys, time, uuid, glob, shutil, subprocess, urllib.request
import numpy as np
from PIL import Image

COMFY = "http://127.0.0.1:8188"
CDIR = os.path.expanduser("~/ComfyUI")
OUT = os.path.expanduser("~/work/out")
NEG = ("色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，"
       "丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，"
       "静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走，3D，写实，照片，变脸，换人，裸露")


def post(path, data):
    req = urllib.request.Request(COMFY + path, data=json.dumps(data).encode(), headers={"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req).read())


def get(path):
    return json.loads(urllib.request.urlopen(COMFY + path).read())


def workflow(job, img_name, end_name, prefix):
    w, h, n = job["w"], job["h"], job["frames"]
    seed = job.get("seed", 42)
    shift = job.get("shift", 5.0)
    g = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "UNETLoader", "inputs": {"unet_name": "wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors", "weight_dtype": "default"}},
        "3": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors", "strength_model": 1.0}},
        "4": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["2", 0], "lora_name": "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors", "strength_model": 1.0}},
        "5": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["3", 0], "shift": shift}},
        "6": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["4", 0], "shift": shift}},
        "7": {"class_type": "CLIPLoader", "inputs": {"clip_name": "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "type": "wan", "device": "default"}},
        "8": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["7", 0], "text": job["prompt"]}},
        "9": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["7", 0], "text": job.get("neg", NEG)}},
        "10": {"class_type": "VAELoader", "inputs": {"vae_name": "wan_2.1_vae.safetensors"}},
        "11": {"class_type": "LoadImage", "inputs": {"image": img_name}},
    }
    if end_name:
        g["12"] = {"class_type": "LoadImage", "inputs": {"image": end_name}}
        g["13"] = {"class_type": "WanFirstLastFrameToVideo", "inputs": {
            "positive": ["8", 0], "negative": ["9", 0], "vae": ["10", 0], "width": w, "height": h,
            "length": n, "batch_size": 1, "start_image": ["11", 0], "end_image": ["12", 0]}}
    else:
        g["13"] = {"class_type": "WanImageToVideo", "inputs": {
            "positive": ["8", 0], "negative": ["9", 0], "vae": ["10", 0], "width": w, "height": h,
            "length": n, "batch_size": 1, "start_image": ["11", 0]}}
    g["14"] = {"class_type": "KSamplerAdvanced", "inputs": {
        "model": ["5", 0], "add_noise": "enable", "noise_seed": seed, "steps": 4, "cfg": 1.0,
        "sampler_name": "euler", "scheduler": "simple", "positive": ["13", 0], "negative": ["13", 1],
        "latent_image": ["13", 2], "start_at_step": 0, "end_at_step": 2, "return_with_leftover_noise": "enable"}}
    g["15"] = {"class_type": "KSamplerAdvanced", "inputs": {
        "model": ["6", 0], "add_noise": "disable", "noise_seed": seed, "steps": 4, "cfg": 1.0,
        "sampler_name": "euler", "scheduler": "simple", "positive": ["13", 0], "negative": ["13", 1],
        "latent_image": ["14", 0], "start_at_step": 2, "end_at_step": 4, "return_with_leftover_noise": "disable"}}
    g["16"] = {"class_type": "VAEDecode", "inputs": {"samples": ["15", 0], "vae": ["10", 0]}}
    g["17"] = {"class_type": "SaveImage", "inputs": {"images": ["16", 0], "filename_prefix": prefix}}
    return g


def stage(path, w, h, key=None, pad=0):
    """Resize/cover-crop source to generation size, store in ComfyUI input dir."""
    im = Image.open(path)
    if im.mode == "RGBA":
        bg = Image.new("RGB", im.size, (0, 0, 255) if key == "blue" else (0, 255, 0))
        bg.paste(im, mask=im.split()[3])
        im = bg
    im = im.convert("RGB")
    s = max(w / im.width, h / im.height)
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    l, t = (im.width - w) // 2, (im.height - h) // 2
    im = im.crop((l, t, l + w, t + h))
    if pad:
        kc = (0, 0, 255) if key == "blue" else (0, 255, 0)
        sw, sh = round(w / (1 + pad)), round(h / (1 + pad))
        canvas = Image.new("RGB", (w, h), kc)
        canvas.paste(im.resize((sw, sh), Image.LANCZOS), ((w - sw) // 2, h - sh))
        im = canvas
    name = f"src_{uuid.uuid4().hex[:8]}.png"
    im.save(os.path.join(CDIR, "input", name))
    return name


def flatten_key(arr, key):
    a = arr.astype(np.int16)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    if key == "green":
        m = (g > 120) & (g - r > 50) & (g - b > 50)
        arr[m] = (0, 255, 0)
    elif key == "blue":
        m = (b > 120) & (b - r > 50) & (b - g > 50)
        arr[m] = (0, 0, 255)
    return arr


def encode(job, frames_dir, frames):
    os.makedirs(OUT, exist_ok=True)
    ow, oh = job.get("out_w", job["w"]), job.get("out_h", job["h"])
    tmp = os.path.join(frames_dir, "enc")
    os.makedirs(tmp, exist_ok=True)
    for i, f in enumerate(frames):
        im = Image.open(f).convert("RGB")
        if (im.width, im.height) != (ow, oh):
            im = im.resize((ow, oh), Image.LANCZOS)
        arr = np.array(im)
        if job.get("key"):
            arr = flatten_key(arr, job["key"])
        Image.fromarray(arr).save(os.path.join(tmp, f"{i:04d}.png"))
    fps = job.get("fps", 24)
    base = os.path.join(OUT, job["name"])
    br = job.get("bitrate", "1800k")
    # loops: drop the duplicated last frame so the seam is clean
    vf = []
    src = ["-framerate", str(fps), "-i", os.path.join(tmp, "%04d.png")]
    if job.get("loop"):
        src = ["-framerate", str(fps), "-i", os.path.join(tmp, "%04d.png"), "-frames:v", str(len(frames) - 1)]
    cmd = ["ffmpeg", "-y", "-loglevel", "error", *src, "-an", "-c:v", "libvpx-vp9", "-b:v", br,
           "-maxrate", br, "-bufsize", "3M", "-deadline", "good", "-cpu-used", "2", "-row-mt", "1",
           "-pix_fmt", "yuv420p", base + ".webm"]
    subprocess.run(cmd, check=True)
    cmd2 = ["ffmpeg", "-y", "-loglevel", "error", *src, "-an", "-c:v", "libx264", "-crf", "22", "-preset", "slow",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", base + ".mp4"]
    subprocess.run(cmd2, check=True)
    # poster = last frame (holdable)
    shutil.copy(os.path.join(tmp, f"{len(frames) - 1 - (1 if job.get('loop') else 0):04d}.png"), base + "_last.png")
    return os.path.getsize(base + ".webm")


def run(job):
    t0 = time.time()
    img = stage(job["image"], job["w"], job["h"], job.get("key"), job.get("pad", 0))
    end = None
    if job.get("loop"):
        end = img
    elif job.get("end_image"):
        end = stage(job["end_image"], job["w"], job["h"], job.get("key"), job.get("pad", 0))
    prefix = f"wan/{job['name']}_{uuid.uuid4().hex[:6]}"
    pid = post("/prompt", {"prompt": workflow(job, img, end, prefix), "client_id": "gen"})["prompt_id"]
    while True:
        h = get(f"/history/{pid}")
        if pid in h:
            st = h[pid].get("status", {})
            if st.get("status_str") == "error":
                raise RuntimeError(json.dumps(st)[:2000])
            if st.get("completed"):
                break
        time.sleep(2)
    files = sorted(glob.glob(os.path.join(CDIR, "output", prefix + "_*.png")))
    size = encode(job, os.path.dirname(files[0]), files)
    dt = time.time() - t0
    print(f"[done] {job['name']}  {len(files)}f  {size/1e6:.2f}MB  {dt:.0f}s", flush=True)
    for f in files:
        os.remove(f)
    shutil.rmtree(os.path.join(os.path.dirname(files[0]), "enc"), ignore_errors=True)


if __name__ == "__main__":
    jobs = json.load(open(sys.argv[1]))
    only = set(sys.argv[2:])
    for j in jobs:
        if only and j["name"] not in only:
            continue
        if not only and os.path.exists(os.path.join(OUT, j["name"] + ".webm")):
            print(f"[skip] {j['name']}", flush=True)
            continue
        try:
            run(j)
        except Exception as e:
            print(f"[fail] {j['name']}: {e}", flush=True)

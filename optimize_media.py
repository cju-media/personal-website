"""Make web-sized copies of the site's photos and videos.

The originals are never touched. Copies go to assets/optimized/, which the
build serves at /media/, and src/_data/mediaVariants.json records which copies
belong to which original. Pages look an original up there (see `webMedia` in
eleventy.config.js) and fall back to the original when it has no copies, so
nothing breaks while a new photo or video is waiting for its turn.

What gets a copy:
  * everything listed in src/_data/media.json, both the iCloud albums in
    assets/content/ and the files on media.cju.media
  * the Photos gallery (personal/photos/images)
  * event photos (av-events/images) and the FCCLA cards (src/assets/fccla)

Runs after sync_media_icloud.py in .github/workflows/sync-icloud-media.yml.
Finished files are skipped, so a normal night takes seconds. To run it by hand:

    pip install "pillow==12.0.0"        # and ffmpeg on the PATH
    python3 optimize_media.py

Raise SETTINGS_VERSION after changing the quality settings to redo every file.
"""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request

from PIL import Image, ImageOps

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(BASE_DIR, "assets", "optimized")
MANIFEST_PATH = os.path.join(BASE_DIR, "src", "_data", "mediaVariants.json")
MEDIA_JSON_PATH = os.path.join(BASE_DIR, "src", "_data", "media.json")
PUBLIC_PREFIX = "/media/"
GITHUB_RAW_PREFIX = "https://raw.githubusercontent.com/cju-media/personal-website/main/"

SETTINGS_VERSION = 1
IMAGE_WIDTHS = [640, 1280, 2048]
IMAGE_QUALITY = 82
VIDEO_CRF = 23
VIDEO_MAX_SIDE = 1920
VIDEO_SMALL_SIDE = 960  # second copy, for phones
# Cloudflare refuses to deploy a file over 25 MiB, so a copy near that size is
# dropped and the page keeps using the original.
MAX_FILE_BYTES = 20 * 1024 * 1024

IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp")
VIDEO_EXTS = (".mp4", ".mov", ".webm")


def find_sources():
    """Yield (key, local path or None, folder). `key` is how pages name the file."""
    with open(MEDIA_JSON_PATH) as f:
        media = json.load(f)
    for album, links in media.items():
        for link in links:
            if link.startswith(GITHUB_RAW_PREFIX):
                path = os.path.join(BASE_DIR, urllib.parse.unquote(link[len(GITHUB_RAW_PREFIX):]))
                yield link, path, album
            else:
                yield link, None, album

    folders = [
        ("personal/photos/images", "/assets/photos/images/", "photos"),
        ("av-events/images", "/assets/av-events/images/", "av-events"),
        ("src/assets/fccla", "/assets/fccla/", "fccla"),
    ]
    for folder, url_prefix, out_folder in folders:
        root = os.path.join(BASE_DIR, folder)
        for directory, _, names in sorted(os.walk(root)):
            for name in sorted(names):
                stem, ext = os.path.splitext(name)
                if stem.endswith("_thumb") or ext.lower() not in IMAGE_EXTS + VIDEO_EXTS:
                    continue
                path = os.path.join(directory, name)
                yield url_prefix + os.path.relpath(path, root).replace(os.sep, "/"), path, out_folder


def output_stem(key, folder):
    """A readable name, plus a short hash so equal file names never collide."""
    name = os.path.splitext(os.path.basename(urllib.parse.urlparse(key).path))[0]
    digest = hashlib.sha1(f"{SETTINGS_VERSION}:{key}".encode()).hexdigest()[:8]
    return f"{folder}/{urllib.parse.unquote(name)}-{digest}"


def save_webp(image, dest, **extra):
    image.save(dest, "WEBP", quality=IMAGE_QUALITY, method=6, **extra)


def optimize_image(path, stem):
    with Image.open(path) as opened:
        # Wide-gamut phone photos carry a color profile; without it their
        # colors shift.
        icc = opened.info.get("icc_profile")
        image = ImageOps.exif_transpose(opened)
        image = image.convert("RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB")

    widths = [w for w in IMAGE_WIDTHS if w < image.width] + [min(image.width, IMAGE_WIDTHS[-1])]
    variants = []
    for width in sorted(set(widths)):
        height = round(image.height * width / image.width)
        resized = image if width == image.width else image.resize((width, height), Image.LANCZOS)
        name = f"{stem}-{width}.webp"
        dest = os.path.join(OUT_DIR, name)
        save_webp(resized, dest, **({"icc_profile": icc} if icc else {}))
        if os.path.getsize(dest) >= os.path.getsize(path):
            os.remove(dest)
            continue
        variants.append({"src": PUBLIC_PREFIX + name, "width": width})
    if not variants:
        return None
    return {"type": "image", "width": image.width, "height": image.height, "variants": variants}


def probe(path):
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=codec_name,pix_fmt,width,height,color_transfer", "-of", "json", path],
        check=True, capture_output=True, text=True)
    return json.loads(result.stdout)["streams"][0]


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-y", *args], check=True)


def encode(path, dest, side):
    scale = (f"scale='if(gte(iw,ih),min(iw,{side}),-2)':'if(gte(iw,ih),-2,min(ih,{side}))':flags=lanczos,"
             "scale=trunc(iw/2)*2:trunc(ih/2)*2")
    # Every player on the site is muted, so the copy has no sound track.
    # faststart lets playback begin before the whole file has arrived.
    ffmpeg("-i", path, "-map", "0:v:0", "-an", "-map_metadata", "-1", "-vf", scale,
           "-c:v", "libx264", "-preset", "slow", "-crf", str(VIDEO_CRF), "-pix_fmt", "yuv420p",
           "-movflags", "+faststart", dest)


def optimize_video(path, stem):
    info = probe(path)
    if info.get("color_transfer") in ("smpte2084", "arib-std-b67"):
        print("  HDR video, keeping the original (a plain conversion would wash it out)")
        return None

    name = f"{stem}.mp4"
    dest = os.path.join(OUT_DIR, name)
    encode(path, dest, VIDEO_MAX_SIDE)
    if os.path.getsize(dest) >= os.path.getsize(path) and (info["codec_name"], info["pix_fmt"]) == ("h264", "yuv420p"):
        # Already compressed harder than we would: repackage it as it is.
        ffmpeg("-i", path, "-map", "0:v:0", "-an", "-map_metadata", "-1", "-c", "copy",
               "-movflags", "+faststart", dest)
    if os.path.getsize(dest) > MAX_FILE_BYTES:
        os.remove(dest)
        print("  no copy within the size limit, keeping the original")
        return None

    with tempfile.TemporaryDirectory() as tmp:
        frame = os.path.join(tmp, "frame.png")
        ffmpeg("-i", dest, "-frames:v", "1", frame)
        with Image.open(frame) as image:
            width, height = image.size
            image = image.convert("RGB")
            image.thumbnail((VIDEO_SMALL_SIDE, VIDEO_SMALL_SIDE), Image.LANCZOS)
            save_webp(image, os.path.join(OUT_DIR, f"{stem}-poster.webp"))

    entry = {"type": "video", "width": width, "height": height,
             "src": PUBLIC_PREFIX + name, "poster": f"{PUBLIC_PREFIX}{stem}-poster.webp"}
    if max(width, height) > VIDEO_SMALL_SIDE:
        small = os.path.join(OUT_DIR, f"{stem}-small.mp4")
        encode(path, small, VIDEO_SMALL_SIDE)
        if os.path.getsize(small) < os.path.getsize(dest):
            entry["small"] = f"{PUBLIC_PREFIX}{stem}-small.mp4"
        else:
            os.remove(small)
    return entry


def entry_files(entry):
    urls = [v["src"] for v in entry.get("variants", [])] + [entry.get(k) for k in ("src", "small", "poster")]
    return [os.path.join(OUT_DIR, url[len(PUBLIC_PREFIX):]) for url in urls if url]


def optimize(key, path, stem):
    ext = os.path.splitext(urllib.parse.urlparse(key).path)[1].lower()
    if ext not in IMAGE_EXTS + VIDEO_EXTS:
        return None
    work = optimize_image if ext in IMAGE_EXTS else optimize_video
    os.makedirs(os.path.dirname(os.path.join(OUT_DIR, stem)), exist_ok=True)
    if path:
        return work(path, stem)
    with tempfile.TemporaryDirectory() as tmp:
        download = os.path.join(tmp, "download" + ext)
        request = urllib.request.Request(urllib.parse.quote(key, safe=":/%"), headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request, timeout=120) as response, open(download, "wb") as out:
            while chunk := response.read(1 << 20):
                out.write(chunk)
        return work(download, stem)


def main():
    old = {}
    if os.path.exists(MANIFEST_PATH):
        with open(MANIFEST_PATH) as f:
            old = json.load(f)

    manifest, failed = {}, 0
    for key, path, folder in find_sources():
        if key in manifest:
            continue
        stem = output_stem(key, folder)
        known = old.get(key)
        # An entry with "original": true was tried and is best left alone.
        if known and known.get("stem") == stem and all(map(os.path.exists, entry_files(known))):
            manifest[key] = known
            continue
        if path and not os.path.exists(path):
            print(f"Missing file, skipping: {path}")
            continue
        print(f"Optimizing {key}", flush=True)
        try:
            manifest[key] = {"stem": stem, **(optimize(key, path, stem) or {"original": True})}
        except Exception as e:  # one bad file must not hold back the rest
            print(f"  failed, the page will use the original: {e}")
            failed += 1
            if known and all(map(os.path.exists, entry_files(known))):
                manifest[key] = known

    # Drop copies whose original has left the albums.
    keep = {f for entry in manifest.values() for f in entry_files(entry)}
    for directory, _, names in os.walk(OUT_DIR):
        for name in names:
            file = os.path.join(directory, name)
            if file not in keep:
                print(f"Removing unused copy: {os.path.relpath(file, BASE_DIR)}")
                os.remove(file)

    with open(MANIFEST_PATH, "w") as f:
        json.dump(manifest, f, indent=2, sort_keys=True)
        f.write("\n")
    print(f"{len(manifest)} files listed, {failed} failed.")
    # Failures are retried on the next run.
    return 0


if __name__ == "__main__":
    sys.exit(main())

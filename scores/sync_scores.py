"""Copy what the site needs from the public cju-media/Scores repo.

Each folder under Originals/, Arrangements/ and Media Scores/ becomes a page
on the site. This script records those works in scores.json and copies their
PDFs and recordings into files/, so building the site never needs the network.
Only files that changed since the last run are fetched.

Recordings that browsers can't all play, or that are over Cloudflare's 25 MiB
limit per file, are converted to MP3, which needs ffmpeg.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata

REPO_URL = os.environ.get("SCORES_REPO", "https://github.com/cju-media/Scores.git")
BRANCH = "main"
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
JSON_PATH = os.path.join(BASE_DIR, "scores.json")
FILES_DIR = os.path.join(BASE_DIR, "files")

SECTIONS = {
    "Originals": "originals",
    "Arrangements": "arrangements",
    "Media Scores": "media-scores",
}

AUDIO_EXTENSIONS = {".mp3", ".m4a", ".wav", ".aif", ".aiff", ".flac", ".ogg"}
WEB_AUDIO_EXTENSIONS = {".mp3", ".m4a"}
# Cloudflare refuses files over 25 MiB. Stay a little under it.
MAX_BYTES = 24 * 1024 * 1024
MAX_KBPS = 192
MIN_KBPS = 64


def slugify(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def unique(name, taken):
    """Add -2, -3, ... to a name that is already in use."""
    stem, ext = os.path.splitext(name)
    candidate, n = name, 2
    while candidate in taken:
        candidate, n = f"{stem}-{n}{ext}", n + 1
    taken.add(candidate)
    return candidate


def git(repo, *args):
    return subprocess.run(
        ["git", "-C", repo, *args], check=True, stdout=subprocess.PIPE
    ).stdout


def list_works(repo):
    """Group the repo's files as {(section folder, work folder): {path: blob}}."""
    works = {}
    for entry in git(repo, "ls-tree", "-r", "-z", "HEAD").decode().split("\0"):
        if not entry:
            continue
        meta, path = entry.split("\t", 1)
        _mode, kind, blob = meta.split()
        parts = path.split("/", 2)
        if kind == "blob" and len(parts) == 3 and parts[0] in SECTIONS:
            works.setdefault((parts[0], parts[1]), {})[parts[2]] = blob
    return works


def is_recording(path):
    # Ableton keeps samples and takes inside "<name> Project" folders.
    in_project = any(d.endswith(" Project") for d in path.split("/")[:-1])
    return os.path.splitext(path)[1].lower() in AUDIO_EXTENSIONS and not in_project


def pick_files(files):
    """Return (readme, score, parts, recordings) as paths inside a work."""
    readme = next((p for p in files if p.lower() == "readme.md"), None)
    pdfs = sorted(p for p in files if p.lower().endswith(".pdf"))
    parts = [p for p in pdfs if p.lower().startswith("parts/")]
    top_level = [p for p in pdfs if "/" not in p]
    # Fall back to a full score kept in a subfolder, as Apollo's is.
    candidates = top_level or [
        p for p in pdfs if p not in parts and re.search(r"full\s*score", p, re.I)
    ]
    score = next(
        (p for p in candidates if re.search(r"full\s*score", p, re.I)),
        candidates[0] if candidates else None,
    )
    return readme, score, parts, sorted(p for p in files if is_recording(p))


def convert_to_mp3(source, target):
    duration = float(
        subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "csv=p=0", source],
            check=True, stdout=subprocess.PIPE,
        ).stdout
    )
    kbps = min(MAX_KBPS, int(MAX_BYTES * 8 / duration / 1000))
    if kbps < MIN_KBPS:
        raise ValueError(f"{duration / 60:.0f} minutes is too long to fit in 24 MiB")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", source, "-map", "0:a:0", "-map_metadata", "-1",
         "-c:a", "libmp3lame", "-b:a", f"{kbps}k", target],
        check=True,
    )


def main():
    previous = {}
    if os.path.exists(JSON_PATH):
        with open(JSON_PATH, encoding="utf-8") as f:
            for work in json.load(f):
                for item in [work["score"], *work["parts"], *work["audio"]]:
                    if item:
                        previous[(item["blob"], item["file"])] = True

    with tempfile.TemporaryDirectory() as tmp:
        repo = os.path.join(tmp, "Scores")
        staged = os.path.join(tmp, "files")
        # A clone without file contents. Git then fetches only what is read.
        subprocess.run(
            ["git", "clone", "-q", "--depth", "1", "--branch", BRANCH,
             "--filter=blob:none", "--no-checkout", REPO_URL, repo],
            check=True,
        )
        found = list_works(repo)
        if not found:
            sys.exit("No works found in the Scores repo, so nothing was changed.")

        taken_slugs = {slug: set() for slug in SECTIONS.values()}
        works, wanted = [], set()

        for (section_dir, folder), files in sorted(found.items()):
            section = SECTIONS[section_dir]
            slug = unique(slugify(folder) or "untitled", taken_slugs[section])
            readme, score, parts, recordings = pick_files(files)
            taken_names = set()

            def store(path, audio=False):
                """Copy one file of this work and return its scores.json entry."""
                blob = files[path]
                stem, ext = os.path.splitext(os.path.basename(path))
                ext = ext.lower()
                name = slugify(stem) or "file"
                size = None
                if audio:
                    size = int(git(repo, "cat-file", "-s", blob))
                convert = audio and (ext not in WEB_AUDIO_EXTENSIONS or size > MAX_BYTES)
                name = unique(name + (".mp3" if convert else ext), taken_names)
                relative = f"{section}/{slug}/{name}"
                item = {"name": os.path.basename(path), "file": relative, "blob": blob}

                current = os.path.join(FILES_DIR, relative)
                if (blob, relative) not in previous or not os.path.exists(current):
                    target = os.path.join(staged, relative)
                    os.makedirs(os.path.dirname(target), exist_ok=True)
                    source = os.path.join(tmp, "source" + ext) if convert else target
                    with open(source, "wb") as out:
                        subprocess.run(["git", "-C", repo, "cat-file", "blob", blob],
                                       check=True, stdout=out)
                    if convert:
                        convert_to_mp3(source, target)
                    if os.path.getsize(target) > MAX_BYTES:
                        os.remove(target)
                        raise ValueError("the file is over Cloudflare's size limit")
                    print(f"Updated {relative}")
                wanted.add(relative)
                return item

            def try_store(path, audio=False):
                try:
                    return store(path, audio)
                except (subprocess.CalledProcessError, ValueError, OSError) as err:
                    # Leave this file off the page rather than block the rest.
                    print(f"::warning::Skipped {section_dir}/{folder}/{path}: {err}")
                    return None

            works.append({
                "section": section,
                "folder": folder,
                "slug": slug,
                "readme": git(repo, "cat-file", "blob", files[readme]).decode("utf-8", "replace")
                if readme else "",
                "score": try_store(score) if score else None,
                "parts": [i for i in map(try_store, parts) if i],
                "audio": [i for i in (try_store(p, True) for p in recordings) if i],
            })

        # Everything is fetched, so it is now safe to change the site's copy.
        if os.path.isdir(staged):
            shutil.copytree(staged, FILES_DIR, dirs_exist_ok=True)
        for root, dirs, names in os.walk(FILES_DIR, topdown=False):
            for name in names:
                path = os.path.join(root, name)
                if os.path.relpath(path, FILES_DIR).replace(os.sep, "/") not in wanted:
                    os.remove(path)
            if root != FILES_DIR and not os.listdir(root):
                os.rmdir(root)
        with open(JSON_PATH, "w", encoding="utf-8") as f:
            json.dump(works, f, indent=2, ensure_ascii=False)
            f.write("\n")
        print(f"{len(works)} works in scores.json")


if __name__ == "__main__":
    main()

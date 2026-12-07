"""Loopback preview and reviewed static export. The website itself needs no Python."""
import argparse
import json
import mimetypes
import re
import shutil
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent


class LocalReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = set()
        self.manifests = set()

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name not in {"href", "src", "poster", "data-poster", "data-assets"} or not value:
                continue
            url = urlsplit(value)
            if url.scheme or url.netloc or not url.path:
                continue
            self.paths.add(unquote(url.path))
            if name == "data-assets":
                self.manifests.add(unquote(url.path))


def site_files():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    refs = LocalReferences()
    refs.feed(html)
    if (ROOT / "404.html").is_file():
        refs.paths.add("404.html")
    files = {}
    web_assets = (ROOT / "assets/web").resolve()

    def reviewed_file(name):
        path = (ROOT / name).resolve()
        if name not in {"404.html", "styles.css", "script.js"} and not path.is_relative_to(web_assets):
            raise ValueError(f"Use a reviewed copy in assets/web for {name!r}")
        if Path(name).is_absolute() or ".." in Path(name).parts or not path.is_file() or (ROOT / name).is_symlink():
            raise ValueError(f"Missing or invalid relative file reference: {name!r}")
        return path

    # Dynamic imports, WASM, ONNX and scene files are explicitly enumerated.
    # The manifest adds no permission to serve files outside reviewed web assets.
    for name in refs.manifests:
        manifest = json.loads(reviewed_file(name).read_text(encoding="utf-8"))
        if not isinstance(manifest, dict) or not isinstance(manifest.get("files"), list):
            raise ValueError(f"Invalid asset manifest: {name!r}")
        for item in manifest["files"]:
            if not isinstance(item, str) or urlsplit(item).scheme or urlsplit(item).netloc:
                raise ValueError(f"Invalid asset manifest entry: {item!r}")
            refs.paths.add(item)
    for name in sorted(refs.paths):
        path = reviewed_file(name)
        files[name] = path
    return html.encode("utf-8"), files


def export(directory):
    page, files = site_files()
    destination = Path(directory).resolve()
    # An existing output may be refreshed. Unknown or obsolete files must never
    # travel with the new export, and a collaborator's files must never be erased.
    expected = {"index.html", *files}
    unexpected = [p for p in destination.rglob("*")
                  if p.is_symlink() or (p.is_file() and p.relative_to(destination).as_posix() not in expected)]
    if unexpected:
        raise ValueError(f"{directory} contains other files. Choose a fresh directory with 'python3 site.py export NEW_FOLDER'.")
    destination.mkdir(parents=True, exist_ok=True)
    for name, source in files.items():
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    (destination / "index.html").write_bytes(page)
    size = len(page) + sum(path.stat().st_size for path in files.values())
    print(f"Static files ready in {directory} ({len(expected)} files, {size / 2**20:.2f} MiB).")


def byte_interval(header, size):
    if header is None:
        return 0, size - 1
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header.strip())
    if not match or not any(match.groups()):
        raise ValueError
    first, last = match.groups()
    if not first:
        if int(last) <= 0 or size == 0:
            raise ValueError
        return max(0, size - int(last)), size - 1
    start = int(first)
    end = min(int(last), size - 1) if last else size - 1
    if start > end:
        raise ValueError
    return start, end


class PreviewHandler(BaseHTTPRequestHandler):
    def do_HEAD(self):
        self.serve_file(send_body=False)

    def do_GET(self):
        self.serve_file(send_body=True)

    def serve_file(self, send_body):
        name = unquote(urlsplit(self.path).path).removeprefix("/") or "index.html"
        try:
            page, files = site_files()
        except (ValueError, OSError) as error:
            self.send_error(500, str(error))
            return
        if name != "index.html" and name not in files:
            self.send_error(404)
            return
        source = files.get(name)
        size = source.stat().st_size if source else len(page)
        content_type = mimetypes.guess_type(name)[0] or "application/octet-stream"
        requested_range = self.headers.get("Range")
        try:
            start, end = byte_interval(requested_range, size)
        except ValueError:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.end_headers()
            return
        self.send_response(404 if name == "404.html" else 206 if requested_range else 200)
        self.send_header("Content-Type", content_type)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(end - start + 1))
        if requested_range:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if not send_body:
            return
        try:
            if source:
                with source.open("rb") as stream:
                    stream.seek(start)
                    remaining = end - start + 1
                    while remaining:
                        chunk = stream.read(min(128 * 1024, remaining))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
            else:
                self.wfile.write(page[start:end + 1])
        except (BrokenPipeError, ConnectionResetError):
            pass  # Changing a video's seek position may cancel the previous range.


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action")
    preview = actions.add_parser("preview", help="Preview on this machine")
    preview.add_argument("--port", type=int, default=8000)
    publishable = actions.add_parser("export", help="Write the static website to a local directory")
    publishable.add_argument("directory", nargs="?", default="dist")
    args = parser.parse_args()
    if args.action == "export":
        export(args.directory)
        return
    site_files()
    port = getattr(args, "port", 8000)
    with ThreadingHTTPServer(("127.0.0.1", port), PreviewHandler) as server:
        print(f"Bi-HAM preview at http://localhost:{port} (Ctrl+C to stop)", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as error:
        raise SystemExit(str(error))

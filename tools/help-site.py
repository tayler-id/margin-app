"""Copies Margin Help out of the built web bundle into a folder GitHub Pages can serve: help.html
as index.html, and only the assets it loads. Run after `make web`."""
import pathlib, re, shutil, sys

web, site = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
if site.exists():
    shutil.rmtree(site)
site.mkdir(parents=True)
html = (web / "help.html").read_text()
(site / "index.html").write_text(html)
needed, queue = set(), re.findall(r'(?:src|href)="\./(assets/[^"]+)"', html)
if not queue:
    sys.exit("help.html loads no assets, so the bundle is not the Help page")
while queue:
    rel = queue.pop()
    if rel in needed:
        continue
    needed.add(rel)
    path = web / rel
    if not path.exists():
        sys.exit(f"help.html needs {rel}, which the bundle does not hold")
    if path.suffix in (".js", ".css"):
        for found in re.findall(r'["(\'](?:\./|/assets/|assets/)?([\w.-]+\.(?:js|css|woff2?|ttf|svg|png))["\')]', path.read_text(errors="replace")):
            if (web / "assets" / found).exists():
                queue.append(f"assets/{found}")
for rel in sorted(needed):
    (site / rel).parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(web / rel, site / rel)
(site / ".nojekyll").write_text("")
# Sparkle's feed (M39.10) is served beside the guide, from the copy each release writes in the repository.
if len(sys.argv) > 3 and pathlib.Path(sys.argv[3]).exists():
    shutil.copy2(sys.argv[3], site / "appcast.xml")
print(f"{len(needed)} files in {site}")

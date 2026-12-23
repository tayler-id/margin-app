"""Copies Margin Help out of the built web bundle into a folder GitHub Pages can serve: help.html
as index.html, and only the assets it loads. Run after `make web`."""
import pathlib, re, shutil, sys
from html import escape
from string import Template
from xml.etree import ElementTree

web, site = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
if site.exists():
    shutil.rmtree(site)
site.mkdir(parents=True)
html = (web / "help.html").read_text()
needed, queue = set(), re.findall(r'(?:src|href)="\./(assets/[^"]+)"', html)
if not queue:
    sys.exit("help.html loads no assets, so the bundle is not the Help page")
root = pathlib.Path(__file__).resolve().parents[1]
feed = pathlib.Path(sys.argv[3]) if len(sys.argv) > 3 else None
download = "https://github.com/tayler-id/margin-releases/releases/latest"
if feed and feed.is_file():
    enclosure = ElementTree.parse(feed).find("channel/item/enclosure")
    if enclosure is not None:
        download = enclosure.attrib["url"]
header = Template((root / "help/site-header.html").read_text()).substitute(download=escape(download))
if html.count("<body>") != 1 or html.count("</head>") != 1:
    sys.exit("Expected one head and one body in help.html")
html = html.replace("</head>", '  <link rel="icon" href="./assets/mark.svg">\n    <link rel="stylesheet" href="./assets/site.css">\n  </head>')
html = html.replace("<body>", "<body>\n" + header)
(site / "index.html").write_text(html)
extras = {"assets/mark.svg": root / "docs/site/mark.svg", "assets/site.css": root / "help/site.css"}
queue.extend(extras)
while queue:
    rel = queue.pop()
    if rel in needed:
        continue
    needed.add(rel)
    path = extras.get(rel, web / rel)
    if not path.exists():
        sys.exit(f"help.html needs {rel}, which the bundle does not hold")
    if path.suffix in (".js", ".css"):
        for found in re.findall(r'["(\'](?:\./|/assets/|assets/)?([\w.-]+\.(?:js|css|woff2?|ttf|svg|png))["\')]', path.read_text(errors="replace")):
            if (web / "assets" / found).exists():
                queue.append(f"assets/{found}")
for rel in sorted(needed):
    (site / rel).parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(extras.get(rel, web / rel), site / rel)
(site / ".nojekyll").write_text("")
# Sparkle's feed (M39.10) is served beside the guide, from the copy each release writes in the repository.
if feed and feed.is_file():
    shutil.copy2(feed, site / "appcast.xml")
print(f"{len(needed)} files in {site}")

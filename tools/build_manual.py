#!/usr/bin/env python3
"""Builds the manual out of the pages in docs/.

    python3 tools/build_manual.py          the HTML and the PDF
    python3 tools/build_manual.py --html   the HTML only

The pages are joined in reading order into one HTML file that holds everything, pictures and
typeface included, so that it can be copied, mailed and read without a network. It goes to
public/manual.html, where the program opens it with F1, and a PDF is printed from it to
build/NURBS-Studio-Manual.pdf.

Needs pandoc, and for the PDF node with the packages of this project (Playwright's Chromium).
Pictures are made smaller for the HTML when Pillow is there; without it they go in as they are.
"""

from __future__ import annotations

import base64
import html
import io
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
BUILD = ROOT / "build"

# (page, the short name it has in the list of chapters)
PAGES: list[tuple[str, list[tuple[str, str]]]] = [
    ("First steps", [
        ("START_HERE", "Start here"),
        ("INSTALLATION_LINUX", "Installation on Linux"),
        ("INSTALLATION_WINDOWS", "Installation on Windows and macOS"),
        ("QUICK_START", "A first model"),
        ("FROM_RHINO", "For those who know Rhino"),
    ]),
    ("Working with it", [
        ("THE_WINDOW", "The window"),
        ("MODELLING", "Modelling"),
        ("DRAWINGS", "Drawings on paper"),
        ("RENDERING", "Pictures and films"),
        ("FILES", "Files"),
        ("PRINTABLE_EXHIBITS", "Exhibits to print"),
    ]),
    ("Making it work by itself", [
        ("GRAPH", "The graph"),
        ("PYTHON", "Python scripts"),
        ("PLUGINS", "Plugins"),
        ("THE_COMMAND_LINE", "The command line"),
        ("THE_API", "The API"),
    ]),
    ("When something is not as it should be", [
        ("TROUBLESHOOTING", "Troubleshooting"),
        ("KNOWN_LIMITATIONS", "Known limitations"),
    ]),
    ("Reference", [
        ("COMMANDS", "Every command"),
        ("COMPONENTS", "Every component of the graph"),
        ("RHINOSCRIPT", "Every method of RhinoScript"),
    ]),
]
STEMS = [stem for _, pages in PAGES for stem, _ in pages]


def slug(stem: str) -> str:
    return stem.lower().replace("_", "-")


def picture(name: str) -> str:
    """A picture as part of the page."""
    raw = (DOCS / name).read_bytes()
    kind = "png"
    try:
        from PIL import Image

        im = Image.open(io.BytesIO(raw)).convert("RGB")
        if im.width > 1440:
            im = im.resize((1440, round(im.height * 1440 / im.width)), Image.LANCZOS)
        out = io.BytesIO()
        im.save(out, "WEBP", quality=88, method=6)
        if len(out.getvalue()) < len(raw):
            raw, kind = out.getvalue(), "webp"
    except ImportError:
        pass
    return f"data:image/{kind};base64,{base64.b64encode(raw).decode()}"


def page(stem: str) -> str:
    """One page as HTML: its headings under the chapter's name, its links pointing into the manual."""
    text = (DOCS / f"{stem}.md").read_text(encoding="utf8")
    done = subprocess.run(
        ["pandoc", "--from", "gfm+attributes", "--to", "html5", "--wrap=none", "--no-highlight", f"--id-prefix={slug(stem)}--"],
        input=text, capture_output=True, text=True, check=True,
    ).stdout

    def link(m: re.Match[str]) -> str:
        target = m.group(1)
        if target.startswith(("http", "mailto:", "data:")):
            return m.group(0)
        file, _, part = target.partition("#")
        if not file:
            return f'href="#{slug(stem)}--{part.removeprefix(slug(stem) + "--")}"'
        name = Path(file).stem
        if name not in STEMS:
            raise SystemExit(f"docs/{stem}.md points to {target}, which is not in the manual.")
        return f'href="#{slug(name)}{"--" + part if part else ""}"'

    done = re.sub(r'href="([^"]*)"', link, done)
    done = re.sub(r'<img src="([^"]+)"', lambda m: f'<img loading="lazy" src="{picture(m.group(1))}"', done)
    # A picture in a paragraph of its own is a figure, and what it says of itself its caption.
    done = re.sub(
        r'<p><img ([^>]*?)alt="([^"]*)"([^>]*)/?></p>',
        lambda m: f'<figure><img {m.group(1)}alt="{m.group(2)}"{m.group(3)}><figcaption>{m.group(2)}</figcaption></figure>', done,
    )
    done = re.sub(r"<figure>\s*<figure>|</figure>\s*</figure>", lambda m: m.group(0)[: len(m.group(0)) // 2].strip() or "", done)
    done = re.sub(r"<table[^>]*>", '<div class="table"><table>', done).replace("</table>", "</table></div>")
    # The page's own title is the chapter's.
    done = re.sub(r'<h1[^>]*>(.*?)</h1>', lambda m: f'<h1>{m.group(1)}</h1>', done, count=1, flags=re.S)
    kind = " reference" if stem in ("COMMANDS", "COMPONENTS", "RHINOSCRIPT") else ""
    return f'<section class="chapter{kind}" id="{slug(stem)}">\n{done}\n</section>\n'


def contents(bodies: dict[str, str]) -> str:
    out = []
    for part, pages in PAGES:
        out.append(f"<li class='part'>{html.escape(part)}<ol>")
        for stem, name in pages:
            subs = re.findall(r'<h2 id="([^"]+)">(.*?)</h2>', bodies[stem], flags=re.S)
            inner = "".join(f'<li><a href="#{i}">{re.sub(r"<[^>]+>", "", t)}</a></li>' for i, t in subs)
            out.append(f'<li><a href="#{slug(stem)}">{html.escape(name)}</a>{f"<ol>{inner}</ol>" if inner else ""}</li>')
        out.append("</ol></li>")
    return "<ol>" + "".join(out) + "</ol>"


def fonts() -> str:
    out = []
    for weight in (400, 700):
        found = ROOT / "node_modules/@fontsource/jetbrains-mono/files" / f"jetbrains-mono-latin-{weight}-normal.woff2"
        if found.exists():
            data = base64.b64encode(found.read_bytes()).decode()
            out.append(f"@font-face{{font-family:'JetBrains Mono';font-weight:{weight};src:url(data:font/woff2;base64,{data}) format('woff2')}}")
    return "".join(out)


STYLE = """
:root{--paper:#0d1117;--panel:#161b22;--line:#30363d;--ink:#e6edf3;--muted:#9da7b3;--link:#58a6ff;--code:#161b22;--mark:#f0883e}
:root[data-theme=light]{--paper:#fff;--panel:#f6f8fa;--line:#d0d7de;--ink:#1f2328;--muted:#59636e;--link:#0969da;--code:#f6f8fa;--mark:#bc4c00}
*{box-sizing:border-box}
html{scroll-padding-top:1rem}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.62 system-ui,"Segoe UI","Helvetica Neue",Arial,"Liberation Sans",sans-serif;display:grid;grid-template-columns:19rem minmax(0,1fr)}
nav{position:sticky;top:0;height:100vh;overflow-y:auto;padding:1.2rem 1rem 2rem;border-right:1px solid var(--line);background:var(--panel);font-size:14px;line-height:1.45}
nav .name{font:700 15px "JetBrains Mono",monospace;margin:0 0 .2rem}
nav .version{color:var(--muted);margin:0 0 1rem}
nav ol{list-style:none;margin:0;padding:0}
nav li{margin:.15rem 0}
nav li.part{margin-top:1.1rem;color:var(--muted);font-size:13px}
nav li.part>ol{font-size:14px;margin-top:.3rem}
nav li ol ol{display:none;padding-left:.9rem;border-left:1px solid var(--line);margin:.2rem 0 .4rem .1rem}
nav li.open>ol{display:block}
nav a{color:var(--ink);text-decoration:none;display:block;padding:.1rem .3rem;border-radius:4px}
nav ol ol ol a{color:var(--muted)}
nav a:hover,nav a:focus-visible{background:var(--paper)}
nav a.here{color:var(--link)}
.tools{display:flex;gap:.5rem;margin:0 0 .4rem}
input[type=search]{width:100%;font:inherit;padding:.4rem .5rem;border:1px solid var(--line);border-radius:6px;background:var(--paper);color:var(--ink)}
button{font:inherit;padding:.35rem .6rem;border:1px solid var(--line);border-radius:6px;background:var(--paper);color:var(--ink);cursor:pointer}
#found{list-style:none;margin:0 0 1rem;padding:0}
#found li{margin:.3rem 0}
#found small{color:var(--muted);display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
main{padding:2.5rem clamp(1rem,5vw,4.5rem) 6rem;min-width:0}
.chapter{max-width:50rem;margin:0 0 5rem}
.reference{max-width:62rem}
h1,h2,h3{font-family:"JetBrains Mono",monospace;line-height:1.25;text-wrap:balance}
h1{font-size:1.9rem;margin:0 0 1.2rem;padding-top:.4rem}
h2{font-size:1.25rem;margin:2.6rem 0 .8rem}
h3{font-size:1rem;margin:1.8rem 0 .5rem}
a{color:var(--link)}
code{font:.86em "JetBrains Mono",ui-monospace,monospace;background:var(--code);border:1px solid var(--line);border-radius:4px;padding:.08em .32em;overflow-wrap:anywhere}
pre{background:var(--code);border:1px solid var(--line);border-radius:6px;padding:.8rem 1rem;overflow-x:auto;line-height:1.5}
pre code{background:none;border:0;padding:0;font-size:13px;overflow-wrap:normal}
.table{overflow-x:auto;margin:1rem 0}
table{border-collapse:collapse;width:100%;font-size:15px}
th,td{text-align:left;vertical-align:top;padding:.45rem .7rem;border-bottom:1px solid var(--line)}
th{color:var(--muted);font-weight:600}
td:first-child code{white-space:nowrap}
.reference td{font-size:14px}
figure{margin:1.4rem 0}
figure img,td img{max-width:100%;height:auto;border:1px solid var(--line);border-radius:6px;display:block}
td img{margin-bottom:.5rem}
figcaption{color:var(--muted);font-size:14px;margin-top:.45rem}
.cover{display:none}
@media (max-width:900px){body{display:block}nav{position:static;height:auto;border-right:0;border-bottom:1px solid var(--line)}nav li ol ol{display:none!important}}
@media print{
:root,:root[data-theme]{--paper:#fff;--panel:#f6f8fa;--line:#d0d7de;--ink:#1f2328;--muted:#59636e;--link:#0550ae;--code:#f6f8fa}
body{display:block;font-size:10.5pt;line-height:1.5}
nav{position:static;height:auto;border:0;background:none;break-after:page;padding:0;font-size:10.5pt}
nav .name,nav .version,.tools,#found{display:none}
nav::before{content:"Contents";display:block;font:700 18pt "JetBrains Mono",monospace;margin-bottom:.6rem}
nav li ol ol{display:none!important}
nav li.part{font-size:10pt;break-inside:avoid}
main{padding:0}
.chapter{max-width:none;margin:0;break-before:page}
h1{font-size:18pt}h2{font-size:13pt;break-after:avoid}h3{font-size:11pt;break-after:avoid}
figure,pre,tr{break-inside:avoid}
p:has(+figure),p:has(+pre),p:has(+.table),p:has(+table),p:has(+ul),p:has(+ol),thead,tbody tr:first-child,tbody tr:nth-last-child(2){break-after:avoid}
p{orphans:3;widows:3}
nav a.here{color:inherit}
figure img{max-height:15cm;width:auto}
pre{white-space:pre-wrap}
table{font-size:9.5pt}
.reference td{font-size:8.5pt;padding:.25rem .5rem}
.table{overflow:visible}
a{text-decoration:none}
.cover{display:flex;flex-direction:column;justify-content:center;height:24cm;break-after:page}
.cover h1{font-size:34pt;margin:0 0 .4rem}
.cover p{font-size:13pt;color:var(--muted);margin:.2rem 0}
.cover img{width:100%;border:1px solid var(--line);border-radius:6px;margin-top:1.2cm}
}
"""

SCRIPT = """
const root=document.documentElement,key='nurbs-studio-manual';
let kept={};try{kept=JSON.parse(localStorage.getItem(key)||'{}')}catch{}
root.dataset.theme=new URLSearchParams(location.search).get('theme')||kept.theme||'dark';
document.getElementById('theme').onclick=()=>{root.dataset.theme=root.dataset.theme==='light'?'dark':'light';try{localStorage.setItem(key,JSON.stringify({theme:root.dataset.theme}))}catch{}};
const links=[...document.querySelectorAll('nav li a')],chapters=[...document.querySelectorAll('.chapter')];
const here=()=>{let now=chapters[0];for(const c of chapters)if(c.getBoundingClientRect().top<120)now=c;
for(const a of links){const on=a.getAttribute('href')==='#'+now.id;a.classList.toggle('here',on);if(a.closest('li.part>ol>li')===a.parentElement)a.parentElement.classList.toggle('open',on)}};
addEventListener('scroll',here,{passive:true});here();
// On paper the contents come after the cover.
const nav=document.querySelector('nav'),cover=document.querySelector('.cover'),home=nav.nextSibling;
addEventListener('beforeprint',()=>cover.after(nav));addEventListener('afterprint',()=>home.before(nav));
// Search: headings, paragraphs and rows of the tables that have every word.
const box=document.getElementById('find'),list=document.getElementById('found');
let index;const read=()=>index??=[...document.querySelectorAll('main h1,main h2,main h3,main p,main li,main tr,main pre')].map((e)=>({e,t:e.textContent.replace(/\\s+/g,' ').trim(),h:/^H/.test(e.tagName)}));
box.oninput=()=>{const words=box.value.toLowerCase().split(/\\s+/).filter(Boolean);list.replaceChildren();if(!words.join('').length||words.join('').length<2)return;
const start=words.join(' ');
const hits=read().filter((x)=>{const t=x.t.toLowerCase();return words.every((w)=>t.includes(w))});
const rank=(x)=>{const t=x.t.toLowerCase();return t.startsWith(start)?0:x.h?1:t.startsWith(words[0])?2:3};
hits.sort((a,b)=>rank(a)-rank(b));
for(const x of hits.slice(0,40)){const li=document.createElement('li'),a=document.createElement('a'),s=document.createElement('small');a.href='#';a.textContent=x.t.length>60?x.t.slice(0,60).replace(/\\s+\\S*$/,'')+'…':x.t;s.textContent=x.e.closest('.chapter')?.querySelector('h1')?.textContent??'';a.onclick=(ev)=>{ev.preventDefault();x.e.scrollIntoView({block:'center'});x.e.animate([{background:'color-mix(in srgb,var(--mark) 45%,transparent)'},{background:'transparent'}],{duration:1800})};a.append(s);li.append(a);list.append(li)}
if(!hits.length){const li=document.createElement('li');li.textContent='Nothing has these words.';list.append(li)}};
const go=new URLSearchParams(location.search).get('find');if(go){box.value=go;box.oninput()}
"""


def counted(bodies: dict[str, str]) -> None:
    """The numbers said in the text are those of the reference chapters."""
    def said(stem: str, pattern: str) -> int:
        m = re.search(pattern, (DOCS / f"{stem}.md").read_text(encoding="utf8"))
        if not m:
            raise SystemExit(f"docs/{stem}.md no longer says how many there are ({pattern}).")
        return int(m.group(1).replace(",", ""))

    truth = {
        "commands": said("COMMANDS", r"\*\*([\d,]+) commands\*\*"),
        "components": said("COMPONENTS", r"\*\*([\d,]+) components\*\*"),
    }
    start = (DOCS / "START_HERE.md").read_text(encoding="utf8")
    for what, n in truth.items():
        if f"{n:,} {what}" not in start:
            raise SystemExit(f"docs/START_HERE.md does not say {n:,} {what}; the reference chapter does.")


def main() -> None:
    version = json.loads((ROOT / "package.json").read_text(encoding="utf8"))["version"]
    bodies = {stem: page(stem) for stem in STEMS}
    counted(bodies)
    ids = set(re.findall(r'id="([^"]+)"', "".join(bodies.values())))
    for stem, body in bodies.items():
        for target in re.findall(r'href="#([^"]+)"', body):
            if target not in ids:
                raise SystemExit(f"docs/{stem}.md points to #{target}, which is nowhere in the manual.")
    cover = picture("images/window-plain.png")
    whole = f"""<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>NURBS Studio {version}: the manual</title>
<style>{fonts()}{STYLE}</style>
</head>
<body>
<nav aria-label="Contents">
<p class="name">NURBS Studio</p>
<p class="version">The manual, version {version}</p>
<div class="tools"><input id="find" type="search" placeholder="Search the manual" aria-label="Search the manual"><button id="theme" type="button" title="Light or dark">◐</button></div>
<ol id="found" aria-live="polite"></ol>
{contents(bodies)}
</nav>
<main>
<div class="cover"><h1>NURBS Studio</h1><p>The manual</p><p>Version {version}</p><img src="{cover}" alt=""></div>
{"".join(bodies[stem] for stem in STEMS)}
</main>
<script>{SCRIPT}</script>
</body>
</html>
"""
    out = ROOT / "public" / "manual.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(whole, encoding="utf8")
    print(f"{out.relative_to(ROOT)}: {len(whole) / 1e6:.1f} MB, {len(STEMS)} chapters")
    if "--html" in sys.argv:
        return
    BUILD.mkdir(exist_ok=True)
    pdf = BUILD / "NURBS-Studio-Manual.pdf"
    subprocess.run(["node", str(ROOT / "tools" / "print_manual.mjs"), str(out), str(pdf), version], check=True, cwd=ROOT)
    print(f"{pdf.relative_to(ROOT)}: {pdf.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()

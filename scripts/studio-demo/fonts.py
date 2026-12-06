# Static TTFs from the app's own variable fonts (the same files the site loads), so the
# animation's type matches the studio: Figtree at the weights the studio uses.
# Run with the job's fonttools venv:  <venv>/bin/python artifacts/lottie/fonts.py
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2"
OUT = Path(__file__).resolve().parent / "fonts"
OUT.mkdir(exist_ok=True)

for weight, name in [(400, "Regular"), (500, "Medium"), (600, "SemiBold"), (700, "Bold"), (800, "ExtraBold")]:
    font = TTFont(SRC)
    static = instantiateVariableFont(font, {"wght": weight})
    static.flavor = None  # plain TrueType, which opentype.js reads
    path = OUT / f"Figtree-{name}.ttf"
    static.save(path)
    print(path.name, path.stat().st_size)

# The display face (titles, headings): Bricolage Grotesque, bold and extra bold.
DISPLAY = ROOT / "node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2"
for weight, name in [(700, "Bold"), (800, "ExtraBold")]:
    static = instantiateVariableFont(TTFont(DISPLAY), {"wght": weight})
    static.flavor = None
    path = OUT / f"Bricolage-{name}.ttf"
    static.save(path)
    print(path.name, path.stat().st_size)

"""Cut the Song face for devices that have none of their own (iPhones), or only SimSun, which comes in one weight (Windows),
down to the characters Daughter's page shows (src/daughter/song.woff2).

    python scripts/daughter/song.py <NotoSerifTC[wght].ttf>

The face is Noto Serif TC, from github.com/google/fonts (ofl/notoseriftc), under the SIL Open Font License
(src/daughter/song-license.txt). Run this again when new labels bring a new character: e2e/daughter.spec.ts says which.
Needs fonttools and brotli.
"""

import json
import re
import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
from fontTools.varLib.instancer import instantiateVariableFont

HERE = Path(__file__).parents[2] / "src/daughter"
OUT = HERE / "song.woff2"
CHINESE = re.compile(r"[\u3001-\u303f\u3400-\u9fff\uff01-\uffe6]")
# The page is made for Songti, the Mac's, whose bold and black are lighter than Noto's and which stands lower on its line. So
# what is asked for as 400 to 900 is Noto's 400 to 670 (700 is its 560), as dark to within a hundredth.
BLACK = 670
LOWER = 55

shown = set()
for path in HERE.iterdir():
    # (search.ts lists the simplified forms that someone may type. None is shown.)
    if path.suffix in {".json", ".svelte", ".ts", ".css"} and path.name != "search.ts":
        text = path.read_text()
        shown |= set(CHINESE.findall(json.dumps(json.loads(text), ensure_ascii=False) if path.suffix == ".json" else text))

font = TTFont(sys.argv[1])
glyf, gvar, names = font["glyf"], font["gvar"], font.getBestCmap()


def contours(char, keep):
    """The contours of a character whose left and right edges `keep` accepts: their points, and how each moves with the weight."""
    name = names[ord(char)]
    points, ends, flags = glyf[name].getCoordinates(glyf)
    [moves] = gvar.variations[name]
    start = 0
    for end in ends:
        part = range(start, end + 1)
        start = end + 1
        if keep(min(points[i][0] for i in part), max(points[i][0] for i in part)):
            yield [(points[i], flags[i], moves.coordinates[i]) for i in part]


# The seal's 镜 is a simplified character, which a traditional face lacks. It is made of its own strokes: 钅 as in 镇, whose
# place in the font it takes, and 竟 as in 鏡.
if ord("镜") not in names:
    parts = [*contours("镇", lambda left, right: right < 445), *contours("鏡", lambda left, right: left > 330)]
    name = names.pop(ord("镇"))
    glyph, [moves] = glyf[name], gvar.variations[name]
    glyph.coordinates = GlyphCoordinates([point for part in parts for point, _, _ in part])
    glyph.flags = bytearray(flag for part in parts for _, flag, _ in part)
    glyph.numberOfContours = len(parts)
    glyph.endPtsOfContours = [sum(map(len, parts[: i + 1])) - 1 for i in range(len(parts))]
    moves.coordinates = [move for part in parts for _, _, move in part] + moves.coordinates[-4:]
    top = glyph.yMax + font["vmtx"][name][1]
    glyph.recalcBounds(glyf)
    font["hmtx"][name] = (font["hmtx"][name][0], glyph.xMin)
    font["vmtx"][name] = (font["vmtx"][name][0], top - glyph.yMax)
    for table in font["cmap"].tables:
        if table.isUnicode() and table.format != 14:
            table.cmap.pop(ord("镇"), None)
            table.cmap[ord("镜")] = name
    names[ord("镜")] = name

if lacking := sorted(char for char in shown if ord(char) not in names):
    sys.exit(f"the face has no {''.join(lacking)}")

options = Options(layout_features=["vert", "vrt2"], name_IDs=[0, 1, 2, 3, 4, 5, 6, 13, 14], hinting=False)
cutter = Subsetter(options)
cutter.populate(text="".join(shown))
cutter.subset(font)
instantiateVariableFont(font, {"wght": (400, 400, BLACK)}, inplace=True)
font["fvar"].axes[0].maxValue = 900
for name in font.getGlyphOrder():
    glyph = glyf[name]
    if glyph.numberOfContours > 0:
        glyph.coordinates.translate((0, -LOWER))
        glyph.recalcBounds(glyf)
for number in (1, 4):
    font["name"].setName("Daughter Song", number, 3, 1, 0x409)
font.flavor = "woff2"
font.save(OUT)
print(f"{len(shown)} characters, {OUT.stat().st_size / 1000:.0f} kB")

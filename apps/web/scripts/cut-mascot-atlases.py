#!/usr/bin/env python3
"""Losslessly crop mascot illustrations from the supplied transparent atlases."""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = ROOT / "public/brand/mascots"
ATLAS_ROOT = ASSET_ROOT / "atlas"
CUTOUT_ROOT = ASSET_ROOT / "cutouts"

# Прямоугольники обводят самостоятельные рисунки; раздельные детали одной
# иллюстрации объединены в общую рамку.
# Старые атласы имеют сетку с разным числом рисунков в строках.
ATLAS_01_ROWS = [
    (0, 177, [0, 187, 340, 486, 635, 780, 925, 1080, 1225, 1375, 1536]),
    (177, 318, [0, 180, 333, 478, 615, 780, 930, 1075, 1220, 1365, 1536]),
    (318, 470, [0, 270, 470, 670, 875, 1085, 1290, 1536]),
    (470, 610, [0, 212, 395, 578, 770, 950, 1150, 1330, 1536]),
    (610, 742, [0, 205, 385, 572, 750, 940, 1140, 1350, 1536]),
    (742, 876, [0, 170, 315, 450, 590, 745, 890, 1050, 1200, 1360, 1536]),
    (876, 1024, [0, 172, 320, 468, 610, 755, 905, 1050, 1190, 1350, 1536]),
]
ATLAS_02_ROWS = [
    (0, 249, [0, 395, 675, 915, 1190, 1536]),
    (249, 462, [0, 280, 475, 675, 860, 1070, 1280, 1536]),
    (462, 670, [0, 320, 600, 875, 1170, 1332, 1536]),
    (670, 880, [0, 330, 600, 910, 1190, 1334, 1536]),
    (880, 1024, [0, 155, 292, 400, 517, 625, 770, 900, 1033, 1130, 1253, 1367, 1536]),
]


def grid_entries(rows: list[tuple[int, int, list[int]]]) -> list[tuple[str, tuple[int, int, int, int]]]:
    """Сохраняем границы каждой сцены вместе с отдельными знаками над ней."""
    return [
        (f"scene-{row + 1:02}-{column + 1:02}", (edges[column], top, edges[column + 1], bottom))
        for row, (top, bottom, edges) in enumerate(rows)
        for column in range(len(edges) - 1)
    ]


ATLAS_03 = [
    ("lime-curious", (40, 35, 215, 203)),
    ("orange-curious", (260, 43, 417, 195)),
    ("lime-smile", (468, 35, 643, 203)),
    ("orange-smile", (693, 44, 852, 197)),
    ("lime-wave", (902, 12, 1084, 205)),
    ("orange-wave", (27, 210, 205, 405)),
    ("lime-laugh", (229, 205, 422, 404)),
    ("orange-laugh", (454, 205, 644, 403)),
    ("lime-sleep", (667, 225, 855, 390)),
    ("orange-sleep", (885, 225, 1084, 390)),
    ("lime-cool", (24, 435, 203, 596)),
    ("orange-cool", (235, 434, 412, 596)),
    ("lime-question", (444, 414, 612, 598)),
    ("orange-question", (640, 414, 809, 598)),
    ("friends-chat", (833, 404, 1103, 598)),
    ("lime-heart", (34, 627, 192, 771)),
    ("orange-heart", (244, 629, 399, 770)),
    ("lime-binoculars", (437, 610, 633, 781)),
    ("orange-magnifier", (657, 614, 855, 783)),
    ("lime-location", (879, 607, 1081, 777)),
    ("orange-calendar", (17, 796, 218, 942)),
    ("lime-ticket", (238, 800, 426, 942)),
    ("orange-megaphone", (442, 781, 662, 942)),
    ("lime-bell", (678, 792, 858, 940)),
    ("orange-mail", (884, 790, 1087, 943)),
    ("lime-headphones", (28, 940, 210, 1099)),
    ("orange-popcorn", (259, 960, 401, 1088)),
    ("lime-gamepad", (446, 960, 626, 1098)),
    ("orange-laptop", (660, 953, 852, 1096)),
    ("lime-palette", (888, 951, 1085, 1097)),
    ("orange-camera", (19, 1101, 204, 1248)),
    ("lime-clapperboard", (230, 1108, 415, 1248)),
    ("orange-backpack", (453, 1116, 621, 1238)),
    ("lime-trophy", (666, 1098, 859, 1248)),
    ("orange-trophy", (889, 1098, 1079, 1247)),
    ("lime-flag", (15, 1255, 192, 1398)),
    ("orange-flag", (227, 1272, 366, 1398)),
    ("lime-pause", (411, 1262, 588, 1398)),
    ("orange-pause", (619, 1259, 811, 1398)),
    ("friends-cheer", (846, 1248, 1100, 1401)),
]

ATLAS_04 = [
    ("friends-greeting", (14, 65, 317, 295)),
    ("friends-dance", (317, 87, 567, 285)),
    ("friends-hug", (584, 119, 811, 295)),
    ("friends-running", (823, 126, 1100, 287)),
    ("friends-celebrate", (20, 340, 292, 546)),
    ("friends-map", (295, 339, 535, 546)),
    ("friends-find-place", (536, 336, 825, 559)),
    ("friends-laptop", (835, 337, 1105, 559)),
    ("friends-music", (23, 615, 279, 814)),
    ("friends-dream", (280, 605, 542, 816)),
    ("friends-work", (562, 610, 819, 809)),
    ("friends-drinks", (835, 613, 1111, 814)),
    ("friends-movie", (8, 875, 270, 1069)),
    ("friends-photo", (272, 875, 536, 1070)),
    ("friends-city", (533, 862, 818, 1075)),
    ("friends-camp", (819, 862, 1111, 1064)),
    ("friends-travel", (15, 1129, 308, 1344)),
    ("friends-night", (311, 1131, 556, 1334)),
    ("friends-party", (558, 1131, 852, 1344)),
    ("friends-avatar", (864, 1132, 1098, 1363)),
]


def trim_with_transparent_padding(
    atlas: Image.Image, bounds: tuple[int, int, int, int], padding: int = 10
) -> Image.Image:
    """Keep original pixels and add transparent space around the complete crop."""
    crop = atlas.crop(bounds)
    padded = Image.new("RGBA", (crop.width + padding * 2, crop.height + padding * 2))
    padded.paste(crop, (padding, padding))
    return padded


def cut_atlas(source: Path, number: str, entries: list[tuple[str, tuple[int, int, int, int]]]) -> list[dict[str, object]]:
    image = Image.open(source).convert("RGBA")
    output_dir = CUTOUT_ROOT / f"atlas-{number}"
    output_dir.mkdir(parents=True, exist_ok=True)
    results = []
    for name, bounds in entries:
        sprite = trim_with_transparent_padding(image, bounds)
        filename = f"{name}.png"
        sprite.save(output_dir / filename, format="PNG", optimize=True)
        results.append({"name": name, "src": f"/brand/mascots/cutouts/atlas-{number}/{filename}", "width": sprite.width, "height": sprite.height})
    return results


def main() -> None:
    entries_by_atlas = {
        "01": grid_entries(ATLAS_01_ROWS),
        "02": grid_entries(ATLAS_02_ROWS),
        "03": ATLAS_03,
        "04": ATLAS_04,
    }
    atlas_sources = []
    for number, entries in entries_by_atlas.items():
        original = ATLAS_ROOT / f"mascots-atlas-{number}.png"
        with Image.open(original) as image:
            width, height = image.size
        atlas_sources.append({
            "id": number,
            "source": f"/brand/mascots/atlas/mascots-atlas-{number}.png",
            "sourceSize": [width, height],
            "sprites": cut_atlas(original, number, entries),
        })
    manifest = {"preservedOriginals": True, "atlases": atlas_sources}
    (CUTOUT_ROOT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    print(f"Saved {sum(len(atlas['sprites']) for atlas in atlas_sources)} lossless mascot crops from {len(atlas_sources)} source atlases")


if __name__ == "__main__":
    main()

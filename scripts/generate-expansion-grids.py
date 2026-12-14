#!/usr/bin/env python3
"""Generate walkable grids + coarse void walls for Fracture/Pearl/Split.

Reads the user-supplied 1024x1024 transparent PNGs in public/assets/maps/
(read-only) and writes src/data/maps/expansionGrids.ts in the same format
as officialGrids.ts (resolution 250 over a 1000 coordinate space,
floorBitsBase64 packed LSB-first, void walls via the wall() helper).

Pixel rule (calibrated against the 8 existing maps in officialGrids.ts,
>=99% cell agreement): a pixel is walkable floor iff alpha >= 128 and it
is not near-white (all channels >= 240). That keeps every opaque floor
colour -- the main grey, raised/shadow greys and the yellow-brown site
floors -- while transparent wall exteriors/interiors and the thin white
wall-edge strokes stay unwalkable. Fracture's suspended zipline ropes are
white strokes over transparent void, so they stay unwalkable too.

Cells are the INTER_AREA majority of their 1024/250 pixel block
(threshold 0.5): a 1-2px white door/edge line inside a wider corridor
does not sever the opening. Tiny isolated specks (< 8 cells, e.g. rope
anti-aliasing remnants) are dropped so each grid is a single component.

Void walls are greedy largest-rectangle extractions (24 per map, cells
1..248 -> coords 4..996) of the non-walkable cells, matching the old
maps' non-overlapping, area-descending rectangles.

Run from the repo root:  python scripts/generate-expansion-grids.py
"""

from __future__ import annotations

import base64
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
MAPS_DIR = ROOT / "public" / "assets" / "maps"
OUT_PATH = ROOT / "src" / "data" / "maps" / "expansionGrids.ts"

RES = 250  # grid resolution over coordinateSpace 1000 (cell = 4 units)
CELL = 1000 // RES
ALPHA_MIN = 128
WHITE_MIN = 240
CELL_THRESHOLD = 0.5
MIN_COMPONENT_CELLS = 8
MAX_VOID_RECTS = 24

# (file stem, TS prefix) in export order
MAPS = [("fracture", "FRACTURE"), ("pearl", "PEARL"), ("split", "SPLIT")]


def build_grid(png_path: Path) -> tuple[np.ndarray, dict]:
    img = cv2.imread(str(png_path), cv2.IMREAD_UNCHANGED)
    if img is None or img.ndim != 3 or img.shape[2] != 4:
        raise SystemExit(f"expected 4-channel PNG, got {png_path} shape={None if img is None else img.shape}")
    b, g, r, a = cv2.split(img)
    opaque = a >= ALPHA_MIN
    white = opaque & (r >= WHITE_MIN) & (g >= WHITE_MIN) & (b >= WHITE_MIN)
    floor_px = opaque & ~white

    frac = cv2.resize(floor_px.astype(np.float32), (RES, RES), interpolation=cv2.INTER_AREA)
    grid = (frac >= CELL_THRESHOLD).astype(np.uint8)

    n, labels, stats, _ = cv2.connectedComponentsWithStats(grid, connectivity=4)
    comps_before = n - 1
    areas = stats[1:, cv2.CC_STAT_AREA]
    keep = [i + 1 for i, area in enumerate(areas) if area >= MIN_COMPONENT_CELLS]
    cleaned = np.isin(labels, keep).astype(np.uint8) if keep else grid
    # Guarantee a single component, as in every officialGrids.ts grid.
    n2, labels2, stats2, _ = cv2.connectedComponentsWithStats(cleaned, connectivity=4)
    if n2 - 1 > 1:
        largest = 1 + int(np.argmax(stats2[1:, cv2.CC_STAT_AREA]))
        cleaned = (labels2 == largest).astype(np.uint8)
    removed = int(grid.sum() - cleaned.sum())
    assert cleaned.sum() > 0, f"{png_path.name}: empty grid"
    info = {
        "components_before": comps_before,
        "cells_removed_as_specks": removed,
        "coverage": float(cleaned.mean()),
        "cells": int(cleaned.sum()),
    }
    return cleaned, info


def pack_bits(grid: np.ndarray) -> str:
    # LSB-first per src/engine/Navigation.ts: data[i] = (byte[i>>3] >> (i&7)) & 1
    packed = np.packbits(grid.reshape(-1), bitorder="little")
    return base64.b64encode(packed.tobytes()).decode("ascii")


def largest_void_rectangle(void: np.ndarray) -> tuple[int, int, int, int, int]:
    """Largest all-void rectangle as (area, x0, y0, x1, y1), ends exclusive."""
    height, width = void.shape
    heights = np.zeros(width, dtype=int)
    best = (0, 0, 0, 0, 0)
    for y in range(height):
        heights = np.where(void[y], heights + 1, 0)
        stack: list[tuple[int, int]] = []  # (x index, height)
        for x in range(width + 1):
            cur = int(heights[x]) if x < width else 0
            while stack and stack[-1][1] > cur:
                h = stack.pop()[1]
                left = stack[-1][0] + 1 if stack else 0
                area = h * (x - left)
                if area > best[0]:
                    best = (area, left, y - h + 1, x, y + 1)
            stack.append((x, cur))
    return best


def void_wall_rects(grid: np.ndarray) -> tuple[list[tuple[int, int, int, int]], float]:
    # Cells 1..248 inclusive -> coords 4..996, matching officialGrids.ts insets.
    void = np.zeros((RES, RES), dtype=bool)
    void[1 : RES - 1, 1 : RES - 1] = grid[1 : RES - 1, 1 : RES - 1] == 0
    total = int(void.sum())
    work = void.copy()
    rects: list[tuple[int, int, int, int]] = []
    for _ in range(MAX_VOID_RECTS):
        area, x0, y0, x1, y1 = largest_void_rectangle(work)
        if area == 0:
            break
        rects.append((x0 * CELL, y0 * CELL, x1 * CELL, y1 * CELL))
        work[y0:y1, x0:x1] = False
    covered = float((void & ~work).sum() / total) if total else 1.0
    return rects, covered


def main() -> None:
    sections: list[str] = []
    for stem, prefix in MAPS:
        grid, info = build_grid(MAPS_DIR / f"{stem}.png")
        rects, void_cov = void_wall_rects(grid)
        n, _, _, _ = cv2.connectedComponentsWithStats(grid, connectivity=4)
        print(
            f"{stem}: coverage={info['coverage']:.4f} cells={info['cells']} "
            f"components_before={info['components_before']} "
            f"speck_cells_removed={info['cells_removed_as_specks']} "
            f"components_after={n - 1} void_rects={len(rects)} void_coverage={void_cov:.3f}"
        )
        wall_lines = "\n".join(
            f"  wall('{stem}-void-{i}', 'Structure {i + 1}', '官方墙体结构 {i + 1}', {x1}, {y1}, {x2}, {y2}),"
            for i, (x1, y1, x2, y2) in enumerate(rects)
        )
        sections.append(
            f"export const {prefix}_WALKABLE_GRID: MapWalkableGrid = {{\n"
            f"  resolution: {RES},\n"
            f"  floorBitsBase64: '{pack_bits(grid)}',\n"
            f"}};\n\n"
            f"export const {prefix}_VOID_WALLS: CollisionPolygon[] = [\n"
            f"{wall_lines}\n"
            f"];"
        )

    content = (
        "// AUTO-GENERATED by scripts/generate-expansion-grids.py — do not hand-edit.\n"
        "import type { CollisionPolygon, MapWalkableGrid } from '../../types';\n"
        "import { wall } from './helpers';\n\n"
        + "\n\n".join(sections)
        + "\n"
    )
    OUT_PATH.write_text(content, encoding="utf-8")
    print(f"wrote {OUT_PATH.relative_to(ROOT)}")


if __name__ == "__main__":
    main()

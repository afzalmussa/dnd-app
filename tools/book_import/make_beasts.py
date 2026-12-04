"""Copies the Beast stat blocks out of the Monster Manual data into data-pack/beasts/beasts.json.

The players' build leaves out every monster file but this one (companions and Wild Shape need beasts).
Run after `import_books.py --book mm` (which calls it), or on its own.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def beasts(monsters: list[dict]) -> list[dict]:
    kinds = (m.get("creatureType") or "" for m in monsters)
    return [m for m, kind in zip(monsters, kinds) if kind == "Beast" or kind.startswith("Beast (")]


def make_beasts(root: Path = ROOT) -> None:
    found = beasts(json.loads((root / "data-pack" / "mm" / "monsters.json").read_text(encoding="utf-8")))
    out = root / "data-pack" / "beasts"
    out.mkdir(parents=True, exist_ok=True)
    (out / "beasts.json").write_text(json.dumps(found, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"Beasts: {len(found)}")


if __name__ == "__main__":
    make_beasts()

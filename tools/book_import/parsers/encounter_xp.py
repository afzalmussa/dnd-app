"""Encounter difficulty numbers from the 2014 DMG: XP thresholds, multipliers, party-size edges."""
import re

from parsers.tables import fix_number

BANDS = ["Easy", "Medium", "Hard", "Deadly"]
ROW = re.compile(r"^([\dlI](?:\s?[\dlIO])?)\s?(?:st|nd|rd|th)\s+(.+)$")
# "3-6 x 2", "1 5 or more x 4"; the scan splits digits ("1 1-14", "1 . 5") and prints two columns per line.
PAIR = re.compile(r"((?:[\dlI] ?)+?(?:\s*[-–]\s*[\dlI]+|\s*or more)?)\s*[x×]\s*(\d(?: ?\. ?\d)?)\s*")


def _cells(text, page, log):
    """The numbers of one threshold row, or None if the text holds anything else."""
    groups = []
    for t in text.split():
        last = groups[-1] if groups else None
        digits = "".join(last or [])
        # A lone "1" or a broken thousands group is part of the same number ("1 50", "1 ,1 00").
        if last and (digits in ("1", "l", "I") or t.startswith(",") or digits.endswith(",")
                     or ("," in digits and len(digits.split(",")[-1]) < 3)):
            last.append(t)
        else:
            groups.append([t])
    found = []
    cells = []
    for parts in groups:
        joined = "".join(parts).replace(",", "")
        n = fix_number(joined, page, found)
        if n is None or not n.isdigit():
            return None
        if len(parts) > 1:
            found.append({"page": page, "rule": "table-split-digit", "before": " ".join(parts), "after": n})
        cells.append(int(n))
    if len(cells) != len(BANDS):
        return None
    log.extend(found)
    return cells


def parse_encounter_xp(lines, page, log):
    levels = [[] for _ in range(20)]
    multipliers = {}
    for line in (l.strip() for l in lines):
        row = ROW.match(line)
        if row:
            found = []
            level = fix_number(row.group(1).replace(" ", ""), page, found)
            cells = _cells(row.group(2), page, log) if level and 1 <= int(level) <= 20 else None
            if cells and not levels[int(level) - 1]:
                levels[int(level) - 1] = cells
                log.extend(found)
        elif re.fullmatch(f"(?:{PAIR.pattern})+", line):
            for count, x in PAIR.findall(line):
                low = fix_number(re.split(r"[-–]|or", count)[0].replace(" ", ""), page, log)
                x = float(x.replace(" ", ""))
                multipliers[int(low)] = int(x) if x.is_integer() else x
    prose = " ".join(lines)
    above = re.search(r"multiplier\s+of\s+(\d+(?:\.\d+)?)\s+for\s+groups", prose)
    below = re.search(r"multiplier\s+of\s+(\d+(?:\.\d+)?)\s+for\s+a\s+single", prose)
    edges = None
    if above and below:
        edges = {k: int(v) if v.is_integer() else v
                 for k, v in (("below", float(below.group(1))), ("above", float(above.group(1))))}
    return {"ruleset": "2014", "bands": list(BANDS), "levels": levels,
            "multipliers": [{"minMonsters": n, "x": x} for n, x in sorted(multipliers.items())],
            "partyEdges": edges, "source": {"book": "dmg", "page": page, "flags": []}}


def validate_encounter_xp(data):
    problems = []
    previous = None
    for level, cells in enumerate(data["levels"], 1):
        if len(cells) != len(BANDS):
            problems.append(f"level {level}: no threshold row read")
            continue
        if any(b <= a for a, b in zip(cells, cells[1:])):
            problems.append(f"level {level}: thresholds {cells} do not rise from {BANDS[0]} to {BANDS[-1]}")
        if previous and any(now < before for now, before in zip(cells, previous)):
            problems.append(f"level {level}: thresholds {cells} are lower than the level before")
        previous = cells
    if len(data["levels"]) != 20:
        problems.append(f"{len(data['levels'])} levels, expected 20")
    rows = data["multipliers"]
    if len(rows) != 6:
        problems.append(f"{len(rows)} multiplier rows read, expected 6")
    if any(b["x"] <= a["x"] for a, b in zip(rows, rows[1:])):
        problems.append("multipliers do not rise with the number of monsters")
    edges = data["partyEdges"]
    if not edges:
        problems.append("party size: the two extra multipliers were not found")
    elif rows and not (edges["below"] < rows[0]["x"] and edges["above"] > rows[-1]["x"]):
        problems.append("party size: the extra multipliers are not beyond the ends of the multiplier table")
    return problems

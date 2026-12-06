"""Made-up lines and numbers, not the book's."""
from parsers.encounter_xp import parse_encounter_xp, validate_encounter_xp

ORDINALS = ["1st", "2nd", "3rd"] + [f"{n}th" for n in range(4, 21)]
ROWS = [f"{o} {10 * n} {20 * n} {30 * n} {40 * n}" for n, o in enumerate(ORDINALS, 1)]
MULTIPLIERS = ["1 x1", "2 x1.5", "3-6 x2", "7-10 x2.5", "11-14 x3", "15 or more x4"]
EDGES = ["Use a multiplier of 5 for groups of many. Use a multiplier of", "0.5 for a single monster."]


def parse(rows=ROWS, multipliers=MULTIPLIERS, edges=EDGES, log=None):
    return parse_encounter_xp(["Some prose.", *rows, *multipliers, *edges], 7, [] if log is None else log)


def test_whole_table():
    data = parse()
    assert data["ruleset"] == "2014"
    assert data["bands"] == ["Easy", "Medium", "Hard", "Deadly"]
    assert len(data["levels"]) == 20
    assert data["levels"][0] == [10, 20, 30, 40]
    assert data["levels"][19] == [200, 400, 600, 800]
    assert [m["minMonsters"] for m in data["multipliers"]] == [1, 2, 3, 7, 11, 15]
    assert [m["x"] for m in data["multipliers"]] == [1, 1.5, 2, 2.5, 3, 4]
    assert data["partyEdges"] == {"below": 0.5, "above": 5}
    assert data["source"] == {"book": "dmg", "page": 7, "flags": []}
    assert validate_encounter_xp(data) == []


def test_scan_slips_are_repaired_and_logged():
    log = []
    rows = ["1 st 1 50 1 ,400 1 , 700 2, 500", "l0th l0 20 30 40", "l lth 1 ,1 00 1 2,200 3,300 4,400"]
    levels = parse(rows=rows, log=log)["levels"]
    assert levels[0] == [150, 1400, 1700, 2500]
    assert levels[9] == [10, 20, 30, 40]
    assert levels[10] == [1100, 12200, 3300, 4400]
    assert {"page": 7, "rule": "table-split-digit", "before": "1 50", "after": "150"} in log
    assert {"page": 7, "rule": "table-split-digit", "before": "1 ,400", "after": "1400"} in log
    assert {"page": 7, "rule": "table-digit", "before": "l0", "after": "10"} in log


def test_two_column_multiplier_lines():
    lines = ["1 x 1 7-10 x 2.5", "2 x 1 . 5 1 1-14 x 3", "3-6 x 2 1 5 or more x 4"]
    data = parse(multipliers=lines)
    assert data["multipliers"] == parse()["multipliers"]


def test_validator_reports_problems():
    assert any("level 5" in p for p in validate_encounter_xp(parse(rows=ROWS[:4] + ROWS[5:])))
    flat = ROWS[:2] + ["3rd 30 60 60 120"] + ROWS[3:]
    assert any("level 3" in p and "rise" in p for p in validate_encounter_xp(parse(rows=flat)))
    lower = ROWS[:2] + ["3rd 15 60 90 120"] + ROWS[3:]
    assert any("level 3" in p and "lower" in p for p in validate_encounter_xp(parse(rows=lower)))
    falling = MULTIPLIERS[:2] + ["3-6 x1"] + MULTIPLIERS[3:]
    assert any("multiplier" in p for p in validate_encounter_xp(parse(multipliers=falling)))
    assert any("multiplier" in p for p in validate_encounter_xp(parse(multipliers=MULTIPLIERS[1:])))
    assert any("party" in p for p in validate_encounter_xp(parse(edges=[])))

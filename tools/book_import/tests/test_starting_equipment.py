"""Starting equipment text: scan slips in the gold, and a block whose next heading is an unreadable image."""
import ocr
from parsers.backgrounds import parse_backgrounds, parse_text_backgrounds
from parsers.classes import fix_equipment


def test_letters_read_for_digits_and_stray_marks():
    fixes = []
    assert fix_equipment("(A) Robe, ll GP; or (B)lSOGP", 1, fixes) == "(A) Robe, 11 GP; or (B) 150 GP"
    assert fix_equipment("or (B) SO GP", 1, fixes) == "or (B) 50 GP"
    assert fix_equipment("Druidic 1 Focus (twig), 1 1 Explorer's Pack, and 7 GP", 1, fixes) == "Druidic Focus (twig), Explorer's Pack, and 7 GP"
    assert fix_equipment("Choose A or 8; (A) 2 Daggers, 8 GP", 1, fixes) == "Choose A or B: (A) 2 Daggers, 8 GP"
    assert len(fixes) >= 3


def test_equipment_keeps_its_last_line_before_the_next_background(monkeypatch):
    block = "Ability Scores: Strength, Wisdom, Charisma\nEquipment: Choose A or B: (A) Rope,\nTent, 3 GP; or (B) 50 GP\n"
    monkeypatch.setattr(ocr, "read_cache", lambda *a: {"text": "TESTER\n" + block + block})
    entries, _ = parse_backgrounds(None, "phb24", "2024", 1, 1, [])
    assert entries[0]["equipment"] == "Choose A or B: (A) Rope, Tent, 3 GP; or (B) 50 GP"


def test_older_style_equipment_loses_a_heading_split_across_lines(monkeypatch):
    text = "TESTER\nEquipment: A set of comBUILD-\nING mon clothes, and a pouch containing 10 gp\n"
    monkeypatch.setattr(ocr, "read_cache", lambda *a: {"text": text})
    entries, _ = parse_text_backgrounds(None, "bgg", "2014", 1, 1, ["TESTER"], [])
    assert entries[0]["equipment"] == "A set of common clothes, and a pouch containing 10 gp"

import json
import pathlib
import sys
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))
from parsers.conditions import parse_conditions

NAMES = json.loads((pathlib.Path(__file__).parents[3] / "app/src/shared/coreRules.json").read_text(encoding="utf-8"))["conditions"]

LINES = [
    "This rule can leave you with the",
    "Poisoned condition.",
    "INC A PACITATED [CONDITION]",
    "While you have the Incapacitated condition, you",
    "experience the following effects.",
    "Inactive. You can't take any action, Bonus Action,",
    "or Reaction.",
    "Speechless. You can't speak.",
    ";:,. --- --·-- -··--·-·--------,----.,.....-",
    "INDIFFERENT [ATTITUDE]",
    "An Indifferent creature has no desire to help.",
    "POISONED [CON DITION]",
    "While you have the Poisoned condition, you experi\xad",
    "ence the following effect.",
    "Ability Checks and Attacks Affected. You have",
    "Disadvantage.",
    "Speed 0. Your Speed is O and can't increase.",
    "D20 Tests Affected. When you make a D2O Test,",
    "the roll is reduced.",
    ",-",
    "37~ APPE NDIX C I RULES GLOSSARY",
    "Page furniture below the heading is not condition text.",
]


def test_headings_split_by_the_scan_are_found_and_named_from_the_core_rules():
    found = parse_conditions(LINES, NAMES)
    assert [(c["id"], c["name"]) for c in found] == [("condition.incapacitated", "Incapacitated"), ("condition.poisoned", "Poisoned")]


def test_text_stops_at_the_next_capitals_heading_with_one_effect_per_line():
    incapacitated, poisoned = parse_conditions(LINES, NAMES)
    assert incapacitated["text"] == ("While you have the Incapacitated condition, you experience the following effects.\n"
                                     "Inactive. You can't take any action, Bonus Action, or Reaction.\n"
                                     "Speechless. You can't speak.")
    assert poisoned["text"] == ("While you have the Poisoned condition, you experience the following effect.\n"
                                "Ability Checks and Attacks Affected. You have Disadvantage.\n"
                                "Speed 0. Your Speed is 0 and can't increase.\n"
                                "D20 Tests Affected. When you make a D20 Test, the roll is reduced.")

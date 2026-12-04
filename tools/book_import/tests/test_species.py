"""Species traits and choices in the real import. Skipped when the data pack is missing."""
import json
import pathlib
import re

import pytest

from parsers.origins import add_species_choices

PACK = pathlib.Path(__file__).parents[3] / "data-pack" / "phb24"
needs_pack = pytest.mark.skipif(not PACK.exists(), reason="data-pack/phb24 not imported")

TRAITS = {
    "Aasimar": "Celestial Resistance, Darkvision, Healing Hands, Light Bearer, Celestial Revelation",
    "Dragonborn": "Draconic Ancestry, Breath Weapon, Damage Resistance, Darkvision, Draconic Flight",
    "Dwarf": "Darkvision, Dwarven Resilience, Dwarven Toughness, Stonecunning",
    "Elf": "Darkvision, Elven Lineage, Fey Ancestry, Keen Senses, Trance",
    "Gnome": "Darkvision, Gnomish Cunning, Gnomish Lineage",
    "Goliath": "Giant Ancestry, Large Form, Powerful Build",
    "Halfling": "Brave, Halfling Nimbleness, Luck, Naturally Stealthy",
    "Human": "Resourceful, Skillful, Versatile",
    "Orc": "Adrenaline Rush, Darkvision, Relentless Endurance",
    "Tiefling": "Darkvision, Fiendish Legacy, Otherworldly Presence",
}
# The last words of each species' last trait: anything after them is bleed.
ENDINGS = {
    "Aasimar": "until the end of your next turn.", "Dragonborn": "until you finish a Long Rest.",
    "Dwarf": "when you finish a Long Rest.", "Elf": "you retain consciousness.", "Gnome": "as a Utilize action.",
    "Goliath": "determining your carrying capacity.", "Halfling": "at least one size larger than you.",
    "Human": "Skilled is recommended.", "Orc": "until you finish a Long Rest.", "Tiefling": "your Fiendish Legacy trait.",
}


def read(name):
    return json.loads((PACK / f"{name}.json").read_text(encoding="utf-8"))


def species():
    return {s["name"]: s for s in read("species")}


def options(name):
    (choice,) = species()[name]["choices"]
    return {o["name"]: o for o in choice["options"]}


def spells(option):
    return [(s["level"], s["name"]) for s in option.get("spells", [])]


@needs_pack
def test_traits_are_the_printed_ones():
    found = species()
    assert {n: ", ".join(t["name"] for t in s["traits"]) for n, s in found.items()} == TRAITS
    assert {n: s["traits"][-1]["text"][-len(ENDINGS[n]):] for n, s in found.items()} == ENDINGS


@needs_pack
def test_trait_text_is_clean():
    for s in species().values():
        for text in [t["text"] for t in s["traits"]] + [o["text"] for c in s["choices"] for o in c["options"]]:
            assert text
            assert not re.search(r"\b[A-Z]{2,}(\s+[A-Z]{2,})+\b", text), (s["name"], text)
            assert not re.search(r"[~{}\[\]|\\]|\bl?dl[O0]|\bd2O\b|levels? (\d and )?S\b", text), (s["name"], text)


@needs_pack
def test_scan_repairs_leave_good_words_alone():
    for name in ("Elf", "Gnome", "Goliath", "Tiefling"):
        text = " ".join(t["text"] for t in species()[name]["traits"])
        assert " supernatural " in text, name


@needs_pack
def test_trait_levels():
    levels = {t["name"]: t["level"] for s in species().values() for t in s["traits"] if t["level"] != 1}
    assert levels == {"Draconic Flight": 5, "Large Form": 5, "Celestial Revelation": 3}


@needs_pack
def test_choices_exist_only_where_the_book_has_them():
    assert {n: len(s["choices"]) for n, s in species().items() if s["choices"]} == {
        "Dragonborn": 1, "Elf": 1, "Gnome": 1, "Goliath": 1, "Tiefling": 1}
    for s in species().values():
        for c in s["choices"]:
            assert c["id"] and c["prompt"]
            assert len({o["id"] for o in c["options"]}) == len(c["options"])


@needs_pack
def test_dragonborn_ancestors():
    assert {n: o["resistance"] for n, o in options("Dragonborn").items()} == {
        "Black": "Acid", "Blue": "Lightning", "Brass": "Fire", "Bronze": "Lightning", "Copper": "Acid",
        "Gold": "Fire", "Green": "Poison", "Red": "Fire", "Silver": "Cold", "White": "Cold"}


@needs_pack
def test_elf_lineages():
    elf = options("Elf")
    assert list(elf) == ["Drow", "High Elf", "Wood Elf"]
    assert elf["Drow"]["darkvisionFeet"] == 120 and elf["Wood Elf"]["speedFeet"] == 35
    assert spells(elf["Drow"]) == [(1, "Dancing Lights"), (3, "Faerie Fire"), (5, "Darkness")]
    assert spells(elf["High Elf"]) == [(1, "Prestidigitation"), (3, "Detect Magic"), (5, "Misty Step")]
    assert spells(elf["Wood Elf"]) == [(1, "Druidcraft"), (3, "Longstrider"), (5, "Pass Without Trace")]


@needs_pack
def test_gnome_and_goliath_option_text_comes_from_the_book():
    gnome = options("Gnome")
    assert list(gnome) == ["Forest Gnome", "Rock Gnome"]
    assert spells(gnome["Forest Gnome"]) == [(1, "Minor Illusion"), (1, "Speak with Animals")]
    assert spells(gnome["Rock Gnome"]) == [(1, "Mending"), (1, "Prestidigitation")]
    assert gnome["Forest Gnome"]["text"].startswith("You know the Minor Illusion")
    assert gnome["Forest Gnome"]["text"].endswith("to cast the spell.")
    goliath = options("Goliath")
    assert [n.split("(")[1] for n in goliath] == ["Cloud Giant)", "Fire Giant)", "Frost Giant)", "Hill Giant)", "Stone Giant)", "Storm Giant)"]
    assert goliath["Cloud's Jaunt (Cloud Giant)"]["text"].endswith("space you can see.")
    assert goliath["Storm's Thunder (Storm Giant)"]["text"].endswith("damage to that creature.")


@needs_pack
def test_tiefling_legacies():
    tiefling = options("Tiefling")
    assert {n: (o["resistance"], spells(o)) for n, o in tiefling.items()} == {
        "Abyssal": ("Poison", [(1, "Poison Spray"), (3, "Ray of Sickness"), (5, "Hold Person")]),
        "Chthonic": ("Necrotic", [(1, "Chill Touch"), (3, "False Life"), (5, "Ray of Enfeeblement")]),
        "Infernal": ("Fire", [(1, "Fire Bolt"), (3, "Hellish Rebuke"), (5, "Darkness")])}


@needs_pack
def test_fixed_grants():
    abilities = ["int", "wis", "cha"]
    got = {n: (s.get("darkvisionFeet"), s["resistances"], [(x["level"], x["name"]) for x in s["spells"]], s["spellAbilityOptions"])
           for n, s in species().items()}
    assert got == {
        "Aasimar": (60, ["Necrotic", "Radiant"], [(1, "Light")], ["cha"]),
        "Dragonborn": (60, [], [], []),
        "Dwarf": (120, ["Poison"], [], []),
        "Elf": (60, [], [], abilities),
        "Gnome": (60, [], [], abilities),
        "Goliath": (None, [], [], []),
        "Halfling": (None, [], [], []),
        "Human": (None, [], [], []),
        "Orc": (120, [], [], []),
        "Tiefling": (60, [], [(1, "Thaumaturgy")], abilities)}


@needs_pack
def test_goliath_dash():
    assert "benefits" + chr(0x2014) + "a supernatural" in species()["Goliath"]["traits"][0]["text"]


@needs_pack
def test_every_option_spell_is_an_imported_spell():
    known = {s["name"] for s in read("spells")}
    listed = {x["name"] for s in species().values() for c in s["choices"] for o in c["options"] for x in o.get("spells", [])}
    listed |= {x["name"] for s in species().values() for x in s["spells"]}
    assert listed and listed <= known, listed - known


def test_table_entries_that_match_nothing_are_flagged():
    one = {"name": "Testfolk", "source": {"flags": []}, "traits": [{"name": "Kind", "text": "Pick one. Red. Hot."}]}
    problems = add_species_choices(
        [one],
        {"Testfolk": {"Kind": [{"name": "Red", "heading": True}, {"name": "Blue", "heading": True}], "Gone": []}, "Nobody": {}},
        {"Missing Trait": 3}, {"Noone": {}})
    flags = " | ".join(one["source"]["flags"])
    assert "Blue" in flags and "Gone" in flags and "Red" not in flags
    assert all(any(name in p for p in problems) for name in ("Nobody", "Missing Trait", "Noone"))
    assert one["resistances"] == [] and "heading" not in one["choices"][0]["options"][0]

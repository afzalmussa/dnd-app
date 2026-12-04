"""Names the character creator reads from the real import. Skipped when the data pack is missing."""
import json
import pathlib
import re

import pytest
from wordfreq import zipf_frequency

PACK = pathlib.Path(__file__).parents[3] / "data-pack" / "phb24"
pytestmark = pytest.mark.skipif(not PACK.exists(), reason="data-pack/phb24 not imported")

SPECIES = "Aasimar, Dragonborn, Dwarf, Elf, Gnome, Goliath, Halfling, Human, Orc, Tiefling"
BACKGROUNDS = "Acolyte, Artisan, Charlatan, Criminal, Entertainer, Farmer, Guard, Guide, Hermit, Merchant, Noble, Sage, Sailor, Scribe, Soldier, Wayfarer"
ORIGIN_FEATS = "Alert, Crafter, Healer, Lucky, Magic Initiate, Musician, Savage Attacker, Skilled, Tavern Brawler, Tough"
REPAIRED_FEATS = ["Keen Mind", "Shadow-Touched", "Sharpshooter", "Telekinetic", "Telepathic", "Boon of Energy Resistance",
                  "Boon of Irresistible Offense", "Boon of Skill"]
REPAIRED_ITEMS = {  # the id keeps the scanned spelling: existing inventories store it
    "item.carpent-er-s-tools.phb24": "Carpenter's Tools", "item.cartograph-er-s-tools.phb24": "Cartographer's Tools",
    "item.leatherworker-s-too-u.phb24": "Leatherworker's Tools", "item.mason-s-t-ol-s.phb24": "Mason's Tools",
    "item.weave-r-s-tools.phb24": "Weaver's Tools", "item.block-and-tack-le.phb24": "Block and Tackle",
    "item.bottle-glass.phb24": "Bottle, Glass", "item.calt-rops.phb24": "Caltrops",
    "item.diplomat-s-pack.phb24": "Diplomat's Pack", "item.spyglas-s.phb24": "Spyglass",
}
# Real words that wordfreq rates rare.
RARE_WORDS = {"greatclub", "handaxe", "shortbow", "greataxe", "greatsword", "shortsword", "waterskin", "cantrip",
              "skulker", "truesight", "caltrops", "glassblowers", "leatherworkers", "dungeoneers"}


def read(name):
    return json.loads((PACK / f"{name}.json").read_text(encoding="utf-8"))


def names(entries):
    return ", ".join(sorted(e["name"] for e in entries))


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def broken_words(name):
    if re.search(r"[^A-Za-z0-9 ',()-]|[a-z][A-Z]| '", name):
        return [name]
    out = []
    for word in re.findall(r"[A-Za-z]+", name.replace("'", "")):
        low = word.lower()
        if (len(word) < 3 and low not in ("of", "or", "on")) or (low not in RARE_WORDS and zipf_frequency(low, "en") < 1.5):
            out.append(word)
    return out


def test_species_background_and_origin_feat_names_and_ids():
    species, backgrounds, feats = read("species"), read("backgrounds"), read("feats")
    assert names(species) == SPECIES
    assert names(backgrounds) == BACKGROUNDS
    assert names([f for f in feats if f["category"] == "Origin"]) == ORIGIN_FEATS
    for e in species + backgrounds + feats:
        assert e["id"] == f"{e['kind']}.{slug(e['name'])}.phb24"
    for s in species:
        assert all(t["id"].split(".")[1] == slug(s["name"]) for t in s["traits"])
    ids = {f["id"] for f in feats}
    assert [b["name"] for b in backgrounds if b["originFeatId"] not in ids] == []


def test_feat_and_item_names_are_words():
    feats, items = read("feats"), read("items")
    assert {e["name"]: broken_words(e["name"]) for e in feats + items if broken_words(e["name"])} == {}
    assert set(REPAIRED_FEATS) <= {f["name"] for f in feats}
    by_id = {i["id"]: i["name"] for i in items}
    assert {k: by_id.get(k) for k in REPAIRED_ITEMS} == REPAIRED_ITEMS
    assert len(items) == 157


def test_level_1_class_features_are_whole():
    classes = {c["name"]: c for c in read("classes")}

    def level_1(name):
        c = classes[name]
        printed = c["progression"][0]["featuresPrinted"]
        assert printed == [f["name"] for f in c["features"] if f["level"] == 1]
        assert all(f["text"] for f in c["features"] if f["level"] == 1)
        return printed

    assert level_1("Druid") == ["Spellcasting", "Druidic", "Primal Order"]
    assert level_1("Warlock") == ["Eldritch Invocations", "Pact Magic"]
    assert classes["Druid"]["progression"][1]["featuresPrinted"] == ["Wild Shape", "Wild Companion"]
    assert not any(n.startswith("column@") for n in classes["Warlock"]["columnNames"])


def test_class_training_text_is_clean():
    for c in read("classes"):
        for value in c["armorTraining"] + c["toolProficiencies"]:
            assert not re.search(r"(^|\s)['‘’\"](\s|$)|\s{2}", value), value
            assert broken_words(" ".join(re.findall(r"[A-Za-z]{2,}", re.sub(r"\b(and|of|or|see)\b", "", value)))) == [], value


def test_spell_ids_unchanged():
    spells = read("spells")
    assert len(spells) == 391
    assert {"spell.fireball.phb24", "spell.hunter-s-mark.phb24"} <= {s["id"] for s in spells}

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
              "skulker", "truesight", "caltrops", "polearm", "glassblowers", "leatherworkers", "dungeoneers"}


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


# The Feat List table, PHB pages 198-199.
FEATS = {
    "Origin": ORIGIN_FEATS,
    "General": "Ability Score Improvement, Actor, Athlete, Charger, Chef, Crossbow Expert, Crusher, Defensive Duelist, Dual Wielder, "
               "Durable, Elemental Adept, Fey-Touched, Grappler, Great Weapon Master, Heavily Armored, Heavy Armor Master, "
               "Inspiring Leader, Keen Mind, Lightly Armored, Mage Slayer, Martial Weapon Training, Medium Armor Master, "
               "Moderately Armored, Mounted Combatant, Observant, Piercer, Poisoner, Polearm Master, Resilient, Ritual Caster, "
               "Sentinel, Shadow-Touched, Sharpshooter, Shield Master, Skill Expert, Skulker, Slasher, Speedy, Spell Sniper, "
               "Telekinetic, Telepathic, War Caster, Weapon Master",
    "Fighting Style": "Archery, Blind Fighting, Defense, Dueling, Great Weapon Fighting, Interception, Protection, "
                      "Thrown Weapon Fighting, Two-Weapon Fighting, Unarmed Fighting",
    "Epic Boon": "Boon of Combat Prowess, Boon of Dimensional Travel, Boon of Energy Resistance, Boon of Fate, Boon of Fortitude, "
                 "Boon of Irresistible Offense, Boon of Recovery, Boon of Skill, Boon of Speed, Boon of Spell Recall, "
                 "Boon of Truesight, Boon of the Night Spirit",
}


def test_every_printed_feat_is_its_own_entry():
    feats = read("feats")
    assert {c: names([f for f in feats if f["category"] == c]) for c in FEATS} == FEATS
    assert len(feats) == 75
    assert {f["name"] for f in feats if f["repeatable"]} == {"Ability Score Improvement", "Elemental Adept", "Magic Initiate", "Skilled"}
    for f in feats:
        assert f["id"] == f"feat.{slug(f['name'])}.phb24"
        assert f["text"], f["name"]
        assert not re.search(r"(Origin|General|Fighting Style|Epic Boon) Fea ?t\b|\(Pre\S*site", f["text"]), f["name"]
        if f["category"] == "Origin":
            assert f["prerequisite"] is None
            continue
        printed = f["prerequisite"]["printed"]
        expected = {"General": r"Level 4\+", "Epic Boon": r"Level 19\+", "Fighting Style": r"Fighting Style Feature$"}[f["category"]]
        assert re.match(expected, printed) and not re.search(r"[^A-Za-z0-9 +,;]", printed), (f["name"], printed)


def test_feat_prerequisites():
    by_name = {f["name"]: f["prerequisite"] for f in read("feats")}
    assert by_name["Athlete"] == {"printed": "Level 4+, Strength or Dexterity 13+", "level": 4,
                                  "abilities": {"str": 13, "dex": 13}, "anyAbility": True}
    assert by_name["Ritual Caster"]["abilities"] == {"int": 13, "wis": 13, "cha": 13}
    assert by_name["Actor"]["abilities"] == {"cha": 13} and "anyAbility" not in by_name["Actor"]
    assert by_name["War Caster"]["printed"] == "Level 4+, Spellcasting or Pact Magic Feature"
    assert by_name["Boon of Spell Recall"]["printed"] == "Level 19+, Spellcasting Feature"


def test_progression_names_match_feature_names():
    for c in read("classes"):
        for row in c["progression"]:
            printed = [n for n in row["featuresPrinted"] if n.lower() != "subclass feature"]
            assert printed == [f["name"] for f in c["features"] if f["level"] == row["level"]], (c["name"], row["level"])


def test_feat_text_keeps_its_numbers():
    by_name = {f["name"]: f["text"] for f in read("feats")}
    for name, text in by_name.items():
        assert not re.search(r"maximum of(?! (20|30)\b)", text), name
        assert not re.search(r"[~{}\<\[\]|·]|:;|\bl?dl[O0]|\btoO\b", text), name
    expected = {"Ritual Caster": ["additional level 1 spell", "prepared with this feature", "Quick Ritual", "increased by this feat. Whenever"],
                "Interception": ["by 1d10 plus"], "Boon of Recovery": ["ten d10s"], "Great Weapon Master": ["creature to 0 Hit"],
                "Chef": ["on hand. These", "being made", "eat one of those", "Temporary Hit Points equal"],
                "Medium Armor Master": ["score by 1, to"], "Moderately Armored": ["Ability Score Increase"],
                "Spell Sniper": ["your Intelligence"], "Inspiring Leader": ["ability you increased"],
                "Boon of Speed": ["Escape Artist", "Disengage action"], "Boon of Energy Resistance": ["Acid, Cold", "Psychic, Radiant"],
                "Boon of Truesight": ["30. Truesight."]}
    assert {n: [x for x in parts if x not in by_name[n]] for n, parts in expected.items() if any(x not in by_name[n] for x in parts)} == {}


def test_starting_equipment_reads_cleanly():
    texts = {c["name"]: c["startingEquipment"] for c in read("classes")}
    texts |= {b["name"]: b["equipment"] for b in read("backgrounds")}
    bad = {n: t for n, t in texts.items()
           if not re.fullmatch(r"Choose A(, B,)? or [BC]: \(A\) .+; or \([BC]\) \d+ GP", t) or re.search(r" 1 [A-Z1]", t)}
    assert bad == {}
    assert texts["Paladin"].endswith("(B) 150 GP") and texts["Druid"].endswith("(B) 50 GP")
    assert "11 GP" in texts["Monk"]

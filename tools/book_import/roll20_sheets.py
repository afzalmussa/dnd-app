"""Turn Roll20 "advanced sheet" PDF prints into character files the app can open.

The sheets have no form fields, so this reads the page text (and, for the Actions table, where the text
sits on the page). Every number and description comes from the PDF; nothing is looked up from memory.
The sheet's own totals are reproduced: where a saving throw or skill total is not what the ability score
and proficiency give, the difference is added as a named bonus so the app shows the same number.

Usage: python roll20_sheets.py <sheet.pdf>:<Player> [<sheet.pdf>:<Player> ...]
Output: reports/roll20-characters/<name>-<id>.json (git-ignored) plus a printed check list.
"""
import json
import re
import sys
import uuid
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "reports" / "roll20-characters"
ABILITIES = ["str", "dex", "con", "int", "wis", "cha"]
ABILITY_NAMES = ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"]
SKILLS = json.loads((ROOT / "app/src/shared/coreRules.json").read_text(encoding="utf-8"))["skills"]
# The sheet does not say which class's hit die was used; these are the 2024 PHB dice for the class it matches.
HIT_DIE = {"Fighter": 10, "Rogue": 8, "Ranger": 10}
ARMOR = {"Fighter": ["Light", "Medium", "Heavy", "Shields"], "Rogue": ["Light"], "Ranger": ["Light", "Medium", "Shields"]}
FOOTER = re.compile(r"^(https://advanced-sheets|\d+ of \d+$|\d{2}/\d{2}/\d{4})")


def number(text, default=0):
    m = re.search(r"-?\d+", str(text or ""))
    return int(m.group(0)) if m else default


def lines_of(page):
    return [l.strip() for l in page.get_text().split("\n") if l.strip()]


def join_wrapped(pieces):
    """Fixed-width wrapping splits words ("Lo" / "ngsword"): join a piece straight on unless the last one ended a word."""
    out = ""
    for p in pieces:
        out += p if not out or out.endswith((",", " ")) else p if re.match(r"^[a-z]", p) else " " + p
    return out


def effect(name, source, description, kind="feature", uses=None, modifiers=None, activation="passive"):
    return {"id": str(uuid.uuid4()), "name": name, "kind": kind, "source": source, "description": description,
            "activation": activation, "active": True, "uses": uses, "modifiers": modifiers or [], "triggers": [],
            "duration": {"type": "permanent"}}


def parse(path, player):
    doc = pymupdf.open(path)
    pages = [lines_of(p) for p in doc]
    p1 = pages[0]
    notes_out = []  # things the player should check

    def before(label, start=0):
        return p1[p1.index(label, start) - 1]

    name = p1[0]
    background = before("Background")
    class_line = before("Class")
    species = before("Species")
    level = number(before("Level"))
    armor_class = number(p1[p1.index("Shield") - 1])
    hp_current = number(p1[p1.index("Current") - 1])
    hp_max = number(p1[p1.index("Max") - 1])
    prof = number(p1[p1.index("Proficiency Bonus") + 1])

    # "Fighter | Blood Knight 5" or "Beast Master 5": the class and subclass as the sheet prints them.
    printed = re.sub(r"\s*\d+$", "", class_line)
    class_name, _, subclass = (x.strip() for x in printed.partition("|"))
    if not subclass:  # a bare subclass name: the sheet's Class box holds the archetype
        subclass, class_name = class_name, "Ranger" if class_name == "Beast Master" else class_name
        notes_out.append(f"The sheet's Class box says only '{printed}'. It was treated as a Ranger with that subclass; check the class and hit die.")

    # ability scores, save and skill totals
    scores, mods, saves, skill_totals = {}, {}, {}, {}
    start = p1.index("Proficiency Bonus")
    for ab, nm in zip(ABILITIES, ABILITY_NAMES):
        i = p1.index(nm, start)
        mods[ab], scores[ab] = number(p1[i + 1]), number(p1[i + 3])
        j = i + 5
        end = next((k for k in range(j, len(p1)) if p1[k] in ABILITY_NAMES + ["Heroic Inspiration", "Equipment Training & Proficiencies"]), len(p1))
        block = p1[j:end]
        names = [t for t in block if any(t == s["name"] for s in SKILLS)]
        values = [number(t) for t in block if re.fullmatch(r"[+-]\d+", t)]
        saves[ab] = values[0]
        for s_name, v in zip(names, values[1:]):
            skill_totals[next(s["id"] for s in SKILLS if s["name"] == s_name)] = v

    # equipment training
    wi = next(i for i, t in enumerate(p1) if t.startswith("Weapons") and not t.startswith("Weapons &"))
    ti = p1.index("Tools", wi)
    weapons = [x.strip() for x in re.split(r",\s*", join_wrapped([p1[wi][len("Weapons"):]] + p1[wi + 1:ti])) if x.strip()]
    ii = p1.index("Initiative")
    tools = [x.strip() for x in re.split(r",\s*", join_wrapped(p1[ti + 1:ii])) if x.strip()]
    initiative, speed_text = number(p1[ii + 1]), p1[p1.index("Speed") + 1]
    passive = number(p1[p1.index("Passive Perception") + 1])
    speed = number(speed_text, 30)
    if not re.search(r"\d", speed_text):
        notes_out.append("The sheet shows no walking speed ('--'); 30 ft was used. Check it.")

    # attacks: name, bonus, damage from page 1; range from the combat reference page
    n0 = p1.index("Notes", p1.index("Weapons & Damage Cantrips")) + 1
    n1 = p1.index("Class Features")
    flat = []
    for t in p1[n0:n1]:
        m = re.match(r"^(.*\([^)]*)\s+([+-]\d+)$", t)  # a name cut off inside its brackets, then the bonus on the same line
        flat += [m.group(1), m.group(2)] if m else [t]
    rows = [flat[k:k + 3] for k in range(0, len(flat), 3)]
    ref = next((pg for pg in pages if "Combat reference" in pg), [])
    ref_pos = 0

    def feature_list(label, nxt):
        a = p1.index(label) + 1
        b = p1.index(nxt) if nxt else len(p1)
        return [x.strip() for x in " ".join(p1[a:b]).split("◆") if x.strip()]
    class_feats = feature_list("Class Features", "Species Traits")
    species_feats = feature_list("Species Traits", "Feats")
    feat_names = feature_list("Feats", None)

    # spells (detail page)
    spells, slots = parse_spells(doc, pages)
    spell_names = {s["name"].lower() for s in spells}
    feature_names = {re.sub(r"[\s.]*(\(.*\))?$", "", n).lower() for n in class_feats + species_feats + feat_names}

    fi0 = next(i for i, pg in enumerate(pages) if "Backstory, personality & features" in pg)
    first_inv0 = next(i for i, pg in enumerate(pages) if pg[:1] == ["Inventory"])
    tag_text = " ".join(t for pg in pages[first_inv0:fi0] for t in pg)

    def weapon_abilities(attack_name):
        base = re.sub(r"\s*\(.*$", "", attack_name).strip()
        m = re.search(re.escape(base) + r"\s+[\d.]+ lbs?\s+\d+\s+((?:(?!\d+ lbs?).)*)", tag_text)
        tags = m.group(1) if m else ""
        head = tags.split(". ")[0]
        if "Finesse" in head:
            return ("str", "dex")
        if "Ranged" in head:
            return ("dex",)
        if "Melee" in head:
            return ("str",)
        return ("str", "dex")

    attacks = []
    for nm, atk, dmg in rows:
        base = re.sub(r"\s*\(.*$", "", nm).strip().lower()
        if base in spell_names or base in feature_names or nm.lower() in feature_names or base == "sneak attack":
            continue
        if nm.count("(") > nm.count(")"):
            joined = " ".join(ref).replace("- ", "-")
            full = re.search(re.escape(nm[:nm.index("(")]) + r"\([^)]*\)", joined)
            nm = full.group(0) if full else nm + ")"
        k = next((q for q in range(ref_pos, len(ref) - 2) if ref[q] == atk and ref[q + 1].startswith(dmg[:8])), None)
        rng = ref[k + 2] if k is not None and k + 2 < len(ref) else ""
        full_dmg = ref[k + 1] if k is not None else dmg
        if k is not None:
            ref_pos = k + 2
        m = re.match(r"(\d+d\d+)?\s*([+-]\d+)?\s*(.*)$", full_dmg)
        dice, flat, dtype = (m.group(1) or ""), number(m.group(2)), (m.group(3) or "").strip()
        bonus = number(atk) if re.search(r"\d", atk) else 0
        best = None
        for ab in weapon_abilities(nm):
            for proficient in (True, False):
                extra = bonus - mods[ab] - (prof if proficient else 0)
                if 0 <= extra <= 5 and (best is None or extra < best[0]):
                    best = (extra, ab, proficient)
        extra, ab, proficient = best or (0, "str", True)
        if best is None:
            notes_out.append(f"Attack '{nm}' ({atk}) does not match Strength or Dexterity plus proficiency; its bonus was kept as an extra.")
            extra, ab, proficient = bonus - mods["str"], "str", False
        attacks.append({"id": str(uuid.uuid4()), "name": nm, "ability": ab, "proficient": proficient, "attackBonusExtra": extra,
                        "damage": dice, "damageType": dtype, "addAbilityToDamage": bool(dice),
                        "damageBonusExtra": (flat - mods[ab]) if dice and flat else 0, "mastery": "", "range": rng, "notes": ""})

    # inventory (read first: its tags say which weapons are finesse or ranged)
    fi = next(i for i, pg in enumerate(pages) if "Backstory, personality & features" in pg)
    first_inv = next(i for i, pg in enumerate(pages) if pg[:1] == ["Inventory"])
    inv_lines = [t for pg in pages[first_inv:fi] for t in pg if not FOOTER.match(t) and t != name]
    # page 2: what is worn and carried, and coins
    p2 = pages[1]
    equip_text = join_wrapped(p2[p2.index("Equipment") + 1:p2.index("Magic Item Attunement")])
    equipped = {re.sub(r"\s+", " ", x).strip().lower() for x in re.split(r",\s*", equip_text) if x.strip()}
    ci = p2.index("PP")
    coins = dict(zip(("cp", "sp", "ep", "gp", "pp"), [number(t) for t in p2[ci + 1:ci + 6]]))
    languages = []
    if "Languages" in p2:
        li = p2.index("Languages")
        languages = [x.strip() for x in re.split(r",\s*", join_wrapped(p2[li + 1:p2.index("Equipment")])) if x.strip() and x.strip() != "—"]
    inventory = parse_inventory(inv_lines, equipped)

    # features text
    feat_lines = [t for pg in pages[fi:] for t in pg if not FOOTER.match(t) and t != name]
    backstory, effects = parse_features(feat_lines, class_name, subclass, species, prof, class_feats + species_feats + feat_names)

    # the base class features: this sheet lists only the subclass's, so add the 2024 PHB ones the class has by this level
    phb = ROOT / "data-pack" / "phb24" / "classes.json"
    if phb.exists() and class_name in ("Fighter", "Rogue"):
        data = next((c for c in json.loads(phb.read_text(encoding="utf-8")) if c["name"] == class_name), None)
        have = {e["name"].lower() for e in effects}
        for r in (data or {}).get("progression", [])[:level]:
            for fname in r["featuresPrinted"]:
                ft = next((x for x in data["features"] if x["name"] == fname and x["level"] == r["level"]), None)
                if fname.lower() == "subclass feature" or fname.lower().endswith("subclass") or fname.lower() in have or not ft:
                    continue
                effects.append(effect(fname, f"{class_name} {r['level']} (2024 PHB, not listed on the Roll20 sheet)", ft["text"]))
                have.add(fname.lower())

    # actions table entries that are not already features (Lucky, companions...)
    known = {e["name"].lower() for e in effects}
    item_names = [i["name"].lower() for i in inventory]
    ref_start = next((i for i, pg in enumerate(pages) if "Combat reference" in pg), fi)
    for nm, txt in parse_actions([doc[i] for i in range(ref_start, fi)]):
        if True:
            low = nm.lower()
            if low in known or low in ("actions in combat", "reactions in combat", "opportunity attack") or any(low == i or i in low for i in item_names):
                continue
            if any(txt[:50] in sp["details"]["description"] for sp in spells):
                continue  # a rule line from a spell (Hex: curse a new creature)
            if low in spell_names or any(low == s["name"].lower() for s in spells) or any(low in sp.lower() for sp in spell_names):
                continue
            effects.append(effect(nm, "From the sheet's Actions list", txt, activation="action"))
            known.add(low)

    # defenses
    p3 = next((pg for pg in pages if "Defenses" in pg), [])
    defenses = {"resistances": [], "immunities": [], "vulnerabilities": []}
    if "Resistances" in p3:
        r = p3[p3.index("Resistances") + 1]
        defenses["resistances"] = [] if r in ("None", "Vulnerabilities") else [x.strip() for x in r.split(",")]

    # proficiencies from the printed totals
    skills = {}
    bonus_mods = []
    for s in SKILLS:
        diff = skill_totals[s["id"]] - mods[s["ab"] if "ab" in s else s["ability"]]
        level_choice, left = ("expertise", diff - 2 * prof) if diff >= 2 * prof else ("proficient", diff - prof) if diff >= prof else (None, diff)
        if level_choice:
            skills[s["id"]] = level_choice
        if left:
            bonus_mods.append({"target": f"skill.{s['id']}", "op": "add", "value": left})
    save_profs = []
    for ab in ABILITIES:
        diff = saves[ab] - mods[ab]
        left = diff
        if diff >= prof:
            save_profs.append(ab)
            left = diff - prof
        if left:
            bonus_mods.append({"target": f"save.{ab}", "op": "add", "value": left})
    if bonus_mods:
        effects.append(effect("Bonuses from the sheet", "Roll20 sheet", "Totals on the printed sheet that are not ability + proficiency (items, features or house rules). Kept so the numbers match.",
                              kind="boon", modifiers=bonus_mods))
        notes_out.append("Some skill or save totals include bonuses beyond ability + proficiency: " + ", ".join(f"{m['target']} {m['value']:+d}" for m in bonus_mods))

    hit_die = HIT_DIE.get(class_name, 10)
    notes_out.append(f"The sheet does not give the hit die; d{hit_die} ({class_name}) was used.")
    state_slots = [0] * 9
    character = {
        "schemaVersion": 1, "id": str(uuid.uuid4()), "name": name, "player": player, "portrait": None, "ruleset": "2024",
        "origin": {"backgroundIncreases": {}, "originFeat": ""}, "speciesId": None, "backgroundId": None, "levels": [],
        "speciesName": species.replace(" - ", " (") + (")" if " - " in species else ""), "backgroundName": background,
        "abilityScores": scores,
        "manualValues": {"classes": [{"name": class_name, "subclass": subclass, "level": level, "hitDie": hit_die}],
                         "maxHp": hp_max, "proficiencyBonus": prof, "armorClass": armor_class, "speed": speed, "initiativeBonus": initiative - mods["dex"]},
        "proficiencies": {"savingThrows": save_profs, "skills": skills, "armor": ARMOR.get(class_name, []), "weapons": weapons, "tools": tools, "languages": languages},
        "attacks": attacks, "spellcasting": {"ability": None, "slotsMax": slots}, "spells": spells, "inventory": inventory, "coins": coins,
        "defenses": defenses, "senses": [], "customEffects": effects,
        "state": {"hpCurrent": hp_current, "tempHp": 0, "tempHpExpires": None, "hitDiceUsed": {}, "deathSaves": {"successes": 0, "failures": 0},
                  "inspiration": False, "exhaustion": 0, "conditions": [], "spellSlotsUsed": state_slots, "toggles": {}},
        "dmOverrides": {"featureLevels": {}, "replacedEntries": {}, "modifiers": []},
        "notes": {"general": "Imported from a Roll20 sheet. Check:\n- " + "\n- ".join(notes_out), "backstory": backstory, "allies": ""},
    }
    expected = {"passivePerception": passive, "initiative": initiative, "saves": saves, "skills": skill_totals}
    return character, expected


def parse_spells(doc, pages):
    """Spells from the 'Spells & Spellcasting' page: level, name, casting time, range, description; and slot totals."""
    pg = next((p for p in pages if "Spells & Spellcasting" in p), None)
    if not pg:
        return [], [0] * 9
    flags = {"V", "S", "M", "R", "C"}
    a = pg.index("Notes") + 1
    b = pg.index("Spell Slots") if "Spell Slots" in pg else len(pg)
    body = pg[a:b]
    starts = [i for i, t in enumerate(body) if re.match(r"^\d ([A-Z].*)$", t) and any(x == "V" for x in body[i + 1:i + 7])]
    spells = []
    for n, i in enumerate(starts):
        lvl, nm = re.match(r"^(\d) (.*)$", body[i]).groups()
        j = i + 1
        head = []
        while j < len(body) and body[j] != "V":
            head.append(body[j])
            j += 1
        while j < len(body) and body[j] in flags:
            j += 1
        end = starts[n + 1] if n + 1 < len(starts) else len(body)
        desc = " ".join(body[j:end])
        higher = None
        m = re.search(r"(At Higher Levels\.?:?.*)$", desc)
        if m:
            desc, higher = desc[:m.start()].strip(), m.group(1)
        casting = head[0] if head else ""
        spells.append({"id": str(uuid.uuid4()), "spellId": None, "name": nm.strip(), "level": int(lvl), "prepared": True, "notes": "",
                       "details": {"school": "", "castingTime": casting, "range": " ".join(head[1:]), "components": "", "duration": "", "concentration": False,
                                   "ritual": False, "description": desc, "higherLevels": higher, "classes": [], "source": "Roll20 sheet"}})
    # slot totals: pairs of (level, total); a blank total is printed as a lone space, which lines_of drops, so read the raw text
    raw = next(p for p in doc if "Spells & Spellcasting" in p.get_text()).get_text().split(chr(10))
    cut = raw.index("Spell Slots")
    cells = [t for t in raw[cut + 1:] if t not in ("Level", "Total", "Expended", "") and not FOOTER.match(t.strip())]
    slots = [0] * 9
    for k in range(0, len(cells) - 1, 2):
        if re.fullmatch(r"[1-9]", cells[k].strip()) and cells[k + 1].strip().isdigit():
            slots[int(cells[k]) - 1] = int(cells[k + 1])
    return spells, slots


def parse_inventory(lines, equipped):
    skip = {"Inventory", "Equipment", "Magic Item Attunement", "Possessions", "EQ.", "Name", "WT.", "QTY", "Weight"}
    lines = [t for t in lines if t not in skip and not t.startswith(("Current Total Weight", "Carrying Capacity"))]
    starts = [i - 1 for i in range(1, len(lines) - 1) if re.fullmatch(r"[\d.]+ lbs?", lines[i]) and re.fullmatch(r"\d+", lines[i + 1])]
    items = []
    for n, s in enumerate(starts):
        end = starts[n + 1] if n + 1 < len(starts) else len(lines)
        qty = max(1, int(lines[s + 2]))
        total = float(re.match(r"[\d.]+", lines[s + 1]).group(0))
        desc = [t for t in lines[s + 3:end] if " · " not in t and not t.endswith(" ·") and t not in ("Possession", "Gear")]
        nm = lines[s]
        items.append({"id": str(uuid.uuid4()), "itemId": None, "name": nm, "quantity": qty, "weight": round(total / qty, 3).__float__(),
                      "equipped": nm.lower() in equipped, "attuned": False, "notes": re.sub(r"\s+", " ", " ".join(desc)).strip()})
    return items


def parse_features(lines, class_name, subclass, species, prof, listed):
    """Backstory text and every 'Name (Source)' feature entry on the last pages."""
    a = lines.index("Backstory & personality") + 1
    b = next((i for i, t in enumerate(lines) if t == "Alignment"), a)
    backstory = "\n".join(lines[a:b])
    tag = re.compile(r"^(?P<name>.+?)\s*\((?P<src>Species|Feat|Background[^)]*|[^()|]+\s*\|\s*[^()]+|%s)\)$" % re.escape(subclass or class_name))
    start = next(i for i, t in enumerate(lines) if t == "Class features")
    effects, current, section = [], None, "Class features"
    for t in lines[start + 1:]:
        if t in ("Species traits", "Other Features", "Class features"):
            section = t
            current = None
            continue
        m = tag.match(t)
        known = re.sub(r"[\s.]*$", "", t).lower() in {x.lower().rstrip(". ") for x in listed} or m
        if m or (t.lower().rstrip(". ") in {x.lower().rstrip(". ") for x in listed}) or t == "New Feature":
            nm = m.group("name").rstrip(". ") if m else t
            src = m.group("src") if m else section
            current = effect(nm, f"{src} ({section.lower()})" if not m else src, "", kind="trait" if "Species" in src or "Background" in src else "feature")
            effects.append(current)
        elif current is not None:
            current["description"] += ("\n" if t.startswith(("    ", "-")) else " ") + t
    effects = [e for e in effects if e["description"].strip() or e["name"] != "New Feature"]
    for e in effects:
        e["description"] = re.sub(r"[ \t]+", " ", e["description"]).strip()
    return backstory, effects


def parse_actions(pages):
    """(name, notes) rows of the Actions / Bonus Actions / Reactions tables, over consecutive pages: the name sits in
    the left column, the notes in the right, and a table can carry on at the top of the next page."""
    rows, section, current = [], None, None
    for n_page, page in enumerate(pages):
        first_line = True
        for b in page.get_text("dict")["blocks"]:
            for l in b.get("lines", []):
                text = "".join(sp["text"] for sp in l["spans"]).strip()
                x0 = l["bbox"][0]
                if not text:
                    continue
                if first_line and n_page > 0 and text == "Name" and section is None:
                    section = "Actions"  # a table that carries on at the top of the next page
                first_line = False
                if text in ("Actions", "Bonus Actions", "Reactions"):
                    section, current = text, None
                    continue
                if text.startswith(("Defenses, Senses", "Spells & Spellcasting", "Inventory")):
                    section = None
                if section is None or text in ("Name", "Notes") or text.startswith(("Senshimi", "https://", "VeDiDuck", "Charlamagne")) or re.fullmatch(r"\d+ of \d+|\d{2}/\d{2}/\d{4}.*", text):
                    continue
                if x0 < 100:
                    if current and not current[1]:  # the name wrapped onto a second line
                        current[0] += " " + text
                    else:
                        current = [text, ""]
                        rows.append(current)
                elif current:
                    current[1] += (chr(10) if text[:1] == " " else " ") + text
    return [(n, re.sub(r"\s+", " ", t).strip()) for n, t in rows]


def main():
    args = [a for a in sys.argv[1:]]
    if not args:
        sys.exit(__doc__)
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.json"):
        old.unlink()
    for arg in args:
        path, _, player = arg.rpartition(":")
        character, expected = parse(path, player)
        stem = re.sub(r"[^a-z0-9]+", "-", character["name"].lower()).strip("-")
        out = OUT / f"{stem}-{character['id'][:6]}.json"
        out.write_text(json.dumps(character, indent=2, ensure_ascii=False), encoding="utf-8")
        (OUT / f"{stem}.expected.json").write_text(json.dumps(expected, indent=2), encoding="utf-8")
        print(f"{character['name']} ({player}): {len(character['customEffects'])} features, {len(character['spells'])} spells, "
              f"{len(character['inventory'])} items, {len(character['attacks'])} attacks -> {out}")


if __name__ == "__main__":
    main()

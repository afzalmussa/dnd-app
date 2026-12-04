"""Parse feats and species (Chapters 4 and 5 of the PHB)."""
import difflib
import re

from wordfreq import zipf_frequency

import ocr
from ocr_fixes import fix_text
from parsers.classes import letters, slug

FOOTER = re.compile(r"^\W*\d+\W*$")
# The category line under a feat name. The scan may add marks before it or split "Feat"; a long prerequisite wraps.
FEAT_LINE = re.compile(r"^\W{0,4}(Origin|General|Fighting Style|Epic Boon) Fea ?t\b\s*(?:\((.*))?$")
TRAIT_START = re.compile(r"^([A-Z][A-Za-z'’-]*(?: [A-Za-z'’-]+){0,4})\.\s+(\S.*)$")


def name_is_broken(name, min_zipf=1.5):
    """True when a name has pieces that are not words, e.g. 'A Lert' (a split caused by the drop-cap)."""
    tokens = re.findall(r"[A-Za-z]+", name.replace("'", ""))
    return any(len(t) == 1 or zipf_frequency(t.lower(), "en") < min_zipf for t in tokens)


def tidy(lines):
    text = "\n".join(lines)
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    return re.sub(r"\s*\n\s*", " ", text).strip()


def load_lines(cache_dir, book, first, last, fixes):
    """All lines of a page range, in column order, with page numbers and page footers removed."""
    lines, pages, ocr_pages = [], [], set()
    for p in range(first, last + 1):
        c = ocr.read_cache(cache_dir, book, p)
        if not c:
            continue
        if c["method"] == "ocr":
            ocr_pages.add(p)
        for line in fix_text(c["text_columns"], p, fixes).split("\n"):
            line = line.strip()
            # A page number never ends in a full stop; "20." is the wrapped end of "to a maximum of 20.".
            if line and (not FOOTER.search(line) or re.fullmatch(r"\d+\.", line)) and "CHAPTER" not in letters(line)[:14]:
                lines.append(line)
                pages.append(p)
    return lines, pages, ocr_pages


# ---- feats ---------------------------------------------------------------------------

def parse_prerequisite(text):
    """Keep the printed text; also pull out a level and ability minimums when they are plain."""
    if not text:
        return None
    text = re.sub(r"^Pre[^:]{0,14}:\s*", "", text)  # the scan also garbles the word "Prerequisite"
    level = re.search(r"Level\s+(\d+)\+", text)
    abilities = re.findall(r"(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+(\d+)\+", text)
    out = {"printed": text, "level": int(level.group(1)) if level else None,
           "abilities": {a.lower()[:3]: int(n) for a, n in abilities}}
    either = re.search(r"((?:(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)(?:, or |, | or ))+\w+)\s+(\d+)\+", text)
    if either:  # "Strength or Dexterity 13+": any one of them is enough
        out["abilities"] = {a.lower()[:3]: int(either.group(2)) for a in re.split(r", or |, | or ", either.group(1))}
        out["anyAbility"] = True
    return out


def parse_feats(cache_dir, book, ruleset, first, last, repairs=None):
    fixes = []
    lines, pages, ocr_pages = load_lines(cache_dir, book, first, last, fixes)
    def repair(text):  # scan slips listed in sections.json; run on joined text, so a slip may span two lines
        for read, printed in (repairs or {}).items():
            text = text.replace(read, printed)
        return text
    anchors = [i for i, l in enumerate(lines) if FEAT_LINE.match(l)]
    feats = []
    for n, a in enumerate(anchors):
        flags = []
        header, size = lines[a], 1
        while header.count("(") > header.count(")") and size < 3 and a + size < len(lines):
            header, size = f"{header} {lines[a + size]}", size + 1
        m = FEAT_LINE.match(header)
        prerequisite = (m.group(2) or "").strip()
        if prerequisite:
            if not prerequisite.endswith(")"):
                flags.append("prerequisite has no closing bracket; check the page")
            prerequisite = prerequisite.rstrip(")")
        name = lines[a - 1].title() if a else ""
        if not lines[a - 1].isupper():
            flags.append(f"name line '{lines[a - 1]}' is not capitals; name may be wrong")
        if name_is_broken(name):
            flags.append(f"name '{name}' contains non-words; check against the page")
        end = anchors[n + 1] - 1 if n + 1 < len(anchors) else len(lines)
        body = [l for l in lines[a + size:end] if re.search(r"[A-Za-z]{2}|\d", l)  # drop rules and stray marks
                and not (len(l) < 40 and re.search(r"PTE?RI?FEATS", letters(l)))]     # and a garbled page footer
        # Drop section headings such as "GENERAL FEATS" and the sentence under them.
        body = [l for i, l in enumerate(body) if not (l.isupper() and l.endswith("FEATS"))
                and not l.startswith("These feats are in the")]
        text = repair(tidy(body))
        feats.append({
            "id": f"feat.{slug(name)}.{book}", "kind": "feat", "name": name,
            "source": {"book": book, "ruleset": ruleset, "page": pages[a - 1], "ocrUsed": pages[a - 1] in ocr_pages, "flags": flags},
            "category": m.group(1), "prerequisite": parse_prerequisite(repair(prerequisite)),
            "repeatable": bool(re.search(r"\bRepeatable\.", text)),
            "summary": (re.match(r"(.+?[.!?])(\s|$)", text) or [None, text[:200]])[1][:240],
            "text": text,
        })
    return feats, fixes


# ---- species -------------------------------------------------------------------------

def species_names(lines):
    """Read the species list from the intro sentence ('Ten species are presented ... Aasimar, Dragonborn, ...')."""
    i = next((i for i, l in enumerate(lines) if "species are presented" in l), None)
    if i is None:
        return []
    sentence = tidy(lines[i:i + 4])
    m = re.search(r"alphabetical order:\s*(.+?)\.\s", sentence + " ")
    return [n.strip() for n in re.split(r",\s*(?:and\s+)?", m.group(1)) if n.strip()] if m else []


def drop_ranges(block, ranges, flags):
    """Removes tables and picture captions: from the line starting `start` up to the one starting `until` (None: the end)."""
    for start, until in ranges:
        i = next((i for i, l in enumerate(block) if l.startswith(start)), None)
        j = len(block) if i is None or until is None else next((j for j in range(i + 1, len(block)) if block[j].startswith(until)), None)
        if i is None or j is None:
            flags.append(f"table or caption starting '{start}' not found")
        else:
            block = block[:i] + block[j:]
    return block


def replace_all(text, repairs):
    for read, printed in (repairs or {}).items():
        text = text.replace(read, printed)
    return text


def parse_species(cache_dir, book, ruleset, first, last, repairs=None, cfg=None):
    cfg, repairs = cfg or {}, repairs or {}
    fixes = []
    lines, pages, ocr_pages = load_lines(cache_dir, book, first, last, fixes)
    lines = [replace_all(l, cfg.get("line_repairs")) for l in lines]
    names = [repairs.get(n, n) for n in species_names(lines)]  # repaired here, so the headings are found
    anchors = [i for i, l in enumerate(lines) if l.startswith("Creature Type:")]
    out, problems = [], []
    if len(names) != len(anchors):
        problems.append(f"found {len(names)} species names but {len(anchors)} 'Creature Type' lines")
    # Where each species' own section starts: its name heading above the traits block.
    starts = []
    for name, a in zip(names, anchors):
        target = letters(name)
        back = range(a - 1, max(a - 60, -1), -1)
        hit = next((j for j in back if difflib.SequenceMatcher(None, target, letters(lines[j])).ratio() >= 0.8 and len(lines[j]) < 30), None)
        starts.append(hit if hit is not None else a - 1)
    for k, (name, a) in enumerate(zip(names, anchors)):
        flags = []
        heading = lines[a - 1]
        if difflib.SequenceMatcher(None, letters(name) + "TRAITS", letters(heading)).ratio() < 0.8:
            flags.append(f"traits heading read as '{heading}', expected '{name.upper()} TRAITS'")
        end = starts[k + 1] if k + 1 < len(starts) else len(lines)
        block = lines[a:end]
        # fields: Creature Type / Size / Speed, each possibly wrapped, up to "As a X, you have these special traits."
        stop = next((i for i, l in enumerate(block) if re.match(r"^As an? .*special traits", l)), None)
        if stop is None:
            flags.append("line 'As a ..., you have ... special traits' not found")
            stop = 1
        said = re.match(r"^As an? (\w+),", block[stop]) if stop < len(block) else None
        said = repairs.get(said.group(1), said.group(1)) if said else None
        if said and said != name and difflib.SequenceMatcher(None, name.lower(), said.lower()).ratio() >= 0.6:
            fixes.append({"page": pages[a], "rule": "species-name-from-trait-line", "before": name, "after": said})
            flags.append(f"species list read '{name}', the traits line says '{said}'; used the traits line")
            name = said
        head = tidy(block[:stop])
        fm = re.match(r"Creature Type:\s*(.*?)\s*Size:\s*(.*?)\s*Speed:\s*(.*)$", head)
        if not fm:
            flags.append(f"creature type, size and speed not read from: {head[:80]}")
        traits, cur = [], None
        prev = ""
        body = drop_ranges(block[stop + 1:], cfg.get("drop", {}).get(name, []), flags)
        for line in body:
            if not re.search(r"[A-Za-z]{2}|\d", line):  # rules and stray marks
                continue
            m = TRAIT_START.match(line)
            if m and m.group(1) in cfg.get("sub_traits", []):  # an option inside the trait above, not a trait
                m = None
            # A real trait name starts a new paragraph, so the line before it ends a sentence.
            # (Otherwise "...your\nProficiency Bonus. The..." looks like a trait called "Proficiency Bonus".)
            wrapped = len(prev) >= 35 and prev[-1].isalnum()  # a full prose line that did not end its sentence
            if m and not wrapped:
                cur = {"name": m.group(1), "lines": [m.group(2)]}
                traits.append(cur)
            elif cur:
                cur["lines"].append(line)
            prev = line
        for t in traits:
            t["text"] = replace_all(tidy(t["lines"]), cfg.get("text_repairs"))
        sid = f"species.{slug(name)}.{book}"
        out.append({
            "id": sid, "kind": "species", "name": name,
            "source": {"book": book, "ruleset": ruleset, "page": pages[a], "ocrUsed": pages[a] in ocr_pages, "flags": flags},
            "creatureType": fm.group(1) if fm else None, "size": fm.group(2) if fm else None,
            "speed": fm.group(3) if fm else None, "summary": "", "text": "",
            "traits": [{"id": f"feature.{slug(name)}.{slug(t['name'])}.{book}", "name": t["name"], "level": 1,
                        "summary": t["text"][:240], "text": t["text"],
                        "source": {"book": book, "ruleset": ruleset, "page": pages[a], "ocrUsed": False, "flags": []}}
                       for t in traits],
        })
        if not traits:
            flags.append("no traits found")
    return out, fixes, problems


def option_statement(o):
    """One line from the table values, for options whose table the scan did not keep readable."""
    out = []
    if "resistance" in o:
        out.append(f"Resistance to {o['resistance']} damage.")
    if "darkvisionFeet" in o:
        out.append(f"Darkvision {o['darkvisionFeet']} feet.")
    if "speedFeet" in o:
        out.append(f"Speed {o['speedFeet']} feet.")
    out += [f"{'Cantrip' if s['level'] == 1 else 'Level ' + str(s['level']) + ' spell'}: {s['name']}." for s in o.get("spells", [])]
    return " ".join(out + ([o["note"]] if "note" in o else []))


def add_species_choices(species, choices, levels, grants):
    """Adds trait levels, fixed grants and the choices a species offers (table values from sections.json).
    An option printed as its own paragraph ("heading") takes its text from the trait.
    Returns the table keys that match no species or trait; misses inside a species are flagged on it."""
    names = {s["name"] for s in species}
    traits = {t["name"] for s in species for t in s["traits"]}
    problems = [f"{table} entry '{key}' matches nothing" for table, keys, known in
                (("species_choices", choices, names), ("species_grants", grants, names), ("species_levels", levels, traits))
                for key in keys if key not in known]
    for s in species:
        s.update({"resistances": [], "spells": [], "spellAbilityOptions": [], **grants.get(s["name"], {})})
        for t in s["traits"]:
            t["level"] = levels.get(t["name"], 1)
        s["choices"] = []
        for trait_name, options in choices.get(s["name"], {}).items():
            text = next((t["text"] for t in s["traits"] if t["name"] == trait_name), None)
            if text is None:
                s["source"]["flags"].append(f"no '{trait_name}' trait to hang its choice on")
                continue
            heads = [text.find(f"{o['name']}. ") for o in options]
            built = []
            for o, at in zip(options, heads):
                if at < 0:
                    if o.get("heading"):
                        s["source"]["flags"].append(f"no '{o['name']}' paragraph in the '{trait_name}' trait")
                    printed = option_statement(o)
                else:
                    end = min((h for h in heads if h > at), default=len(text))
                    printed = text[at + len(o["name"]) + 2:end].strip()
                built.append({"id": slug(o["name"]), "name": o["name"], "text": printed,
                              **{k: v for k, v in o.items() if k not in ("name", "note", "heading")}})
            s["choices"].append({"id": slug(trait_name), "prompt": trait_name, "options": built})
    return problems

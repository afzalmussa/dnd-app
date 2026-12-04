"""Parse the Artificer infusions list from Tasha's Cauldron of Everything.

Layout: a capitals heading, an optional "Prerequisite: 6th-level artificer" line, an "Item:" line, then the text.
Replicate Magic Item has no "Item:" line; it ends with the Replicable Items tables.
"""
import re

from parsers.artificer import title
from parsers.classes import letters, slug
from parsers.origins import tidy
from parsers.subclasses import caps_share

TABLE_TITLE = re.compile(r"^REPLICABLE ITEMS \((.+?)-\s*LEVEL", re.IGNORECASE)


def join(lines):
    return re.sub(r"\xad\s*", "", tidy(lines))  # a word broken at a line end (soft hyphen)


def is_heading(lines, i):
    if lines[i].startswith("Prerequisite:"):
        return False
    after = lines[i + 1] if i + 1 < len(lines) else ""
    return after.startswith(("Prerequisite:", "Item:")) or letters(lines[i]) == "REPLICATEMAGICITEM"


def table_title(line):
    """The scan reads "10TH" as "lOTH" and "2ND" as "2N D"."""
    m = TABLE_TITLE.match(line)
    if not m:
        return line
    level = int(re.match(r"\d+", m.group(1).replace("l", "1").replace("O", "0")).group())
    return f"Replicable items ({level}{'nd' if level == 2 else 'th'}-level artificer)"


def parse_infusions(lines):
    heads = [i for i in range(len(lines)) if is_heading(lines, i)]
    out = []
    for h, end in zip(heads, heads[1:] + [len(lines)]):
        body = lines[h + 1:end]
        while body and caps_share(body[-1]) > 0.8:  # a picture caption printed above the next heading
            body.pop()
        level, item = 0, ""
        if body and body[0].startswith("Prerequisite:"):
            m = re.search(r"(\d+)(?:st|nd|rd|th)-level", body.pop(0))
            level = int(m.group(1)) if m else 0
        if body and body[0].startswith("Item:"):
            n = 1  # the item line wraps inside its brackets, or onto a line starting in lower case
            while n < len(body) and (body[n][0].islower() or body[n][0] == "(" or join(body[:n]).count("(") > join(body[:n]).count(")")):
                n += 1
            item, body = join(body[:n])[len("Item:"):].strip(), body[n:]
        attunement = "(requires attunement)" in item
        table = next((k for k, l in enumerate(body) if TABLE_TITLE.match(l)), len(body))
        name = title(lines[h])
        out.append({"id": f"infusion.{slug(name)}", "name": name, "minLevel": level,
                    "item": item.replace("(requires attunement)", "").strip(), "attunement": attunement,
                    "text": "\n".join([join(body[:table])] + [table_title(l) for l in body[table:]])})
    return out

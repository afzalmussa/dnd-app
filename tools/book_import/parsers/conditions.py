"""Parse the conditions from the PHB Rules Glossary.

Layout: a capitals heading such as "BLINDED [CONDITION]", then the text up to the next capitals heading.
Each effect ("Can't See. You can't see...") starts its own line.
"""
import re

from parsers.classes import letters, slug
from parsers.infusions import join
from parsers.subclasses import caps_share

EFFECT = re.compile(r"^[A-Z][A-Za-z0-9'’]*(?: (?:[A-Z0-9][A-Za-z0-9'’]*|and|to|the|of))*\. [A-Z]")
SCAN_ZERO = [(re.compile(r"\bD2O\b"), "D20"), (re.compile(r"\b(Speed(?: is)?) O\b"), r"\1 0")]


def body(lines):
    paragraphs = []
    for line in lines:
        if caps_share(line) > 0.8 and len(letters(line)) > 2:
            break
        if not re.search(r"[A-Za-z]{2}", line):
            continue  # the scan reads the rule under an entry as punctuation
        for pattern, printed in SCAN_ZERO:
            line = pattern.sub(printed, line)
        if not paragraphs or (paragraphs[-1][-1].endswith(".") and EFFECT.match(line)):
            paragraphs.append([])
        paragraphs[-1].append(line)
    return "\n".join(join(p) for p in paragraphs)


def parse_conditions(lines, names):
    out = []
    for name in names:
        heading = letters(name) + "CONDITION"
        # capitals only: a sentence may wrap so that one line reads "Prone condition."
        at = next((i for i, l in enumerate(lines) if letters(l) == heading and caps_share(l) > 0.8), None)
        if at is not None:
            out.append({"id": f"condition.{slug(name)}", "name": name, "text": body(lines[at + 1:])})
    return out

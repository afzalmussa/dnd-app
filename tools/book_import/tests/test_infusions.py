import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))
from parsers.infusions import parse_infusions

LINES = [
    "ARTIFICER INFUSIONS",
    "The description of each of the following infusions",
    "BOOTS OF THE WINDING PATH",
    "Prerequisite: 6th-level artificer",
    "Item: A pair of boots (requires attunement)",
    "While wearing these boots, a creature can tele\xad",
    "port up to 15 feet.",
    "GNOME BATTLE S M I T H",
    "W I T H S T E E L DEFENDER",
    "ENHANCED ARCANE Focus",
    "Item: A rod, staff, or wand (requires",
    "attunement)",
    "While holding this item, a creature gains a bonus.",
    "liOM UNCULUS SERVANTS",
    "RETURNING WEAPON",
    "Item: A simple or martial weapon with the thrown",
    "property",
    "This magic weapon returns.",
    "REPLICATE MAGIC ITEM",
    "Using this infusion, you replicate a magic item.",
    "REPLICABLE ITEMS (2N D-LEVEL ARTI FICER)",
    "Magic Item Attunement",
    "Alchemy jug No",
    "REPLICABLE ITEMS (lOTH-lEVEL ARTI FICER)",
    "Winged boots Yes",
]


def test_entries_and_their_fields():
    found = parse_infusions(LINES)
    assert [e["name"] for e in found] == ["Boots of the Winding Path", "Enhanced Arcane Focus", "Returning Weapon", "Replicate Magic Item"]
    boots, focus, weapon, replicate = found
    assert boots == {"id": "infusion.boots-of-the-winding-path", "name": "Boots of the Winding Path", "minLevel": 6,
                     "item": "A pair of boots", "attunement": True, "text": "While wearing these boots, a creature can teleport up to 15 feet."}
    assert (focus["minLevel"], focus["item"], focus["attunement"]) == (0, "A rod, staff, or wand", True)
    # a caption printed just above the next heading is not part of the text
    assert focus["text"] == "While holding this item, a creature gains a bonus."
    assert (weapon["item"], weapon["attunement"]) == ("A simple or martial weapon with the thrown property", False)


def test_replicate_magic_item_keeps_its_tables_one_row_per_line():
    replicate = parse_infusions(LINES)[-1]
    assert (replicate["minLevel"], replicate["item"], replicate["attunement"]) == (0, "", False)
    assert replicate["text"] == ("Using this infusion, you replicate a magic item.\n"
                                 "Replicable items (2nd-level artificer)\nMagic Item Attunement\nAlchemy jug No\n"
                                 "Replicable items (10th-level artificer)\nWinged boots Yes")

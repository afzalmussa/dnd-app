import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))
from parsers.subclasses import find_name_line, repair_headings


def test_table_caption_is_not_the_next_subclass_heading():
    lines = ["CIRCLE OF THE SEA SPELLS", "text", "CIRCLE OF THE STARS"]
    assert find_name_line(lines, 0, "Circle of the Stars") == 2


def test_garbled_heading_is_replaced():
    lines = [":_,1: VEL 6: b D W ARDING FLARE", "You regain"]
    fixes = []
    repair_headings(lines, {"D W ARDING FLARE": "LEVEL 6: IMPROVED WARDING FLARE"}, [74, 74], fixes)
    assert lines[0] == "LEVEL 6: IMPROVED WARDING FLARE" and len(fixes) == 1

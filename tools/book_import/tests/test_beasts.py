import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))
from make_beasts import beasts


def test_keeps_beasts_and_drops_swarms_and_others():
    monsters = [{"name": n, "creatureType": t} for n, t in [
        ("a", "Beast"), ("b", "Beast (Dinosaur)"), ("c", "Swarm of Tiny Beasts"), ("d", "Fiend"), ("e", "Monstrosity (Beast-like)"), ("f", None)]]
    assert [m["name"] for m in beasts(monsters)] == ["a", "b"]


def test_trailing_quote_and_page_links_are_cut_from_a_stat_block():
    from parsers.monsters import trim_flavour
    stats = ["Actions", "Nip. A made-up attack that does made-up damage."]
    long = "A made-up saying that runs on and on across the whole width of the page so that the reader knows it wraps onto another line and"
    assert trim_flavour(stats + [long, "ends here.", "—A Nobody"]) == stats
    assert trim_flavour(stats + ["A short made-up saying.", "—A Nobody,", "of nowhere"]) == stats
    assert trim_flavour(stats + ["↑", "Appendix: other things"]) == stats
    assert trim_flavour(stats) == stats
    whole = ["Actions", "Nip. " + "A made-up attack that fills the whole width of the page. " * 3 + "The end."]
    assert trim_flavour(whole + ["A short made-up saying.", "—A Nobody"]) == whole


def test_a_caption_with_a_curly_apostrophe_is_page_furniture():
    from parsers.monsters import FURNITURE
    assert any(p.match("A CREATURE’S MADE-UP PICTURE") for p in FURNITURE)
    assert not any(p.match("Nip. The creature’s bite.") for p in FURNITURE)

import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))
from parsers.spells import fix_label
from text_clean import repair_names


def test_lower_case_labels_are_recognised():
    assert fix_label("casting Time: Action") == "Casting Time: Action"
    assert fix_label("components: V, S") == "Components: V, S"
    assert fix_label("the range: of it") == "the range: of it"


def test_repair_renames_entries_and_features_and_updates_ids():
    sub = {"id": "subclass.x.phb24", "name": "X", "source": {"flags": []},
           "features": [{"id": "feature.x.life-doma.phb24", "name": "Life Doma in Spells", "source": {"flags": ["name 'x' contains non-words", "other"]}}]}
    log = []
    repair_names([sub], {"Life Doma in Spells": "Life Domain Spells"}, log)
    f = sub["features"][0]
    assert f["name"] == "Life Domain Spells" and f["id"] == "feature.x.life-domain-spells.phb24"
    assert f["source"]["flags"] == ["other"] and len(log) == 1

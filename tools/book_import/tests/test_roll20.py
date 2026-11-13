from roll20_sheets import join_wrapped, number


def test_join_wrapped_rejoins_words_cut_by_the_line_width():
    assert join_wrapped(["Martial, Longbow, Lo", "ngsword, Greatsword"]) == "Martial, Longbow, Longsword, Greatsword"
    assert join_wrapped(["Thieves' Tools,", "Forgery Kit"]) == "Thieves' Tools,Forgery Kit"


def test_number_reads_signed_values():
    assert number("+12") == 12 and number("-1") == -1 and number("--", 30) == 30

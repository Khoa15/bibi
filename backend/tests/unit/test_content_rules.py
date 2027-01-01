import unicodedata

import pytest

from bibi.content_rules import SIMILAR_THRESHOLD, full_text, missing_for_approve, similarity


def test_full_text_joins_hook_and_body_with_blank_line() -> None:
    assert full_text("Câu mở", "Thân bài") == "Câu mở\n\nThân bài"


def test_full_text_skips_missing_parts() -> None:
    assert full_text(None, "Thân bài") == "Thân bài"
    assert full_text("Câu mở", "") == "Câu mở"
    assert full_text(None, "") == ""


def test_similar_threshold_is_half() -> None:
    assert SIMILAR_THRESHOLD == 0.5


def test_similarity_ignores_case_and_punctuation() -> None:
    assert similarity("Hôm nay trời đẹp quá!", "hôm nay, trời đẹp QUÁ") == 1.0


def test_similarity_treats_nfd_and_nfc_the_same() -> None:
    nfc = unicodedata.normalize("NFC", "Chào các bạn, hôm nay có ưu đãi lớn")
    nfd = unicodedata.normalize("NFD", nfc)
    assert nfc != nfd
    assert similarity(nfc, nfd) == 1.0


def test_similarity_zero_without_shared_phrase() -> None:
    assert similarity("một hai ba bốn năm", "sáu bảy tám chín mười") == 0.0


def test_similarity_zero_below_three_words() -> None:
    assert similarity("xin chào", "xin chào") == 0.0


def test_similarity_is_jaccard_over_three_word_phrases() -> None:
    # "a b c d" -> {abc, bcd}; "a b c e" -> {abc, bce}; 1 shared of 3 distinct.
    assert similarity("a b c d", "a b c e") == pytest.approx(1 / 3)


def test_missing_for_approve_empty_text_is_missing() -> None:
    assert missing_for_approve(
        type="text", body="", hooks=[], chosen_hook=None, asset_types=[]
    ) == ["text"]


def test_missing_for_approve_hook_alone_counts_as_text() -> None:
    assert missing_for_approve(
        type="text", body="", hooks=["Câu mở"], chosen_hook="Câu mở", asset_types=[]
    ) == []


def test_missing_for_approve_unchosen_hook() -> None:
    assert missing_for_approve(
        type="text", body="Thân", hooks=["A", "B"], chosen_hook=None, asset_types=[]
    ) == ["chosen_hook"]


def test_missing_for_approve_text_with_asset() -> None:
    assert missing_for_approve(
        type="text", body="Thân", hooks=[], chosen_hook=None, asset_types=["image"]
    ) == ["assets"]


@pytest.mark.parametrize(
    "asset_types",
    [[], ["image"] * 11, ["image", "video"]],
)
def test_missing_for_approve_photo_needs_1_to_10_images(asset_types: list[str]) -> None:
    assert missing_for_approve(
        type="photo", body="Thân", hooks=[], chosen_hook=None, asset_types=asset_types
    ) == ["assets"]


def test_missing_for_approve_photo_accepts_1_to_10_images() -> None:
    for count in (1, 10):
        assert missing_for_approve(
            type="photo", body="Thân", hooks=[], chosen_hook=None, asset_types=["image"] * count
        ) == []


@pytest.mark.parametrize("kind", ["video", "reel"])
def test_missing_for_approve_video_needs_exactly_one_video(kind: str) -> None:
    assert missing_for_approve(
        type=kind, body="Thân", hooks=[], chosen_hook=None, asset_types=["video"]
    ) == []
    assert missing_for_approve(
        type=kind, body="Thân", hooks=[], chosen_hook=None, asset_types=["video", "video"]
    ) == ["assets"]
    assert missing_for_approve(
        type=kind, body="Thân", hooks=[], chosen_hook=None, asset_types=[]
    ) == ["assets"]


def test_missing_for_approve_reports_text_before_assets() -> None:
    assert missing_for_approve(
        type="photo", body="", hooks=[], chosen_hook=None, asset_types=[]
    ) == ["text", "assets"]

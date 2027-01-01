from datetime import datetime

import pytest
from pydantic import ValidationError

from bibi.models import Product
from bibi.schemas import (
    Audience,
    Color,
    FanpageCreate,
    FanpageUpdate,
    ProductCreate,
    ProductOut,
    ProductUpdate,
    ProfileContent,
    Trait,
    Voice,
    missing_for_apply,
)


def test_empty_profile_is_valid_draft() -> None:
    assert ProfileContent().language == "vi"


def test_missing_for_apply_lists_all() -> None:
    assert missing_for_apply(ProfileContent(language="")) == [
        "summary",
        "audiences",
        "voice",
        "language",
    ]


def test_complete_profile_has_nothing_missing() -> None:
    content = ProfileContent(
        summary="Bán đồ gia dụng",
        audiences=[Audience(description="Nội trợ 30-45 tuổi")],
        voice=Voice(description="Thân thiện"),
    )
    assert missing_for_apply(content) == []


def test_blank_audience_counts_as_missing() -> None:
    content = ProfileContent(
        summary="Bán đồ gia dụng",
        audiences=[Audience(description="   ")],
        voice=Voice(description="Thân thiện"),
    )
    assert missing_for_apply(content) == ["audiences"]


def test_personality_needs_3_to_5_when_present() -> None:
    def trait(adjective: str) -> Trait:
        return Trait(adjective=adjective, explanation="Mô tả")

    base = {
        "summary": "Bán đồ gia dụng",
        "audiences": [Audience(description="Nội trợ")],
        "voice": Voice(description="Thân thiện"),
    }
    two = ProfileContent(**base, personality=[trait("Vui"), trait("Gọn")])
    assert missing_for_apply(two) == ["personality"]

    three = ProfileContent(**base, personality=[trait("Vui"), trait("Gọn"), trait("Ấm")])
    assert missing_for_apply(three) == []

    assert missing_for_apply(ProfileContent(**base, personality=[])) == []

    with pytest.raises(ValidationError):
        ProfileContent(**base, personality=[trait(f"T{i}") for i in range(6)])


def test_whitespace_name_rejected() -> None:
    with pytest.raises(ValidationError):
        ProductCreate(name="   ")


def test_name_is_trimmed_and_keeps_emoji() -> None:
    assert ProductCreate(name="  Từ vựng 🎉 ").name == "Từ vựng 🎉"


def test_name_max_200() -> None:
    assert ProductCreate(name="a" * 200).name == "a" * 200
    with pytest.raises(ValidationError):
        ProductCreate(name="a" * 201)


def test_url_must_be_http() -> None:
    with pytest.raises(ValidationError):
        ProductCreate(name="Sản phẩm", url="javascript:alert(1)")
    with pytest.raises(ValidationError):
        ProductCreate(name="Sản phẩm", url="abc")
    with pytest.raises(ValidationError):
        FanpageCreate(name="Fanpage", url="ftp://example.com")
    with pytest.raises(ValidationError):
        FanpageCreate(name="Fanpage", url="https://exa mple.com")
    assert (
        FanpageCreate(name="Fanpage", url=" https://example.com/a ").url
        == "https://example.com/a"
    )


def test_color_hex() -> None:
    assert Color(hex="#1A2b3C", role="primary").hex == "#1A2b3C"
    with pytest.raises(ValidationError):
        Color(hex="red", role="primary")
    with pytest.raises(ValidationError):
        Color(hex="#FFF", role="primary")


def test_unknown_profile_field_rejected() -> None:
    with pytest.raises(ValidationError):
        ProfileContent(summary="x", unknown_field="y")


def test_datetime_serialized_with_z() -> None:
    product = Product(
        id=1,
        name="Sản phẩm",
        profile_revision=0,
        created_at=datetime(2027, 1, 1, 10, 0, 0),
        updated_at=datetime(2027, 1, 1, 10, 0, 0),
    )
    out = ProductOut.model_validate(product)
    assert '"created_at":"2027-01-01T10:00:00Z"' in out.model_dump_json()
    created_at = ProductOut.model_json_schema()["properties"]["created_at"]
    assert created_at["type"] == "string"
    assert created_at["format"] == "date-time"


def test_update_null_name_rejected_but_null_description_clears() -> None:
    with pytest.raises(ValidationError):
        ProductUpdate(name=None)
    assert ProductUpdate(description=None).model_dump(exclude_unset=True) == {"description": None}
    assert ProductUpdate(description="   ").description is None
    with pytest.raises(ValidationError):
        FanpageUpdate(url=None)


def test_profile_lists_drop_blank_items_and_strip() -> None:
    content = ProfileContent(differentiators=["  Giá rẻ  ", "   ", ""])
    assert content.differentiators == ["Giá rẻ"]


def test_profile_list_and_text_limits() -> None:
    with pytest.raises(ValidationError):
        ProfileContent(differentiators=[f"Ý {i}" for i in range(51)])
    with pytest.raises(ValidationError):
        ProfileContent(summary="a" * 5001)
    assert ProfileContent(summary="a" * 5000).summary == "a" * 5000


def test_profile_defaults_are_not_shared_between_instances() -> None:
    first, second = ProfileContent(), ProfileContent()
    first.audiences.append(Audience(description="Nội trợ"))
    first.voice.do.append("Xưng em")
    assert second.audiences == []
    assert second.voice.do == []
    assert first.voice is not second.voice


def test_malformed_url_gets_vietnamese_message() -> None:
    with pytest.raises(ValidationError, match="URL phải bắt đầu bằng http:// hoặc https:// và có tên miền") as info:
        ProductCreate(name="Sản phẩm", url="http://[")
    assert "Invalid" not in str(info.value)

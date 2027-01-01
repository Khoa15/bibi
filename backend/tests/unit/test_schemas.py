from datetime import datetime
from typing import Literal

import pytest
from pydantic import ValidationError

from bibi.models import Product
from bibi.schemas import (
    Audience,
    AssetOut,
    AssetUpdate,
    Color,
    FanpageCreate,
    FanpageUpdate,
    IdeaCreate,
    IdeaOut,
    IdeaUpdate,
    OrderInput,
    PostCreate,
    PostDetail,
    PostSummary,
    PostUpdate,
    ProductCreate,
    ProductOut,
    ProductUpdate,
    ProfileContent,
    SeriesCreate,
    SeriesOut,
    SeriesUpdate,
    Trait,
    VariantAdd,
    VariantInput,
    VariantOut,
    VariantSummary,
    VariantUpdate,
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


def _variant_update(**changes: object) -> VariantUpdate:
    fields: dict[str, object] = {
        "revision": 0,
        "type": "text",
        "body": "Thân bài",
        "hooks": [],
        "asset_ids": [],
    }
    fields.update(changes)
    return VariantUpdate(**fields)  # type: ignore[arg-type]


def test_idea_content_required_and_limited() -> None:
    assert IdeaCreate(content="  Ý tưởng  ").content == "Ý tưởng"
    with pytest.raises(ValidationError):
        IdeaCreate(content="   ")
    assert len(IdeaCreate(content="a" * 10000).content) == 10000
    with pytest.raises(ValidationError):
        IdeaCreate(content="a" * 10001)


def test_idea_url_optional_and_checked() -> None:
    assert IdeaCreate(content="Ý", url="   ").url is None
    with pytest.raises(ValidationError):
        IdeaCreate(content="Ý", url="abc")


def test_idea_update_is_partial() -> None:
    with pytest.raises(ValidationError):
        IdeaUpdate(content=None)
    assert IdeaUpdate(url=None).model_dump(exclude_unset=True) == {"url": None}
    assert IdeaUpdate().model_dump(exclude_unset=True) == {}


def test_series_create_limits() -> None:
    assert SeriesCreate(title=" Chuỗi ").title == "Chuỗi"
    with pytest.raises(ValidationError):
        SeriesCreate(title="   ")
    assert SeriesCreate(title="x", event="e" * 200).event == "e" * 200
    with pytest.raises(ValidationError):
        SeriesCreate(title="x", event="e" * 201)
    assert SeriesCreate(title="x", audience="   ").audience is None


def test_series_update_is_partial() -> None:
    with pytest.raises(ValidationError):
        SeriesUpdate(title=None)
    assert SeriesUpdate(event=None).model_dump(exclude_unset=True) == {"event": None}
    assert SeriesUpdate().model_dump(exclude_unset=True) == {}


def test_ids_must_be_at_least_one() -> None:
    with pytest.raises(ValidationError):
        VariantInput(fanpage_id=0)
    with pytest.raises(ValidationError):
        PostCreate(title="Bài", series_id=0)
    with pytest.raises(ValidationError):
        PostCreate(title="Bài", idea_id=0)
    with pytest.raises(ValidationError):
        VariantAdd(fanpage_id=0)
    with pytest.raises(ValidationError):
        OrderInput(post_ids=[0])


def test_variant_input_defaults() -> None:
    variant = VariantInput(fanpage_id=1)
    assert (variant.type, variant.body, variant.hooks, variant.asset_ids) == ("text", "", [], [])


def test_variant_input_rejects_unknown_type() -> None:
    with pytest.raises(ValidationError):
        VariantInput(fanpage_id=1, type="story")


def test_variant_body_keeps_line_breaks_and_limits() -> None:
    body = VariantInput(fanpage_id=1, body="  dòng 1\n\ndòng 2  ").body
    assert body == "dòng 1\n\ndòng 2"
    assert len(VariantInput(fanpage_id=1, body="a" * 10000).body) == 10000
    with pytest.raises(ValidationError):
        VariantInput(fanpage_id=1, body="a" * 10001)


def test_hooks_drop_blank_and_duplicates_keep_order() -> None:
    variant = VariantInput(fanpage_id=1, hooks=["  A  ", "", "B", "A", "   "])
    assert variant.hooks == ["A", "B"]


def test_hooks_limits() -> None:
    assert len(VariantInput(fanpage_id=1, hooks=[f"H{i}" for i in range(10)]).hooks) == 10
    with pytest.raises(ValidationError):
        VariantInput(fanpage_id=1, hooks=[f"H{i}" for i in range(11)])
    assert VariantInput(fanpage_id=1, hooks=["h" * 500]).hooks == ["h" * 500]
    with pytest.raises(ValidationError):
        VariantInput(fanpage_id=1, hooks=["h" * 501])


def test_asset_ids_unique_and_limited() -> None:
    with pytest.raises(ValidationError, match="Không được gửi trùng tài nguyên"):
        VariantInput(fanpage_id=1, asset_ids=[3, 3])
    assert VariantInput(fanpage_id=1, asset_ids=list(range(1, 11))).asset_ids == list(range(1, 11))
    with pytest.raises(ValidationError):
        VariantInput(fanpage_id=1, asset_ids=list(range(1, 12)))


def test_post_create_allows_one_variant_per_fanpage() -> None:
    with pytest.raises(ValidationError, match="Mỗi fanpage chỉ có một bản trong bài"):
        PostCreate(
            title="Bài",
            variants=[VariantInput(fanpage_id=1), VariantInput(fanpage_id=1, body="b")],
        )
    with pytest.raises(ValidationError):
        PostCreate(title="Bài", variants=[VariantInput(fanpage_id=i) for i in range(1, 22)])
    full = PostCreate(title="Bài", variants=[VariantInput(fanpage_id=i) for i in range(1, 21)])
    assert len(full.variants) == 20


def test_post_create_title_required() -> None:
    with pytest.raises(ValidationError):
        PostCreate(title="  ")
    assert PostCreate(title="Bài").variants == []


def test_post_update_null_series_removes_from_series() -> None:
    with pytest.raises(ValidationError):
        PostUpdate(title=None)
    assert PostUpdate(series_id=None).model_dump(exclude_unset=True) == {"series_id": None}
    assert PostUpdate().model_dump(exclude_unset=True) == {}


def test_variant_update_requires_all_fields_but_chosen_hook() -> None:
    assert _variant_update().chosen_hook is None
    full = {"revision": 0, "type": "text", "body": "b", "hooks": [], "asset_ids": []}
    for field in full:
        with pytest.raises(ValidationError):
            VariantUpdate(**{key: value for key, value in full.items() if key != field})


def test_variant_update_chosen_hook_stripped_and_in_hooks() -> None:
    assert _variant_update(hooks=["A"], chosen_hook="  A  ").chosen_hook == "A"
    assert _variant_update(chosen_hook="   ").chosen_hook is None
    with pytest.raises(ValidationError, match="Câu mở đầu đã chọn không có trong danh sách"):
        _variant_update(hooks=["A"], chosen_hook="B")


def test_variant_update_revision_not_negative() -> None:
    with pytest.raises(ValidationError):
        _variant_update(revision=-1)


def test_order_input_rejects_duplicate_posts() -> None:
    assert OrderInput(post_ids=[2, 1]).post_ids == [2, 1]
    with pytest.raises(ValidationError, match="Không được gửi trùng bài"):
        OrderInput(post_ids=[1, 1])


def test_asset_update_cleans_tags_and_requires_them() -> None:
    assert AssetUpdate(tags=[" bìa ", "", "bìa", "sale"]).tags == ["bìa", "sale"]
    assert AssetUpdate(tags=[]).tags == []
    with pytest.raises(ValidationError):
        AssetUpdate()
    with pytest.raises(ValidationError):
        AssetUpdate(tags=[f"t{i}" for i in range(21)])
    assert AssetUpdate(tags=["t" * 50]).tags == ["t" * 50]
    with pytest.raises(ValidationError):
        AssetUpdate(tags=["t" * 51])


def test_summary_status_is_a_literal() -> None:
    with pytest.raises(ValidationError):
        VariantSummary(id=1, fanpage_id=1, fanpage_name="Page", type="text", status="published")


def test_output_shapes() -> None:
    assert "file_path" not in AssetOut.model_fields
    assert "post_count" in SeriesOut.model_fields
    assert SeriesOut.model_fields["source"].annotation == Literal["user", "mcp"]
    assert IdeaOut.model_fields["source"].annotation == Literal["user", "mcp"]
    assert PostSummary.model_fields["variants"].annotation == list[VariantSummary]
    assert PostDetail.model_fields["variants"].annotation == list[VariantOut]

import re
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    PlainSerializer,
    ValidationInfo,
    WithJsonSchema,
    field_validator,
)


def _strip(value: Any) -> Any:
    return value.strip() if isinstance(value, str) else value


def _require_text(value: Any) -> Any:
    value = _strip(value)
    if value == "":
        raise ValueError("Không được để trống")
    return value


def _blank_to_none(value: Any) -> Any:
    value = _strip(value)
    if value == "":
        return None
    return value


def _drop_blank_items(value: Any) -> Any:
    if not isinstance(value, list):
        return value
    items = [_strip(item) for item in value]
    return [item for item in items if item != ""]


def _within(limit: int) -> AfterValidator:
    def check(value: str | None) -> str | None:
        if value is not None and len(value) > limit:
            raise ValueError(f"Tối đa {limit} ký tự")
        return value

    return AfterValidator(check)


def _check_url(value: str | None) -> str | None:
    if value is None:
        return None
    if len(value) > 2048:
        raise ValueError("URL tối đa 2048 ký tự")
    if any(char.isspace() for char in value):
        raise ValueError("URL không được chứa khoảng trắng")
    message = "URL phải bắt đầu bằng http:// hoặc https:// và có tên miền"
    try:
        parts = urlsplit(value)
        hostname = parts.hostname
    except ValueError:
        raise ValueError(message) from None
    if parts.scheme not in ("http", "https") or not hostname:
        raise ValueError(message)
    return value


def _check_hex(value: str) -> str:
    if not re.fullmatch(r"#[0-9A-Fa-f]{6}", value):
        raise ValueError("Mã màu phải có dạng #RRGGBB")
    return value


def _reject_null(value: Any) -> Any:
    if value is None:
        raise ValueError("Không được để trống")
    return value


def _utc_iso(value: datetime) -> str:
    if value.tzinfo is not None:
        value = value.astimezone(UTC).replace(tzinfo=None)
    return value.isoformat() + "Z"


# Required text: stripped, at least one character.
Name = Annotated[str, BeforeValidator(_require_text), _within(200)]
LongRequiredText = Annotated[str, BeforeValidator(_require_text), _within(10000)]
# Optional text: stripped, a blank string becomes None.
LongOptionalText = Annotated[str | None, BeforeValidator(_blank_to_none), _within(10000)]
OptionalUrl = Annotated[str | None, BeforeValidator(_blank_to_none), AfterValidator(_check_url)]
RequiredUrl = Annotated[str, BeforeValidator(_require_text), AfterValidator(_check_url)]

ProfileText = Annotated[str, BeforeValidator(_strip), _within(5000)]
ProfileList = Annotated[
    list[ProfileText],
    BeforeValidator(_drop_blank_items),
    Field(max_length=50),
]

UtcDatetime = Annotated[
    datetime,
    PlainSerializer(_utc_iso, return_type=str, when_used="json"),
    WithJsonSchema({"type": "string", "format": "date-time"}),
]


def _clean_items(value: Any) -> Any:
    if not isinstance(value, list):
        return value
    cleaned: list[Any] = []
    for item in value:
        item = _strip(item)
        if item == "" or item in cleaned:
            continue
        cleaned.append(item)
    return cleaned


def _unique_ids(message: str) -> AfterValidator:
    def check(value: list[int]) -> list[int]:
        if len(set(value)) != len(value):
            raise ValueError(message)
        return value

    return AfterValidator(check)


PositiveId = Annotated[int, Field(ge=1)]
PostKind = Literal["text", "photo", "video", "reel"]
VariantStatus = Literal["draft", "approved"]
# Body keeps its line breaks; only the ends are trimmed. It may be empty.
Body = Annotated[str, BeforeValidator(_strip), _within(10000)]
Hooks = Annotated[
    list[Annotated[str, _within(500)]],
    BeforeValidator(_clean_items),
    Field(max_length=10),
]
AssetIds = Annotated[
    list[PositiveId],
    Field(max_length=10),
    _unique_ids("Không được gửi trùng tài nguyên"),
]
PostIds = Annotated[list[PositiveId], _unique_ids("Không được gửi trùng bài")]
Tags = Annotated[
    list[Annotated[str, _within(50)]],
    BeforeValidator(_clean_items),
    Field(max_length=20),
]
ShortOptionalText = Annotated[str | None, BeforeValidator(_blank_to_none), _within(200)]
ChosenHook = Annotated[str | None, BeforeValidator(_blank_to_none), _within(500)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Trait(Strict):
    adjective: ProfileText = ""
    explanation: ProfileText = ""


class Audience(Strict):
    description: ProfileText = ""
    pains: ProfileList = []
    desires: ProfileList = []


class Voice(Strict):
    description: ProfileText = ""
    pronouns: ProfileText = ""
    do: ProfileList = []
    dont: ProfileList = []
    samples: ProfileList = []


class Color(Strict):
    hex: Annotated[str, BeforeValidator(_strip), AfterValidator(_check_hex)]
    role: Literal["primary", "secondary", "accent"]


class ProfileContent(Strict):
    summary: ProfileText = ""
    audiences: list[Audience] = Field(default=[], max_length=20)
    differentiators: ProfileList = []
    personality: list[Trait] = Field(default=[], max_length=5)
    voice: Voice = Voice()
    colors: list[Color] = Field(default=[], max_length=20)
    language: ProfileText = "vi"
    prohibitions: ProfileList = []
    needs_confirmation: ProfileList = []


def missing_for_apply(content: ProfileContent) -> list[str]:
    missing = []
    if not content.summary:
        missing.append("summary")
    if not any(audience.description for audience in content.audiences):
        missing.append("audiences")
    if not content.voice.description:
        missing.append("voice")
    if not content.language:
        missing.append("language")
    if len(content.personality) in (1, 2):
        missing.append("personality")
    return missing


class ProductCreate(Strict):
    name: Name
    description: LongOptionalText = None
    url: OptionalUrl = None


class ProductUpdate(Strict):
    name: Name | None = None
    description: LongOptionalText = None
    url: OptionalUrl = None

    check_name_not_null = field_validator("name", mode="before")(_reject_null)


class FanpageCreate(Strict):
    name: Name
    url: RequiredUrl
    notes: LongOptionalText = None


class FanpageUpdate(Strict):
    name: Name | None = None
    url: RequiredUrl | None = None
    notes: LongOptionalText = None

    check_name_not_null = field_validator("name", mode="before")(_reject_null)
    check_url_not_null = field_validator("url", mode="before")(_reject_null)


class LinkInput(Strict):
    goal: LongRequiredText
    audience: LongOptionalText = None


class DraftInput(Strict):
    content: ProfileContent
    revision: int = Field(ge=0)


class RevisionInput(Strict):
    revision: int = Field(ge=0)


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class ProductOut(Out):
    id: int
    name: str
    description: str | None
    url: str | None
    archived_at: UtcDatetime | None
    created_at: UtcDatetime
    updated_at: UtcDatetime


class FanpageOut(Out):
    id: int
    name: str
    url: str
    notes: str | None
    archived_at: UtcDatetime | None
    created_at: UtcDatetime
    updated_at: UtcDatetime


class ProfileOut(Out):
    id: int
    product_id: int
    version: int | None
    status: Literal["draft", "active", "old"]
    source: Literal["user", "mcp"]
    revision: int
    content: ProfileContent
    applied_at: UtcDatetime | None
    created_at: UtcDatetime
    updated_at: UtcDatetime


class ProfileState(BaseModel):
    draft: ProfileOut | None
    active: ProfileOut | None


class LinkOut(Out):
    fanpage: FanpageOut
    goal: str
    audience: str | None


class ActivityOut(Out):
    id: int
    actor: Literal["user", "mcp"]
    action: str
    entity_type: str
    entity_id: int
    details: dict[str, Any] | None
    created_at: UtcDatetime


class ActivityPage(BaseModel):
    items: list[ActivityOut]
    next_before_id: int | None


class ErrorResponse(BaseModel):
    code: str
    message: str
    details: dict[str, Any] | None


class HealthOut(BaseModel):
    status: Literal["ok"]


class McpConfigOut(BaseModel):
    command: str
    args: list[str]
    json_text: str


class IdeaCreate(Strict):
    content: LongRequiredText
    url: OptionalUrl = None


class IdeaUpdate(Strict):
    content: LongRequiredText | None = None
    url: OptionalUrl = None

    check_content_not_null = field_validator("content", mode="before")(_reject_null)


class SeriesCreate(Strict):
    title: Name
    event: ShortOptionalText = None
    audience: LongOptionalText = None
    storyline: LongOptionalText = None


class SeriesUpdate(Strict):
    title: Name | None = None
    event: ShortOptionalText = None
    audience: LongOptionalText = None
    storyline: LongOptionalText = None

    check_title_not_null = field_validator("title", mode="before")(_reject_null)


class VariantInput(Strict):
    fanpage_id: PositiveId
    type: PostKind = "text"
    body: Body = ""
    hooks: Hooks = []
    asset_ids: AssetIds = []


def _one_variant_per_fanpage(variants: list[VariantInput]) -> list[VariantInput]:
    fanpage_ids = [variant.fanpage_id for variant in variants]
    if len(set(fanpage_ids)) != len(fanpage_ids):
        raise ValueError("Mỗi fanpage chỉ có một bản trong bài")
    return variants


Variants = Annotated[
    list[VariantInput],
    Field(max_length=20),
    AfterValidator(_one_variant_per_fanpage),
]


class PostCreate(Strict):
    title: Name
    series_id: PositiveId | None = None
    idea_id: PositiveId | None = None
    variants: Variants = []


class PostUpdate(Strict):
    title: Name | None = None
    series_id: PositiveId | None = None

    check_title_not_null = field_validator("title", mode="before")(_reject_null)


class VariantAdd(Strict):
    fanpage_id: PositiveId
    copy_from: PositiveId | None = None


class VariantUpdate(Strict):
    revision: int = Field(ge=0)
    type: PostKind
    body: Body
    hooks: Hooks
    chosen_hook: ChosenHook = None
    asset_ids: AssetIds

    @field_validator("chosen_hook")
    @classmethod
    def check_chosen_hook_in_hooks(cls, value: str | None, info: ValidationInfo) -> str | None:
        hooks = info.data.get("hooks")
        if value is not None and hooks is not None and value not in hooks:
            raise ValueError("Câu mở đầu đã chọn không có trong danh sách")
        return value


class OrderInput(Strict):
    post_ids: PostIds


class AssetUpdate(Strict):
    tags: Tags


class IdeaOut(Out):
    id: int
    product_id: int
    content: str
    url: str | None
    source: Literal["user", "mcp"]
    archived_at: UtcDatetime | None
    created_at: UtcDatetime
    updated_at: UtcDatetime


class SeriesOut(Out):
    id: int
    product_id: int
    title: str
    event: str | None
    audience: str | None
    storyline: str | None
    source: Literal["user", "mcp"]
    post_count: int
    archived_at: UtcDatetime | None
    created_at: UtcDatetime
    updated_at: UtcDatetime


class AssetOut(Out):
    id: int
    product_id: int
    type: Literal["image", "video"]
    original_name: str
    mime: str
    size_bytes: int
    width: int
    height: int
    duration_ms: int | None
    tags: list[str]
    archived_at: UtcDatetime | None
    created_at: UtcDatetime
    updated_at: UtcDatetime


class VariantOut(Out):
    id: int
    post_id: int
    fanpage: FanpageOut
    type: PostKind
    body: str
    hooks: list[str]
    chosen_hook: str | None
    text: str
    status: VariantStatus
    revision: int
    assets: list[AssetOut]
    missing: list[str]
    approved_at: UtcDatetime | None
    created_at: UtcDatetime
    updated_at: UtcDatetime


class VariantSummary(Out):
    id: int
    fanpage_id: int
    fanpage_name: str
    type: PostKind
    status: VariantStatus


class PostSummary(Out):
    id: int
    product_id: int
    series_id: int | None
    series_title: str | None
    idea_id: int | None
    position: int
    title: str
    source: Literal["user", "mcp"]
    variants: list[VariantSummary]
    archived_at: UtcDatetime | None
    created_at: UtcDatetime
    updated_at: UtcDatetime


class PostDetail(PostSummary):
    variants: list[VariantOut]


class RevisionOut(Out):
    id: int
    body: str
    chosen_hook: str | None
    source: Literal["user", "mcp"]
    created_at: UtcDatetime


class SimilarOut(Out):
    post_id: int
    post_title: str
    variant_id: int
    fanpage_name: str
    percent: int
    archived: bool


class VoiceExample(Out):
    post_title: str
    fanpage_name: str
    claude_wrote: str | None
    user_approved: str

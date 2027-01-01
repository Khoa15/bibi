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
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("URL phải bắt đầu bằng http:// hoặc https:// và có tên miền")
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


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Trait(Strict):
    adjective: ProfileText = ""
    explanation: ProfileText = ""


class Audience(Strict):
    description: ProfileText = ""
    pains: ProfileList = Field(default_factory=list)
    desires: ProfileList = Field(default_factory=list)


class Voice(Strict):
    description: ProfileText = ""
    pronouns: ProfileText = ""
    do: ProfileList = Field(default_factory=list)
    dont: ProfileList = Field(default_factory=list)
    samples: ProfileList = Field(default_factory=list)


class Color(Strict):
    hex: Annotated[str, BeforeValidator(_strip), AfterValidator(_check_hex)]
    role: Literal["primary", "secondary", "accent"]


class ProfileContent(Strict):
    summary: ProfileText = ""
    audiences: list[Audience] = Field(default_factory=list, max_length=20)
    differentiators: ProfileList = Field(default_factory=list)
    personality: list[Trait] = Field(default_factory=list, max_length=5)
    voice: Voice = Field(default_factory=Voice)
    colors: list[Color] = Field(default_factory=list, max_length=20)
    language: ProfileText = "vi"
    prohibitions: ProfileList = Field(default_factory=list)
    needs_confirmation: ProfileList = Field(default_factory=list)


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

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    BigInteger,
    Computed,
    ForeignKey,
    Integer,
    PrimaryKeyConstraint,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.mysql import DATETIME, JSON, ENUM
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


class ProfileStatus(StrEnum):
    DRAFT = "draft"
    ACTIVE = "active"
    OLD = "old"


class Source(StrEnum):
    USER = "user"
    MCP = "mcp"


class PostType(StrEnum):
    TEXT = "text"
    PHOTO = "photo"
    VIDEO = "video"
    REEL = "reel"


class VariantStatus(StrEnum):
    DRAFT = "draft"
    APPROVED = "approved"


class AssetType(StrEnum):
    IMAGE = "image"
    VIDEO = "video"


def _enum(enum_cls: type[StrEnum]) -> ENUM:
    return ENUM(*[member.value for member in enum_cls], name=enum_cls.__name__.lower())


class Base(DeclarativeBase):
    pass


class Product(Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(String(2048))
    profile_revision: Mapped[int] = mapped_column(Integer, default=0)
    archived_at: Mapped[datetime | None] = mapped_column(DATETIME(fsp=6))
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow, onupdate=utcnow)


class ProductProfile(Base):
    __tablename__ = "product_profiles"
    __table_args__ = (
        UniqueConstraint("product_id", "version", name="uq_product_profiles_product_id_version"),
        UniqueConstraint("product_id", "live_key", name="uq_product_profiles_product_id_live_key"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("products.id", name="fk_product_profiles_product_id_products", ondelete="RESTRICT"),
    )
    version: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[ProfileStatus] = mapped_column(_enum(ProfileStatus))
    content: Mapped[dict[str, Any]] = mapped_column(JSON)
    revision: Mapped[int] = mapped_column(Integer)
    source: Mapped[Source] = mapped_column(_enum(Source))
    live_key: Mapped[str | None] = mapped_column(
        String(6),
        Computed("CASE WHEN status IN ('draft','active') THEN status END", persisted=True),
    )
    applied_at: Mapped[datetime | None] = mapped_column(DATETIME(fsp=6))
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow, onupdate=utcnow)


class Fanpage(Base):
    __tablename__ = "fanpages"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(200))
    url: Mapped[str] = mapped_column(String(2048))
    notes: Mapped[str | None] = mapped_column(Text)
    archived_at: Mapped[datetime | None] = mapped_column(DATETIME(fsp=6))
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow, onupdate=utcnow)


class ProductFanpage(Base):
    __tablename__ = "product_fanpages"
    __table_args__ = (
        UniqueConstraint("product_id", "fanpage_id", name="uq_product_fanpages_product_id_fanpage_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("products.id", name="fk_product_fanpages_product_id_products", ondelete="RESTRICT"),
    )
    fanpage_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("fanpages.id", name="fk_product_fanpages_fanpage_id_fanpages", ondelete="RESTRICT"),
    )
    goal: Mapped[str] = mapped_column(Text)
    audience: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow, onupdate=utcnow)


class ActivityLog(Base):
    __tablename__ = "activity_log"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    actor: Mapped[Source] = mapped_column(_enum(Source))
    action: Mapped[str] = mapped_column(String(100))
    entity_type: Mapped[str] = mapped_column(String(100))
    entity_id: Mapped[int] = mapped_column(BigInteger)
    details: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)


class Idea(Base):
    __tablename__ = "ideas"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("products.id", name="fk_ideas_product_id_products", ondelete="RESTRICT"),
    )
    content: Mapped[str] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(String(2048))
    source: Mapped[Source] = mapped_column(_enum(Source))
    archived_at: Mapped[datetime | None] = mapped_column(DATETIME(fsp=6))
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow, onupdate=utcnow)


class Series(Base):
    __tablename__ = "series"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("products.id", name="fk_series_product_id_products", ondelete="RESTRICT"),
    )
    title: Mapped[str] = mapped_column(String(200))
    event: Mapped[str | None] = mapped_column(String(200))
    audience: Mapped[str | None] = mapped_column(Text)
    storyline: Mapped[str | None] = mapped_column(Text)
    source: Mapped[Source] = mapped_column(_enum(Source))
    archived_at: Mapped[datetime | None] = mapped_column(DATETIME(fsp=6))
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow, onupdate=utcnow)


class Post(Base):
    __tablename__ = "posts"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("products.id", name="fk_posts_product_id_products", ondelete="RESTRICT"),
    )
    series_id: Mapped[int | None] = mapped_column(
        BigInteger,
        ForeignKey("series.id", name="fk_posts_series_id_series", ondelete="RESTRICT"),
    )
    idea_id: Mapped[int | None] = mapped_column(
        BigInteger,
        ForeignKey("ideas.id", name="fk_posts_idea_id_ideas", ondelete="RESTRICT"),
    )
    position: Mapped[int] = mapped_column(Integer, default=0)
    title: Mapped[str] = mapped_column(String(200))
    source: Mapped[Source] = mapped_column(_enum(Source))
    archived_at: Mapped[datetime | None] = mapped_column(DATETIME(fsp=6))
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow, onupdate=utcnow)


class PostVariant(Base):
    __tablename__ = "post_variants"
    __table_args__ = (
        UniqueConstraint("post_id", "fanpage_id", name="uq_post_variants_post_id_fanpage_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    post_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("posts.id", name="fk_post_variants_post_id_posts", ondelete="RESTRICT"),
    )
    fanpage_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("fanpages.id", name="fk_post_variants_fanpage_id_fanpages", ondelete="RESTRICT"),
    )
    type: Mapped[PostType] = mapped_column(_enum(PostType))
    body: Mapped[str] = mapped_column(Text)
    hooks: Mapped[list[str]] = mapped_column(JSON)
    chosen_hook: Mapped[str | None] = mapped_column(Text)
    status: Mapped[VariantStatus] = mapped_column(_enum(VariantStatus))
    revision: Mapped[int] = mapped_column(Integer)
    approved_at: Mapped[datetime | None] = mapped_column(DATETIME(fsp=6))
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow, onupdate=utcnow)


class PostRevision(Base):
    __tablename__ = "post_revisions"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    post_variant_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey(
            "post_variants.id",
            name="fk_post_revisions_post_variant_id_post_variants",
            ondelete="RESTRICT",
        ),
    )
    body: Mapped[str] = mapped_column(Text)
    chosen_hook: Mapped[str | None] = mapped_column(Text)
    source: Mapped[Source] = mapped_column(_enum(Source))
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)


class Asset(Base):
    __tablename__ = "assets"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("products.id", name="fk_assets_product_id_products", ondelete="RESTRICT"),
    )
    type: Mapped[AssetType] = mapped_column(_enum(AssetType))
    file_path: Mapped[str] = mapped_column(String(255), unique=True)
    original_name: Mapped[str] = mapped_column(String(255))
    mime: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    tags: Mapped[list[str]] = mapped_column(JSON)
    archived_at: Mapped[datetime | None] = mapped_column(DATETIME(fsp=6))
    created_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DATETIME(fsp=6), default=utcnow, onupdate=utcnow)


class PostVariantAsset(Base):
    __tablename__ = "post_variant_assets"
    __table_args__ = (PrimaryKeyConstraint("post_variant_id", "asset_id"),)

    post_variant_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey(
            "post_variants.id",
            name="fk_post_variant_assets_post_variant_id_post_variants",
            ondelete="RESTRICT",
        ),
    )
    asset_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("assets.id", name="fk_post_variant_assets_asset_id_assets", ondelete="RESTRICT"),
    )
    position: Mapped[int] = mapped_column(Integer)

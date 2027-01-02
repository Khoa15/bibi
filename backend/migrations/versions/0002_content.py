"""content tables

Revision ID: 0002
Revises: 0001
Create Date: 2027-01-01 00:00:00

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UTC_DATETIME = mysql.DATETIME(fsp=6)
SOURCE = mysql.ENUM("user", "mcp", name="source")


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", UTC_DATETIME, nullable=False),
        sa.Column("updated_at", UTC_DATETIME, nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "ideas",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("product_id", sa.BigInteger(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("url", sa.String(length=2048), nullable=True),
        sa.Column("source", SOURCE, nullable=False),
        sa.Column("archived_at", UTC_DATETIME, nullable=True),
        *_timestamps(),
        sa.ForeignKeyConstraint(
            ["product_id"], ["products.id"], name="fk_ideas_product_id_products", ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "series",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("product_id", sa.BigInteger(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("event", sa.String(length=200), nullable=True),
        sa.Column("audience", sa.Text(), nullable=True),
        sa.Column("storyline", sa.Text(), nullable=True),
        sa.Column("source", SOURCE, nullable=False),
        sa.Column("archived_at", UTC_DATETIME, nullable=True),
        *_timestamps(),
        sa.ForeignKeyConstraint(
            ["product_id"], ["products.id"], name="fk_series_product_id_products", ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "posts",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("product_id", sa.BigInteger(), nullable=False),
        sa.Column("series_id", sa.BigInteger(), nullable=True),
        sa.Column("idea_id", sa.BigInteger(), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("source", SOURCE, nullable=False),
        sa.Column("archived_at", UTC_DATETIME, nullable=True),
        *_timestamps(),
        sa.ForeignKeyConstraint(
            ["product_id"], ["products.id"], name="fk_posts_product_id_products", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["series_id"], ["series.id"], name="fk_posts_series_id_series", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["idea_id"], ["ideas.id"], name="fk_posts_idea_id_ideas", ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "post_variants",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("post_id", sa.BigInteger(), nullable=False),
        sa.Column("fanpage_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "type",
            mysql.ENUM("text", "photo", "video", "reel", name="posttype"),
            nullable=False,
        ),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("hooks", sa.JSON(), nullable=False),
        sa.Column("chosen_hook", sa.Text(), nullable=True),
        sa.Column("status", mysql.ENUM("draft", "approved", name="variantstatus"), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("approved_at", UTC_DATETIME, nullable=True),
        *_timestamps(),
        sa.ForeignKeyConstraint(
            ["post_id"], ["posts.id"], name="fk_post_variants_post_id_posts", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["fanpage_id"],
            ["fanpages.id"],
            name="fk_post_variants_fanpage_id_fanpages",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("post_id", "fanpage_id", name="uq_post_variants_post_id_fanpage_id"),
    )
    op.create_table(
        "post_revisions",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("post_variant_id", sa.BigInteger(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("chosen_hook", sa.Text(), nullable=True),
        sa.Column("source", SOURCE, nullable=False),
        sa.Column("created_at", UTC_DATETIME, nullable=False),
        sa.ForeignKeyConstraint(
            ["post_variant_id"],
            ["post_variants.id"],
            name="fk_post_revisions_post_variant_id_post_variants",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "assets",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("product_id", sa.BigInteger(), nullable=False),
        sa.Column("type", mysql.ENUM("image", "video", name="assettype"), nullable=False),
        sa.Column("file_path", sa.String(length=255), nullable=False),
        sa.Column("original_name", sa.String(length=255), nullable=False),
        sa.Column("mime", sa.String(length=100), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("tags", sa.JSON(), nullable=False),
        sa.Column("archived_at", UTC_DATETIME, nullable=True),
        *_timestamps(),
        sa.ForeignKeyConstraint(
            ["product_id"], ["products.id"], name="fk_assets_product_id_products", ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("file_path", name="uq_assets_file_path"),
    )
    op.create_table(
        "post_variant_assets",
        sa.Column("post_variant_id", sa.BigInteger(), nullable=False),
        sa.Column("asset_id", sa.BigInteger(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["post_variant_id"],
            ["post_variants.id"],
            name="fk_post_variant_assets_post_variant_id_post_variants",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["asset_id"],
            ["assets.id"],
            name="fk_post_variant_assets_asset_id_assets",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("post_variant_id", "asset_id"),
    )


def downgrade() -> None:
    op.drop_table("post_variant_assets")
    op.drop_table("assets")
    op.drop_table("post_revisions")
    op.drop_table("post_variants")
    op.drop_table("posts")
    op.drop_table("series")
    op.drop_table("ideas")

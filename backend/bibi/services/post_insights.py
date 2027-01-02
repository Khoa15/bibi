from sqlalchemy import select
from sqlalchemy.orm import Session

from bibi.content_rules import SIMILAR_THRESHOLD, full_text, similarity
from bibi.models import Fanpage, Post, PostRevision, PostVariant, Source, VariantStatus
from bibi.schemas import SimilarOut, VoiceExample
from bibi.services import products
from bibi.services.posts import _post, _variant

SIMILAR_LIMIT = 5


def similar(session: Session, variant_id: int) -> list[SimilarOut]:
    variant = _variant(session, variant_id)
    return _rank_similar(session, _post(session, variant.post_id), [variant])


def similar_for_post(session: Session, post_id: int) -> list[SimilarOut]:
    post = _post(session, post_id)
    variants = session.scalars(
        select(PostVariant).where(PostVariant.post_id == post.id).order_by(PostVariant.id)
    ).all()
    return _rank_similar(session, post, variants)


def _rank_similar(session: Session, post: Post, sources: list[PostVariant]) -> list[SimilarOut]:
    source_texts = [full_text(variant.chosen_hook, variant.body) for variant in sources]
    if not source_texts:
        return []
    rows = session.execute(
        select(PostVariant, Post.title, Post.archived_at, Fanpage.name)
        .join(Post, Post.id == PostVariant.post_id)
        .join(Fanpage, Fanpage.id == PostVariant.fanpage_id)
        .where(Post.product_id == post.product_id, Post.id != post.id)
        .order_by(PostVariant.id)
    ).all()
    best: dict[int, tuple[float, SimilarOut]] = {}
    for other, title, archived_at, fanpage_name in rows:
        other_text = full_text(other.chosen_hook, other.body)
        score = max(similarity(text, other_text) for text in source_texts)
        if score < SIMILAR_THRESHOLD:
            continue
        if other.post_id in best and best[other.post_id][0] >= score:
            continue
        best[other.post_id] = (
            score,
            SimilarOut(
                post_id=other.post_id,
                post_title=title,
                variant_id=other.id,
                fanpage_name=fanpage_name,
                percent=round(score * 100),
                archived=archived_at is not None,
            ),
        )
    ranked = sorted(best.values(), key=lambda item: (-item[0], item[1].post_id))
    return [item for _, item in ranked[:SIMILAR_LIMIT]]


def _latest_claude_texts(session: Session, variant_ids: list[int]) -> dict[int, str]:
    if not variant_ids:
        return {}
    rows = session.scalars(
        select(PostRevision)
        .where(
            PostRevision.post_variant_id.in_(variant_ids),
            PostRevision.source == Source.MCP,
        )
        .order_by(PostRevision.created_at.desc(), PostRevision.id.desc())
    ).all()
    texts: dict[int, str] = {}
    for row in rows:
        texts.setdefault(row.post_variant_id, full_text(row.chosen_hook, row.body))
    return texts


def voice_examples(
    session: Session,
    product_id: int,
    fanpage_id: int | None = None,
    limit: int = 10,
) -> list[VoiceExample]:
    products.get(session, product_id)
    statement = (
        select(PostVariant, Post.title, Fanpage.name)
        .join(Post, Post.id == PostVariant.post_id)
        .join(Fanpage, Fanpage.id == PostVariant.fanpage_id)
        .where(
            Post.product_id == product_id,
            Post.archived_at.is_(None),
            PostVariant.status == VariantStatus.APPROVED,
        )
    )
    if fanpage_id is not None:
        statement = statement.where(PostVariant.fanpage_id == fanpage_id)
    rows = session.execute(
        statement.order_by(PostVariant.approved_at.desc(), PostVariant.id.desc()).limit(limit)
    ).all()
    claude = _latest_claude_texts(session, [variant.id for variant, _, _ in rows])
    return [
        VoiceExample(
            post_title=title,
            fanpage_name=fanpage_name,
            claude_wrote=claude.get(variant.id),
            user_approved=full_text(variant.chosen_hook, variant.body),
        )
        for variant, title, fanpage_name in rows
    ]

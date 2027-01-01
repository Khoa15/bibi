from collections import defaultdict

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from bibi.content_rules import full_text, missing_for_approve
from bibi.errors import conflict, invalid, not_found
from bibi.models import (
    Asset,
    Fanpage,
    Post,
    PostRevision,
    PostVariant,
    PostVariantAsset,
    ProductFanpage,
    Series,
    Source,
    VariantStatus,
    utcnow,
)
from bibi.schemas import (
    AssetOut,
    FanpageOut,
    PostCreate,
    PostDetail,
    PostSummary,
    PostUpdate,
    RevisionOut,
    VariantAdd,
    VariantOut,
    VariantSummary,
    VariantUpdate,
)
from bibi.services import apply_changes, ideas, products, series
from bibi.services.activity import Actor, record

POST_ARCHIVED = "Bài đã lưu trữ, hãy khôi phục trước khi thay đổi"
POST_APPROVED = "Bài đã duyệt, hãy bỏ duyệt trước khi sửa"
DRAFT_CONFLICT = "Bản này đã thay đổi từ lúc bạn đọc, hãy tải lại"
VARIANT_EXISTS = "Fanpage này đã có bản của bài viết"
FANPAGE_ARCHIVED = "Fanpage đã lưu trữ, hãy khôi phục trước khi dùng"
FANPAGE_NOT_LINKED = "Fanpage chưa gắn vào sản phẩm, hãy gắn lại trên website trước khi dùng"
ASSET_ARCHIVED = "Tài nguyên đã lưu trữ, hãy khôi phục trước khi gắn"
NOT_READY = "Bản chưa đủ điều kiện duyệt"


def _post(session: Session, id: int, lock: bool = False) -> Post:
    statement = select(Post).where(Post.id == id).execution_options(populate_existing=True)
    if lock:
        statement = statement.with_for_update()
    post = session.scalar(statement)
    if post is None:
        raise not_found("post", id)
    return post


def _variant(session: Session, id: int, lock: bool = False) -> PostVariant:
    statement = (
        select(PostVariant).where(PostVariant.id == id).execution_options(populate_existing=True)
    )
    if lock:
        statement = statement.with_for_update()
    variant = session.scalar(statement)
    if variant is None:
        raise not_found("variant", id)
    return variant


def _fanpage(session: Session, id: int) -> Fanpage:
    fanpage = session.scalar(
        select(Fanpage).where(Fanpage.id == id).execution_options(populate_existing=True)
    )
    if fanpage is None:
        raise not_found("fanpage", id)
    return fanpage


def _locked_post(session: Session, id: int) -> Post:
    # Learn the product first, lock it, then read the post again under the lock.
    products.require_active(session, _post(session, id).product_id, lock=True)
    return _post(session, id, lock=True)


def _locked_variant(session: Session, id: int) -> tuple[PostVariant, Post]:
    post_id = _variant(session, id).post_id
    products.require_active(session, _post(session, post_id).product_id, lock=True)
    variant = _variant(session, id, lock=True)
    post = _post(session, variant.post_id)
    if post.archived_at is not None:
        raise conflict("post_archived", POST_ARCHIVED)
    return variant, post


def _check_revision(variant: PostVariant, revision: int) -> None:
    if revision != variant.revision:
        raise conflict("draft_conflict", DRAFT_CONFLICT, current_revision=variant.revision)


def _check_fanpage(session: Session, product_id: int, fanpage: Fanpage) -> None:
    if fanpage.archived_at is not None:
        raise conflict("fanpage_archived", FANPAGE_ARCHIVED)
    linked = session.scalar(
        select(ProductFanpage.id).where(
            ProductFanpage.product_id == product_id,
            ProductFanpage.fanpage_id == fanpage.id,
        )
    )
    if linked is None:
        raise conflict("fanpage_not_linked", FANPAGE_NOT_LINKED)


def _check_assets(
    session: Session, product_id: int, asset_ids: list[int], attached: set[int]
) -> None:
    if not asset_ids:
        return
    found = {
        asset.id: asset
        for asset in session.scalars(select(Asset).where(Asset.id.in_(asset_ids))).all()
    }
    for asset_id in asset_ids:
        asset = found.get(asset_id)
        if asset is None or asset.product_id != product_id:
            raise not_found("asset", asset_id)
        if asset.archived_at is not None and asset_id not in attached:
            raise conflict("asset_archived", ASSET_ARCHIVED)


def _assets_of(session: Session, variant_id: int) -> list[Asset]:
    statement = (
        select(Asset)
        .join(PostVariantAsset, PostVariantAsset.asset_id == Asset.id)
        .where(PostVariantAsset.post_variant_id == variant_id)
        .order_by(PostVariantAsset.position)
    )
    return list(session.scalars(statement).all())


def _set_assets(session: Session, variant_id: int, asset_ids: list[int]) -> None:
    session.execute(delete(PostVariantAsset).where(PostVariantAsset.post_variant_id == variant_id))
    session.add_all(
        PostVariantAsset(post_variant_id=variant_id, asset_id=asset_id, position=position)
        for position, asset_id in enumerate(asset_ids)
    )
    session.flush()


def _next_position(session: Session, series_id: int) -> int:
    # Archived posts count too, so a position is never handed out twice.
    largest = session.scalar(select(func.max(Post.position)).where(Post.series_id == series_id))
    return (largest or 0) + 1


def _post_details(post: Post, **extra: object) -> dict[str, object]:
    return {"name": post.title, "product_id": post.product_id, **extra}


def _variant_details(post: Post, fanpage: Fanpage, **extra: object) -> dict[str, object]:
    return {
        "name": post.title,
        "product_id": post.product_id,
        "fanpage_name": fanpage.name,
        **extra,
    }


def _insert_variant(
    session: Session,
    post_id: int,
    fanpage_id: int,
    kind: str,
    body: str,
    hooks: list[str],
    chosen_hook: str | None,
    asset_ids: list[int],
    source: Source,
) -> PostVariant:
    variant = PostVariant(
        post_id=post_id,
        fanpage_id=fanpage_id,
        type=kind,
        body=body,
        hooks=list(hooks),
        chosen_hook=chosen_hook,
        status=VariantStatus.DRAFT,
        revision=1,
        approved_at=None,
    )
    session.add(variant)
    session.flush()
    session.refresh(variant)
    _set_assets(session, variant.id, asset_ids)
    if full_text(chosen_hook, body):
        session.add(
            PostRevision(
                post_variant_id=variant.id,
                body=body,
                chosen_hook=chosen_hook,
                source=source,
            )
        )
        session.flush()
    return variant


def _text_source(session: Session, variant: PostVariant, actor: Actor) -> Source:
    # Source means who wrote the text, so a copy keeps the author of the newest history row.
    newest = session.scalar(
        select(PostRevision)
        .where(PostRevision.post_variant_id == variant.id)
        .order_by(PostRevision.created_at.desc(), PostRevision.id.desc())
        .limit(1)
    )
    return newest.source if newest is not None else Source(actor)


def _summaries(session: Session, rows: list[Post]) -> list[PostSummary]:
    if not rows:
        return []
    series_ids = {post.series_id for post in rows if post.series_id is not None}
    titles: dict[int, str] = {}
    if series_ids:
        titles = dict(
            session.execute(select(Series.id, Series.title).where(Series.id.in_(series_ids))).all()
        )
    variant_rows = session.execute(
        select(PostVariant, Fanpage.name)
        .join(Fanpage, Fanpage.id == PostVariant.fanpage_id)
        .where(PostVariant.post_id.in_([post.id for post in rows]))
        .order_by(Fanpage.name, PostVariant.id)
    ).all()
    by_post: dict[int, list[VariantSummary]] = defaultdict(list)
    for variant, fanpage_name in variant_rows:
        by_post[variant.post_id].append(
            VariantSummary(
                id=variant.id,
                fanpage_id=variant.fanpage_id,
                fanpage_name=fanpage_name,
                type=variant.type,
                status=variant.status,
            )
        )
    return [
        PostSummary(
            id=post.id,
            product_id=post.product_id,
            series_id=post.series_id,
            series_title=titles.get(post.series_id),
            idea_id=post.idea_id,
            position=post.position,
            title=post.title,
            source=post.source,
            variants=by_post[post.id],
            archived_at=post.archived_at,
            created_at=post.created_at,
            updated_at=post.updated_at,
        )
        for post in rows
    ]


def _variant_outs(session: Session, rows: list[tuple[PostVariant, Fanpage]]) -> list[VariantOut]:
    if not rows:
        return []
    asset_rows = session.execute(
        select(PostVariantAsset.post_variant_id, Asset)
        .join(Asset, Asset.id == PostVariantAsset.asset_id)
        .where(PostVariantAsset.post_variant_id.in_([variant.id for variant, _ in rows]))
        .order_by(PostVariantAsset.post_variant_id, PostVariantAsset.position)
    ).all()
    assets: dict[int, list[Asset]] = defaultdict(list)
    for variant_id, asset in asset_rows:
        assets[variant_id].append(asset)
    return [
        VariantOut(
            id=variant.id,
            post_id=variant.post_id,
            fanpage=FanpageOut.model_validate(fanpage),
            type=variant.type,
            body=variant.body,
            hooks=variant.hooks,
            chosen_hook=variant.chosen_hook,
            text=full_text(variant.chosen_hook, variant.body),
            status=variant.status,
            revision=variant.revision,
            assets=[AssetOut.model_validate(asset) for asset in assets[variant.id]],
            missing=missing_for_approve(
                variant.type,
                variant.body,
                variant.hooks,
                variant.chosen_hook,
                [asset.type for asset in assets[variant.id]],
            ),
            approved_at=variant.approved_at,
            created_at=variant.created_at,
            updated_at=variant.updated_at,
        )
        for variant, fanpage in rows
    ]


def _one_variant(session: Session, variant: PostVariant) -> VariantOut:
    return _variant_outs(session, [(variant, _fanpage(session, variant.fanpage_id))])[0]


def get_variant(session: Session, id: int) -> VariantOut:
    return _one_variant(session, _variant(session, id))


def list_all(
    session: Session,
    product_id: int,
    archived: bool = False,
    series_id: int | None = None,
) -> list[PostSummary]:
    products.get(session, product_id)
    statement = select(Post).where(Post.product_id == product_id)
    if archived:
        statement = statement.where(Post.archived_at.is_not(None))
    else:
        statement = statement.where(Post.archived_at.is_(None))
    if series_id is not None:
        if series.get(session, series_id).product_id != product_id:
            raise not_found("series", series_id)
        statement = statement.where(Post.series_id == series_id).order_by(Post.position, Post.id)
    else:
        statement = statement.order_by(Post.created_at.desc(), Post.id.desc())
    return _summaries(session, list(session.scalars(statement).all()))


def get(session: Session, id: int) -> PostDetail:
    post = _post(session, id)
    summary = _summaries(session, [post])[0].model_dump(exclude={"variants"})
    rows = session.execute(
        select(PostVariant, Fanpage)
        .join(Fanpage, Fanpage.id == PostVariant.fanpage_id)
        .where(PostVariant.post_id == post.id)
        .order_by(Fanpage.name, PostVariant.id)
    ).all()
    return PostDetail(**summary, variants=_variant_outs(session, list(rows)))


def create(session: Session, product_id: int, data: PostCreate, actor: Actor) -> PostDetail:
    products.require_active(session, product_id, lock=True)
    if data.series_id is not None:
        series.require_active(session, product_id, data.series_id)
    if data.idea_id is not None:
        ideas.require_active(session, product_id, data.idea_id)
    for variant in data.variants:
        _check_fanpage(session, product_id, _fanpage(session, variant.fanpage_id))
        _check_assets(session, product_id, variant.asset_ids, set())

    post = Post(
        product_id=product_id,
        series_id=data.series_id,
        idea_id=data.idea_id,
        position=_next_position(session, data.series_id) if data.series_id is not None else 0,
        title=data.title,
        source=Source(actor),
    )
    session.add(post)
    session.flush()
    for variant in data.variants:
        _insert_variant(
            session,
            post.id,
            variant.fanpage_id,
            variant.type,
            variant.body,
            variant.hooks,
            None,
            variant.asset_ids,
            Source(actor),
        )
    record(session, actor, "post.create", "post", post.id, _post_details(post))
    return get(session, post.id)


def update(session: Session, id: int, data: PostUpdate, actor: Actor) -> PostDetail:
    post = _locked_post(session, id)
    if post.archived_at is not None:
        raise conflict("post_archived", POST_ARCHIVED)
    values = data.model_dump(exclude_unset=True)
    changes: dict[str, object] = {}
    if "title" in values:
        changes["title"] = values["title"]
    new_series = values.get("series_id")
    if "series_id" in values and new_series != post.series_id:
        if new_series is None:
            changes.update(series_id=None, position=0)
        else:
            series.require_active(session, post.product_id, new_series)
            changes.update(series_id=new_series, position=_next_position(session, new_series))
    changed = apply_changes(post, changes)
    if changed:
        session.flush()
        session.refresh(post)
        record(
            session,
            actor,
            "post.update",
            "post",
            post.id,
            _post_details(post, fields=changed),
        )
    return get(session, post.id)


def archive(session: Session, id: int, actor: Actor) -> PostDetail:
    post = _locked_post(session, id)
    if post.archived_at is None:
        post.archived_at = utcnow()
        session.flush()
        session.refresh(post)
        record(session, actor, "post.archive", "post", post.id, _post_details(post))
    return get(session, post.id)


def restore(session: Session, id: int, actor: Actor) -> PostDetail:
    post = _locked_post(session, id)
    if post.archived_at is not None:
        post.archived_at = None
        session.flush()
        session.refresh(post)
        record(session, actor, "post.restore", "post", post.id, _post_details(post))
    return get(session, post.id)


def add_variant(session: Session, post_id: int, data: VariantAdd, actor: Actor) -> VariantOut:
    post = _locked_post(session, post_id)
    if post.archived_at is not None:
        raise conflict("post_archived", POST_ARCHIVED)
    fanpage = _fanpage(session, data.fanpage_id)
    source = None
    if data.copy_from is not None:
        source = _variant(session, data.copy_from)
        if source.post_id != post.id:
            raise not_found("variant", data.copy_from)
    _check_fanpage(session, post.product_id, fanpage)
    exists = session.scalar(
        select(PostVariant.id).where(
            PostVariant.post_id == post.id,
            PostVariant.fanpage_id == fanpage.id,
        )
    )
    if exists is not None:
        raise conflict("variant_exists", VARIANT_EXISTS)

    if source is None:
        variant = _insert_variant(
            session, post.id, fanpage.id, "text", "", [], None, [], Source(actor)
        )
    else:
        asset_ids = [asset.id for asset in _assets_of(session, source.id)]
        _check_assets(session, post.product_id, asset_ids, set())
        variant = _insert_variant(
            session,
            post.id,
            fanpage.id,
            source.type,
            source.body,
            source.hooks,
            source.chosen_hook,
            asset_ids,
            _text_source(session, source, actor),
        )
    record(session, actor, "variant.add", "post", post.id, _variant_details(post, fanpage))
    return _one_variant(session, variant)


def save_variant(session: Session, id: int, data: VariantUpdate, actor: Actor) -> VariantOut:
    variant, post = _locked_variant(session, id)
    if variant.status == VariantStatus.APPROVED:
        raise conflict("post_approved", POST_APPROVED)
    _check_revision(variant, data.revision)
    old_assets = [asset.id for asset in _assets_of(session, variant.id)]
    _check_assets(session, post.product_id, data.asset_ids, set(old_assets))

    # Claude never picks the hook: it keeps the current choice if that hook is still there.
    if actor == "mcp":
        chosen = variant.chosen_hook if variant.chosen_hook in data.hooks else None
    else:
        chosen = data.chosen_hook
    changed = apply_changes(
        variant,
        {
            "type": data.type,
            "body": data.body,
            "hooks": data.hooks,
            "chosen_hook": chosen,
        },
    )
    if data.asset_ids != old_assets:
        _set_assets(session, variant.id, data.asset_ids)
        changed.append("assets")
    if not changed:
        return _one_variant(session, variant)

    if "body" in changed or "chosen_hook" in changed:
        session.add(
            PostRevision(
                post_variant_id=variant.id,
                body=variant.body,
                chosen_hook=variant.chosen_hook,
                source=Source(actor),
            )
        )
    variant.revision += 1
    session.flush()
    session.refresh(variant)
    fanpage = _fanpage(session, variant.fanpage_id)
    record(
        session,
        actor,
        "variant.update",
        "post",
        post.id,
        _variant_details(post, fanpage, fields=sorted(changed)),
    )
    return _one_variant(session, variant)


def remove_variant(session: Session, id: int, revision: int, actor: Actor) -> None:
    variant, post = _locked_variant(session, id)
    if variant.status == VariantStatus.APPROVED:
        raise conflict("post_approved", POST_APPROVED)
    _check_revision(variant, revision)
    fanpage = _fanpage(session, variant.fanpage_id)
    session.execute(delete(PostVariantAsset).where(PostVariantAsset.post_variant_id == variant.id))
    session.execute(delete(PostRevision).where(PostRevision.post_variant_id == variant.id))
    session.delete(variant)
    session.flush()
    record(
        session,
        actor,
        "variant.remove",
        "post",
        post.id,
        _variant_details(post, fanpage),
    )


def approve(session: Session, id: int, revision: int) -> VariantOut:
    variant, post = _locked_variant(session, id)
    _check_revision(variant, revision)
    if variant.status == VariantStatus.APPROVED:
        return _one_variant(session, variant)
    fanpage = _fanpage(session, variant.fanpage_id)
    _check_fanpage(session, post.product_id, fanpage)
    assets = _assets_of(session, variant.id)
    if any(asset.archived_at is not None for asset in assets):
        raise conflict("asset_archived", ASSET_ARCHIVED)
    missing = missing_for_approve(
        variant.type,
        variant.body,
        variant.hooks,
        variant.chosen_hook,
        [asset.type for asset in assets],
    )
    if missing:
        raise invalid("not_ready", NOT_READY, missing=missing)

    variant.status = VariantStatus.APPROVED
    variant.approved_at = utcnow()
    variant.revision += 1
    session.flush()
    session.refresh(variant)
    record(
        session,
        "user",
        "variant.approve",
        "post",
        post.id,
        _variant_details(post, fanpage),
    )
    return _one_variant(session, variant)


def unapprove(session: Session, id: int, revision: int) -> VariantOut:
    variant, post = _locked_variant(session, id)
    _check_revision(variant, revision)
    if variant.status == VariantStatus.DRAFT:
        return _one_variant(session, variant)
    variant.status = VariantStatus.DRAFT
    variant.approved_at = None
    variant.revision += 1
    session.flush()
    session.refresh(variant)
    fanpage = _fanpage(session, variant.fanpage_id)
    record(
        session,
        "user",
        "variant.unapprove",
        "post",
        post.id,
        _variant_details(post, fanpage),
    )
    return _one_variant(session, variant)


def revisions(session: Session, variant_id: int) -> list[RevisionOut]:
    _variant(session, variant_id)
    rows = session.scalars(
        select(PostRevision)
        .where(PostRevision.post_variant_id == variant_id)
        .order_by(PostRevision.created_at.desc(), PostRevision.id.desc())
    ).all()
    return [RevisionOut.model_validate(row) for row in rows]

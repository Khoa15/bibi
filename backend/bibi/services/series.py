from sqlalchemy import func, select
from sqlalchemy.orm import Session

from bibi.errors import conflict, not_found
from bibi.models import Post, Series, Source, utcnow
from bibi.schemas import SeriesCreate, SeriesOut, SeriesUpdate
from bibi.services import apply_changes, products
from bibi.services.activity import Actor, record

SERIES_ARCHIVED = "Chuỗi bài đã lưu trữ, hãy khôi phục trước khi thay đổi"
ORDER_CHANGED = "Danh sách bài đã thay đổi, hãy tải lại"
OUT_FIELDS = (
    "id",
    "product_id",
    "title",
    "event",
    "audience",
    "storyline",
    "source",
    "archived_at",
    "created_at",
    "updated_at",
)


def _find(session: Session, id: int, lock: bool = False) -> Series | None:
    statement = (
        select(Series).where(Series.id == id).execution_options(populate_existing=True)
    )
    if lock:
        statement = statement.with_for_update()
    return session.scalar(statement)


def _series(session: Session, id: int, lock: bool = False) -> Series:
    series = _find(session, id, lock)
    if series is None:
        raise not_found("series", id)
    return series


def _locked(session: Session, id: int) -> Series:
    # Learn the product first, lock it, then read the series again under the lock.
    product_id = _series(session, id).product_id
    products.require_active(session, product_id, lock=True)
    return _series(session, id, lock=True)


def _post_counts(session: Session, series_ids: list[int]) -> dict[int, int]:
    if not series_ids:
        return {}
    statement = (
        select(Post.series_id, func.count(Post.id))
        .where(Post.series_id.in_(series_ids), Post.archived_at.is_(None))
        .group_by(Post.series_id)
    )
    return {series_id: count for series_id, count in session.execute(statement).all()}


def _out(series: Series, post_count: int) -> SeriesOut:
    data = {name: getattr(series, name) for name in OUT_FIELDS}
    return SeriesOut.model_validate({**data, "post_count": post_count})


def _outs(session: Session, rows: list[Series]) -> list[SeriesOut]:
    counts = _post_counts(session, [row.id for row in rows])
    return [_out(row, counts.get(row.id, 0)) for row in rows]


def _details(series: Series, **extra: object) -> dict[str, object]:
    return {"name": series.title, "product_id": series.product_id, **extra}


def require_active(session: Session, product_id: int, id: int) -> Series:
    series = _series(session, id)
    if series.product_id != product_id:
        raise not_found("series", id)
    if series.archived_at is not None:
        raise conflict("series_archived", SERIES_ARCHIVED)
    return series


def list_all(
    session: Session, product_id: int, archived: bool = False
) -> list[SeriesOut]:
    products.get(session, product_id)
    statement = select(Series).where(Series.product_id == product_id)
    if archived:
        statement = statement.where(Series.archived_at.is_not(None))
    else:
        statement = statement.where(Series.archived_at.is_(None))
    statement = statement.order_by(Series.created_at.desc(), Series.id.desc())
    return _outs(session, list(session.scalars(statement).all()))


def get(session: Session, id: int) -> SeriesOut:
    return _outs(session, [_series(session, id)])[0]


def create(
    session: Session, product_id: int, data: SeriesCreate, actor: Actor
) -> SeriesOut:
    products.require_active(session, product_id, lock=True)
    series = Series(
        product_id=product_id,
        title=data.title,
        event=data.event,
        audience=data.audience,
        storyline=data.storyline,
        source=Source(actor),
    )
    session.add(series)
    session.flush()
    session.refresh(series)
    record(session, actor, "series.create", "series", series.id, _details(series))
    return _out(series, 0)


def update(session: Session, id: int, data: SeriesUpdate, actor: Actor) -> SeriesOut:
    series = _locked(session, id)
    if series.archived_at is not None:
        raise conflict("series_archived", SERIES_ARCHIVED)
    changed = apply_changes(series, data.model_dump(exclude_unset=True))
    if changed:
        session.flush()
        session.refresh(series)
        record(
            session,
            actor,
            "series.update",
            "series",
            series.id,
            _details(series, fields=changed),
        )
    return get(session, series.id)


def archive(session: Session, id: int, actor: Actor) -> SeriesOut:
    series = _locked(session, id)
    if series.archived_at is None:
        series.archived_at = utcnow()
        session.flush()
        session.refresh(series)
        record(session, actor, "series.archive", "series", series.id, _details(series))
    return get(session, series.id)


def restore(session: Session, id: int, actor: Actor) -> SeriesOut:
    series = _locked(session, id)
    if series.archived_at is not None:
        series.archived_at = None
        session.flush()
        session.refresh(series)
        record(session, actor, "series.restore", "series", series.id, _details(series))
    return get(session, series.id)


def reorder(session: Session, id: int, post_ids: list[int], actor: Actor) -> None:
    series = _locked(session, id)
    if series.archived_at is not None:
        raise conflict("series_archived", SERIES_ARCHIVED)
    statement = (
        select(Post)
        .where(Post.series_id == series.id, Post.archived_at.is_(None))
        .order_by(Post.position, Post.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    posts = {post.id: post for post in session.scalars(statement).all()}
    current = list(posts)
    if sorted(current) != sorted(post_ids):
        raise conflict("order_changed", ORDER_CHANGED)
    if current == post_ids:
        return
    for position, post_id in enumerate(post_ids, start=1):
        posts[post_id].position = position
    session.flush()
    record(session, actor, "series.reorder", "series", series.id, _details(series))

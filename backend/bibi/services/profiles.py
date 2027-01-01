import copy

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from bibi.errors import conflict, invalid, not_found
from bibi.models import ProductProfile, ProfileStatus, Source, utcnow
from bibi.schemas import ProfileContent, ProfileOut, ProfileState, missing_for_apply
from bibi.services.activity import Actor, record
from bibi.services.products import get as get_product
from bibi.services.products import require_active

NO_DRAFT = "Sản phẩm chưa có nháp"
DRAFT_CONFLICT = "Nháp đã thay đổi từ lúc bạn đọc"
PROFILE_INCOMPLETE = "Hồ sơ chưa đủ thông tin để áp dụng"
ALREADY_ACTIVE = "Phiên bản này đang được dùng"


def _locked_by_status(
    session: Session, product_id: int, status: ProfileStatus
) -> ProductProfile | None:
    statement = (
        select(ProductProfile)
        .where(ProductProfile.product_id == product_id, ProductProfile.status == status)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return session.scalar(statement)


def _next_version(session: Session, product_id: int) -> int:
    statement = (
        select(func.max(ProductProfile.version))
        .where(ProductProfile.product_id == product_id)
        .with_for_update()
    )
    return (session.scalar(statement) or 0) + 1


def _out(profile: ProductProfile) -> ProfileOut:
    return ProfileOut.model_validate(profile)


def state(session: Session, product_id: int) -> ProfileState:
    get_product(session, product_id)
    draft = session.scalar(
        select(ProductProfile).where(
            ProductProfile.product_id == product_id,
            ProductProfile.status == ProfileStatus.DRAFT,
        )
    )
    active = session.scalar(
        select(ProductProfile).where(
            ProductProfile.product_id == product_id,
            ProductProfile.status == ProfileStatus.ACTIVE,
        )
    )
    return ProfileState(
        draft=_out(draft) if draft is not None else None,
        active=_out(active) if active is not None else None,
    )


def versions(session: Session, product_id: int) -> list[ProfileOut]:
    get_product(session, product_id)
    rows = session.scalars(
        select(ProductProfile)
        .where(
            ProductProfile.product_id == product_id,
            ProductProfile.status != ProfileStatus.DRAFT,
        )
        .order_by(ProductProfile.version.desc())
    ).all()
    return [_out(row) for row in rows]


def save_draft(
    session: Session,
    product_id: int,
    content: ProfileContent,
    revision: int,
    actor: Actor,
) -> ProfileOut:
    product = require_active(session, product_id, lock=True)
    draft = _locked_by_status(session, product_id, ProfileStatus.DRAFT)
    current = draft.revision if draft is not None else 0
    if revision != current:
        raise conflict("draft_conflict", DRAFT_CONFLICT, current_revision=current)

    new_revision = product.profile_revision + 1
    product.profile_revision = new_revision
    values = content.model_dump(mode="json")
    if draft is None:
        draft = ProductProfile(
            product_id=product_id,
            version=None,
            status=ProfileStatus.DRAFT,
            content=values,
            revision=new_revision,
            source=Source(actor),
        )
        session.add(draft)
    else:
        draft.content = values
        draft.revision = new_revision
        draft.source = Source(actor)
    session.flush()
    session.refresh(draft)
    record(
        session,
        actor,
        "profile.draft_save",
        "product",
        product.id,
        {"name": product.name, "revision": new_revision},
    )
    return _out(draft)


def discard_draft(session: Session, product_id: int, revision: int, actor: Actor) -> None:
    product = require_active(session, product_id, lock=True)
    draft = _locked_by_status(session, product_id, ProfileStatus.DRAFT)
    if draft is None:
        raise conflict("no_draft", NO_DRAFT)
    if revision != draft.revision:
        raise conflict("draft_conflict", DRAFT_CONFLICT, current_revision=draft.revision)
    session.delete(draft)
    session.flush()
    record(session, actor, "profile.draft_discard", "product", product.id, {"name": product.name})


def apply_draft(session: Session, product_id: int, revision: int, actor: Actor) -> ProfileOut:
    product = require_active(session, product_id, lock=True)
    draft = _locked_by_status(session, product_id, ProfileStatus.DRAFT)
    if draft is None:
        raise conflict("no_draft", NO_DRAFT)
    if revision != draft.revision:
        raise conflict("draft_conflict", DRAFT_CONFLICT, current_revision=draft.revision)
    missing = missing_for_apply(ProfileContent.model_validate(draft.content))
    if missing:
        raise invalid("profile_incomplete", PROFILE_INCOMPLETE, missing=missing)

    active = _locked_by_status(session, product_id, ProfileStatus.ACTIVE)
    if active is not None:
        active.status = ProfileStatus.OLD
        session.flush()
    version = _next_version(session, product_id)
    draft.status = ProfileStatus.ACTIVE
    draft.version = version
    draft.applied_at = utcnow()
    session.flush()
    session.refresh(draft)
    record(
        session,
        actor,
        "profile.apply",
        "product",
        product.id,
        {"name": product.name, "version": version},
    )
    return _out(draft)


def restore_version(session: Session, product_id: int, version: int, actor: Actor) -> ProfileOut:
    product = require_active(session, product_id, lock=True)
    target = session.scalar(
        select(ProductProfile)
        .where(ProductProfile.product_id == product_id, ProductProfile.version == version)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if target is None:
        raise not_found("version", version)
    if target.status == ProfileStatus.ACTIVE:
        raise conflict("already_active", ALREADY_ACTIVE)

    active = _locked_by_status(session, product_id, ProfileStatus.ACTIVE)
    if active is not None:
        active.status = ProfileStatus.OLD
        session.flush()
    new_version = _next_version(session, product_id)
    restored = ProductProfile(
        product_id=product_id,
        version=new_version,
        status=ProfileStatus.ACTIVE,
        content=copy.deepcopy(target.content),
        revision=target.revision,
        source=target.source,
        applied_at=utcnow(),
    )
    session.add(restored)
    session.flush()
    session.refresh(restored)
    record(
        session,
        actor,
        "profile.restore",
        "product",
        product.id,
        {"name": product.name, "version": new_version, "from_version": target.version},
    )
    return _out(restored)

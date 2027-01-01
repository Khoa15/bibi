from collections.abc import Iterator
from contextlib import contextmanager
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from bibi.config import get_settings


@lru_cache
def get_engine() -> Engine:
    # READ COMMITTED: under MySQL's REPEATABLE READ, FOR UPDATE reads of missing rows take gap locks that block other products.
    return create_engine(
        get_settings().database_url(),
        pool_pre_ping=True,
        connect_args={"connect_timeout": 5},
        isolation_level="READ COMMITTED",
    )


@lru_cache
def get_session_factory() -> sessionmaker[Session]:
    return sessionmaker(bind=get_engine())


@contextmanager
def session_scope() -> Iterator[Session]:
    session = get_session_factory()()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()

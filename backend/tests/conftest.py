import os

os.environ["BIBI_DB_NAME"] = "bibi_test"

from collections.abc import Iterator  # noqa: E402
from pathlib import Path  # noqa: E402

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from bibi.config import get_settings  # noqa: E402
from bibi.db import get_engine  # noqa: E402
from bibi.models import Base  # noqa: E402

BACKEND_DIR = Path(__file__).resolve().parents[1]

if not get_settings().db_name.endswith("_test"):
    raise RuntimeError("Test chỉ chạy trên database có tên kết thúc bằng _test")


@pytest.fixture(scope="session", autouse=True)
def _migrated_database() -> None:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    command.upgrade(config, "head")


@pytest.fixture(autouse=True)
def _empty_tables() -> None:
    with get_engine().begin() as connection:
        for table in reversed(Base.metadata.sorted_tables):
            connection.execute(table.delete())


@pytest.fixture
def session() -> Iterator[Session]:
    session = Session(get_engine())
    try:
        yield session
    finally:
        session.rollback()
        session.close()

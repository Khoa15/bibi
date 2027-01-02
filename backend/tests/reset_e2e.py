"""Deletes every row of the app's tables in the e2e database, so each browser test starts empty."""

from sqlalchemy import delete

from bibi.config import get_settings
from bibi.db import session_scope
from bibi.models import Base


def main() -> None:
    name = get_settings().db_name
    if not name.endswith("_e2e"):
        raise SystemExit(f"Từ chối xóa dữ liệu: database {name} không kết thúc bằng _e2e")
    with session_scope() as session:
        # Reversed sorted order deletes child tables before the tables they reference.
        for table in reversed(Base.metadata.sorted_tables):
            session.execute(delete(table))


if __name__ == "__main__":
    main()

import os
import socket
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, contextmanager
from pathlib import Path
from typing import IO

import httpx
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.orm import Session

from bibi.db import get_engine
from bibi.models import Base

BACKEND_DIR = Path(__file__).resolve().parents[2]
SERVER_START_TIMEOUT = 15


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _read_output(output: IO[bytes]) -> str:
    output.seek(0)
    return output.read().decode(errors="replace")


def _wait_for_port(process: subprocess.Popen[bytes], port: int, output: IO[bytes]) -> None:
    deadline = time.monotonic() + SERVER_START_TIMEOUT
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"Server đã dừng khi khởi động:\n{_read_output(output)}")
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError(f"Server chưa nhận kết nối sau {SERVER_START_TIMEOUT} giây:\n{_read_output(output)}")


@contextmanager
def _serve(extra_env: dict[str, str]) -> Iterator[str]:
    """Run uvicorn bibi.main:app in its own process; yield its base URL."""
    port = _free_port()
    output = tempfile.TemporaryFile()
    env = {**os.environ, "BIBI_API_PORT": str(port), **extra_env}
    process = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "bibi.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        cwd=BACKEND_DIR,
        env=env,
        stdout=output,
        stderr=subprocess.STDOUT,
    )
    try:
        _wait_for_port(process, port, output)
        yield f"http://127.0.0.1:{port}"
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        output.close()


ServerFactory = Callable[[dict[str, str]], AbstractContextManager[str]]


@pytest.fixture(scope="session")
def start_server() -> ServerFactory:
    return _serve


@pytest.fixture(scope="session")
def api(start_server: ServerFactory) -> Iterator[httpx.Client]:
    with start_server({}) as base_url, httpx.Client(base_url=base_url, timeout=10) as client:
        yield client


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

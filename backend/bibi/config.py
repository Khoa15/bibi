from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, env_prefix="BIBI_", extra="ignore")

    db_host: str = "127.0.0.1"
    db_port: int = 3307
    db_name: str = "bibi"
    db_user: str = "bibi"
    db_password: str
    api_port: int = 8000
    web_port: int = 5173
    storage_dir: Path = ENV_FILE.parent / "storage"

    def database_url(self) -> URL:
        return URL.create(
            "mysql+pymysql",
            username=self.db_user,
            password=self.db_password,
            host=self.db_host,
            port=self.db_port,
            database=self.db_name,
            query={"charset": "utf8mb4"},
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()

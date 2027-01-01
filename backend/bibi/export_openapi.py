import json
from pathlib import Path

from bibi.main import app

CONTRACT_PATH = Path(__file__).resolve().parents[2] / "contracts" / "openapi.json"


def render() -> str:
    document = app.openapi()
    return json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def main() -> None:
    CONTRACT_PATH.parent.mkdir(parents=True, exist_ok=True)
    CONTRACT_PATH.write_text(render(), encoding="utf-8")


if __name__ == "__main__":
    main()

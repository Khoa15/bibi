from typing import Any


def apply_changes(entity: Any, values: dict[str, Any]) -> list[str]:
    changed = sorted(key for key, value in values.items() if getattr(entity, key) != value)
    for key in changed:
        setattr(entity, key, values[key])
    return changed

import re
import unicodedata

SIMILAR_THRESHOLD = 0.5
_WORD = re.compile(r"\w+")


def full_text(chosen_hook: str | None, body: str) -> str:
    parts = [part for part in (chosen_hook, body) if part and part.strip()]
    return "\n\n".join(parts)


def _phrases(text: str) -> set[tuple[str, ...]]:
    normalized = unicodedata.normalize("NFC", text).casefold()
    words = _WORD.findall(normalized)
    return {tuple(words[i : i + 3]) for i in range(len(words) - 2)}


def similarity(a: str, b: str) -> float:
    phrases_a, phrases_b = _phrases(a), _phrases(b)
    if not phrases_a or not phrases_b:
        return 0.0
    return len(phrases_a & phrases_b) / len(phrases_a | phrases_b)


def missing_for_approve(
    type: str,
    body: str,
    hooks: list[str],
    chosen_hook: str | None,
    asset_types: list[str],
) -> list[str]:
    missing = []
    if not full_text(chosen_hook, body):
        missing.append("text")
    if hooks and chosen_hook is None:
        missing.append("chosen_hook")
    images = asset_types.count("image")
    videos = asset_types.count("video")
    if type == "text":
        ok = not asset_types
    elif type == "photo":
        ok = 1 <= images <= 10 and videos == 0
    else:
        ok = videos == 1 and images == 0
    if not ok:
        missing.append("assets")
    return missing

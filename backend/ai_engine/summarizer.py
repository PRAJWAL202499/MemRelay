import json

from .provider import ProviderError


FACT_SECTIONS = ("objective", "requirements", "completed", "pending", "errors", "uncertainties")


def validate_extraction(payload, messages):
    source_lines = {message["id"]: message["content"].split("\n") for message in messages}
    try:
        choice = payload["choices"][0]
        if choice.get("finish_reason") not in (None, "stop"):
            raise ValueError
        extraction = json.loads(choice["message"]["content"])
        for section in (*FACT_SECTIONS, "decisions", "excerpts"):
            items = extraction[section]
            if not isinstance(items, list):
                raise ValueError
            for item in items:
                if section == "excerpts":
                    message_id, start, end = (item[key] for key in ("message_id", "start_line", "end_line"))
                    if (type(message_id) is not int or type(start) is not int or type(end) is not int
                            or message_id not in source_lines
                            or not 1 <= start <= end <= len(source_lines[message_id])):
                        raise ValueError
                    continue
                ids = item["message_ids"]
                if (not isinstance(ids, list) or not ids
                        or any(type(pk) is not int or pk not in source_lines for pk in ids)):
                    raise ValueError
                fields = ("scope", "topic", "choice") if section == "decisions" else ("text",)
                for field in fields:
                    value = item[field]
                    if not isinstance(value, str) or not value.strip():
                        raise ValueError
                    item[field] = value.strip()
                if section == "decisions" and item["status"] not in ("active", "rejected", "uncertain"):
                    raise ValueError
    except (AttributeError, TypeError, ValueError, KeyError, IndexError, RecursionError):
        raise ProviderError(
            "invalid_extraction", "The AI provider returned incomplete or invalid summary data."
        ) from None
    return extraction

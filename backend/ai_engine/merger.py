from collections import defaultdict


def normalized(text):
    return " ".join(text.casefold().split())


def merge_facts(items):
    merged = {}
    for item in items:
        fact = merged.setdefault(normalized(item["text"]), {"text": item["text"], "message_ids": set()})
        fact["message_ids"].update(item["message_ids"])
    return list(merged.values())


def merge_decisions(items, order):
    groups = defaultdict(list)
    seen = set()
    for item in items:
        group = normalized(item["scope"]), normalized(item["topic"])
        ids = frozenset(item["message_ids"])
        key = group, normalized(item["choice"]), item["status"], ids
        if key in seen:
            continue
        seen.add(key)
        groups[group].append(item)

    decisions = []
    for group in groups.values():
        # Duplicate extractions stay tied to their evidence rather than the chunk number.
        by_time = sorted(group, key=lambda item: max(order[pk] for pk in item["message_ids"]))
        latest_by_choice = defaultdict(list)
        for item in by_time:
            latest_by_choice[normalized(item["choice"])].append(item)
        # Keep contemporaneous evidence together so contradictory readings can be flagged.
        latest = []
        for choice_items in latest_by_choice.values():
            # A proposal or uncertain reading does not silently revoke an explicit choice.
            explicit = [item for item in choice_items if item["status"] != "uncertain"]
            if explicit:
                final_position = max(order[pk] for pk in explicit[-1]["message_ids"])
                latest.extend(item for item in explicit
                              if max(order[pk] for pk in item["message_ids"]) == final_position)
            latest.extend(item for item in choice_items if item["status"] == "uncertain")

        active = [item for item in by_time if item["status"] == "active"]
        newest = max((max(order[pk] for pk in item["message_ids"]) for item in active), default=-1)
        competing = {normalized(item["choice"]) for item in active
                     if max(order[pk] for pk in item["message_ids"]) == newest}
        facts = []
        for item in latest:
            status = item["status"]
            if status == "active":
                position = max(order[pk] for pk in item["message_ids"])
                if position < newest:
                    status = "superseded"
                elif len(competing) > 1:
                    status = "uncertain"
            peers = [peer for peer in latest if normalized(peer["choice"]) == normalized(item["choice"])]
            if {peer["status"] for peer in peers} >= {"active", "rejected"}:
                status = "uncertain"
            facts.append({
                "text": f"{item['scope']} / {item['topic']}: {item['choice']} ({status})",
                "message_ids": item["message_ids"],
            })
        decisions.extend(merge_facts(facts))
    return decisions


def merge_excerpts(extractions, messages):
    lines = {message["id"]: message["content"].split("\n") for message in messages}
    excerpts = {}
    for extraction in extractions:
        for item in extraction["excerpts"]:
            pk, start, end = item["message_id"], item["start_line"], item["end_line"]
            text = "\n".join(lines[pk][start - 1:end])
            excerpts.setdefault(text, set()).add((pk, start, end))
    return excerpts

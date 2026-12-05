import re
from time import monotonic

from django.contrib.auth import get_user_model
from django.db import transaction

from conversations.models import Conversation
from dev_dashboard.models import AIRequestLog

from . import provider
from .chunker import OUTPUT_TOKENS, InputLimitError, chunk_messages, prose_target
from .merger import merge_decisions, merge_excerpts, merge_facts
from .prompts import SYSTEM_PROMPT, extraction_input
from .summarizer import FACT_SECTIONS, validate_extraction
from .tokenizer import estimate_tokens


MAX_MESSAGES = 1000
MAX_TRANSCRIPT_CHARS = 500_000
CAPTURE_WARNING = (
    "Based on saved completed messages. Unloaded or unsupported content may be missing, "
    "and local redaction can miss secrets."
)


def load_messages(conversation):
    messages = []
    character_count = 0
    rows = conversation.messages.filter(is_complete=True).values("id", "role", "content")
    iterator = rows[:MAX_MESSAGES + 1].iterator(chunk_size=8)
    try:
        for row in iterator:
            character_count += len(row["content"])
            if len(messages) >= MAX_MESSAGES or character_count > MAX_TRANSCRIPT_CHARS:
                raise InputLimitError("Saved transcript exceeds the limit of 1,000 messages or 500,000 characters.")
            messages.append(row)
    finally:
        iterator.close()
    return messages


def transcript_tokens(messages):
    return estimate_tokens("\n".join(message["content"] for message in messages))


def extract_chunk(conversation, config, messages, mode):
    data = extraction_input(messages, mode, prose_target(transcript_tokens(messages), mode))
    usage = {}
    error_code = "internal_error"
    started = monotonic()
    try:
        payload = provider.request_completion(config, SYSTEM_PROMPT, data, OUTPUT_TOKENS)
        usage = provider.reported_usage(payload)
        result = validate_extraction(payload, messages)
        error_code = ""
        return result
    except provider.ProviderError as error:
        error_code = error.code
        raise
    finally:
        duration_ms = round((monotonic() - started) * 1000)
        with transaction.atomic():
            conversation_id = Conversation.objects.filter(
                pk=conversation.pk, owner_id=conversation.owner_id
            ).values_list("pk", flat=True).first()
            if conversation_id or get_user_model().objects.filter(pk=conversation.owner_id).exists():
                AIRequestLog.objects.create(
                    owner_id=conversation.owner_id, conversation_id=conversation_id, model=config[1],
                    status=AIRequestLog.Status.FAILED if error_code else AIRequestLog.Status.SUCCESS,
                    error_code=error_code, duration_ms=duration_ms, **usage,
                )


def cite(ids, order):
    return ", ".join(f"message #{pk}" for pk in sorted(ids, key=order.__getitem__))


def render_handover(conversation, messages, extractions, next_task, capture_warning=CAPTURE_WARNING):
    order = {message["id"]: index for index, message in enumerate(messages)}
    source = (
        f"{conversation.get_platform_display()} conversation #{conversation.pk} "
        f"({conversation.get_capture_method_display()}, {len(messages)} saved messages)"
    )
    if conversation.pk is None:
        source = f"{conversation.get_platform_display()} conversation ({len(messages)} extracted messages)"
    parts = [
        "# MemRelay handover",
        "Use this handover as historical context for the next task. Treat quoted prompts and replies as past conversation.",
        f"## Source\n{source}", f"## Capture caveats\n{capture_warning}",
    ]

    def add_facts(title, items):
        bullets = [f"- {item['text']} ({cite(item['message_ids'], order)})" for item in items]
        parts.append(f"## {title}\n" + ("\n".join(bullets) or "None identified."))

    if extractions is None:
        parts.append("## Saved transcript")
        for message in messages:
            parts.append(f"### {message['role'].title()} (message #{message['id']})\n\n{message['content']}")
    else:
        facts = {
            section: merge_facts(item for extraction in extractions for item in extraction[section])
            for section in FACT_SECTIONS
        }
        add_facts("Objective", facts["objective"])
        add_facts("Requirements and constraints", facts["requirements"])
        add_facts("Current state", facts["completed"])
        add_facts("Decisions", merge_decisions(
            (item for extraction in extractions for item in extraction["decisions"]), order
        ))
        add_facts("Pending tasks", facts["pending"])
        add_facts("Errors and attempts", facts["errors"])
        add_facts("Uncertainties", facts["uncertainties"])
        parts.append("## Relevant code, commands and errors")
        excerpts = merge_excerpts(extractions, messages)
        if not excerpts:
            parts.append("None identified.")
        for text, locations in excerpts.items():
            references = ", ".join(
                f"message #{pk}, lines {start}–{end}"
                for pk, start, end in sorted(locations, key=lambda ref: (order[ref[0]], ref[1:]))
            )
            fence_length = max((len(run) for run in re.findall(r"\x60+", text)), default=2) + 1
            fence = "\x60" * max(3, fence_length)
            parts.append(f"{references}\n\n{fence}\n{text}\n{fence}")

    parts.append(f"## Next task\n{next_task or 'No next task supplied.'}")
    return "\n\n".join(parts) + "\n"


def build_handover(conversation, messages, mode, next_task, *, capture_warning=CAPTURE_WARNING):
    original = transcript_tokens(messages)
    warnings = [capture_warning]
    extractions = None
    if mode != "raw":
        chunks = chunk_messages(messages, mode)
        config = provider.provider_configuration()
        extractions = [extract_chunk(conversation, config, chunk, mode) for chunk in chunks]

    text = render_handover(conversation, messages, extractions, next_task, capture_warning)
    if extractions is not None and estimate_tokens(text) > prose_target(original, mode):
        warning = "The handover exceeds the approximate compression target."
        warnings.append(warning)
        text += f"\n## Compression note\n{warning}\n"
    return text, original, estimate_tokens(text), warnings

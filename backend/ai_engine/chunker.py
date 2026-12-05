from .prompts import SYSTEM_PROMPT, TARGET_RATIOS, extraction_input
from .tokenizer import estimate_tokens


CONTEXT_TOKENS = 8192
OUTPUT_TOKENS = 2048
SAFETY_MARGIN = 512
MAX_CHUNKS = 4
OVERLAP_TOKENS = 300


class InputLimitError(Exception):
    pass


def chunk_messages(messages, mode):
    input_budget = CONTEXT_TOKENS - OUTPUT_TOKENS - SAFETY_MARGIN - estimate_tokens(SYSTEM_PROMPT)

    def fits(batch):
        # Total transcript bounds keep the actual target below five digits.
        return estimate_tokens(extraction_input(batch, mode, 99999)) <= input_budget

    chunks = []
    current = []
    for message in messages:
        if not fits([message]):
            raise InputLimitError(
                f"Saved message #{message['id']} exceeds the AI input budget. "
                "Choose raw mode to keep the complete message."
            )
        if current and not fits([*current, message]):
            chunks.append(current)
            if len(chunks) >= MAX_CHUNKS:
                raise InputLimitError("Conversation exceeds four AI chunks. Choose raw mode.")
            previous = current[-1]
            current = []
            if (estimate_tokens(previous["content"]) <= OVERLAP_TOKENS
                    and fits([previous, message])):
                current.append(previous)
        current.append(message)
    if current:
        chunks.append(current)
    return chunks


def prose_target(token_count, mode):
    return max(1, round(token_count * TARGET_RATIOS[mode]))

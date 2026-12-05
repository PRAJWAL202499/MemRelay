def estimate_tokens(text):
    """Approximate one token per three UTF-8 bytes, rounded up."""
    return (len(text.encode("utf-8")) + 2) // 3

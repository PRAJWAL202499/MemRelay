from django.db import models

from conversations.models import Platform


class Summary(models.Model):
    class Mode(models.TextChoices):
        RAW = "raw", "Raw"
        DETAILED = "detailed", "Detailed"
        BALANCED = "balanced", "Balanced"
        MINIMAL = "minimal", "Minimal"

    conversation = models.ForeignKey(
        "conversations.Conversation", on_delete=models.CASCADE, related_name="summaries"
    )
    mode = models.CharField(max_length=16, choices=Mode.choices)
    summary_text = models.TextField()
    original_token_estimate = models.PositiveIntegerField()
    output_token_estimate = models.PositiveIntegerField()
    destination = models.CharField(max_length=16, choices=Platform.choices, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

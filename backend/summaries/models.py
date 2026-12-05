from django.db import models

from conversations.models import Platform


class Summary(models.Model):
    class Coverage(models.TextChoices):
        COMPLETE = "complete", "Complete"
        BEST_EFFORT = "best_effort", "Best effort"
        PARTIAL = "partial", "Partial"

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
    destination = models.CharField(max_length=16, choices=[*Platform.choices, ("copy", "Copy")], blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    operation_id = models.UUIDField(null=True, unique=True)
    source_title = models.CharField(max_length=255, blank=True)
    extracted_message_count = models.PositiveIntegerField(null=True)
    coverage = models.CharField(max_length=16, choices=Coverage.choices, blank=True)
    generation_metadata = models.JSONField(default=dict, blank=True)

    @property
    def title(self):
        return self.source_title or self.conversation.title

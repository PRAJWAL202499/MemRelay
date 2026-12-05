from django.db import models

from conversations.models import Platform


class TransferHistory(models.Model):
    class Outcome(models.TextChoices):
        PENDING = "pending", "Awaiting transfer result"
        INSERTED = "inserted", "Inserted"
        COPIED = "copied", "Copied"
        UNVERIFIED = "unverified", "Insertion unverified"
        FAILED = "failed", "Failed"

    summary = models.ForeignKey(
        "summaries.Summary", on_delete=models.CASCADE, related_name="transfers"
    )
    destination = models.CharField(max_length=16, choices=[*Platform.choices, ("copy", "Copy")])
    outcome = models.CharField(max_length=16, choices=Outcome.choices)
    attempted_at = models.DateTimeField(auto_now_add=True)

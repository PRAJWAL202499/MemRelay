from django.db import models

from conversations.models import Platform


class TransferHistory(models.Model):
    class Outcome(models.TextChoices):
        INSERTED = "inserted", "Inserted"
        COPIED = "copied", "Copied"
        FAILED = "failed", "Failed"

    summary = models.ForeignKey(
        "summaries.Summary", on_delete=models.CASCADE, related_name="transfers"
    )
    destination = models.CharField(max_length=16, choices=Platform.choices)
    outcome = models.CharField(max_length=16, choices=Outcome.choices)
    attempted_at = models.DateTimeField(auto_now_add=True)

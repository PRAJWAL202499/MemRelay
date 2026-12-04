from django.conf import settings
from django.db import models


class Platform(models.TextChoices):
    CHATGPT = "chatgpt", "ChatGPT"
    CLAUDE = "claude", "Claude"
    GEMINI = "gemini", "Gemini"


class Conversation(models.Model):
    class CaptureMethod(models.TextChoices):
        NEW_CHAT = "new_chat", "New chat"
        MANUAL_IMPORT = "manual_import", "Manual import"

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    platform = models.CharField(max_length=16, choices=Platform.choices)
    source_chat_id = models.CharField(max_length=255)
    title = models.CharField(max_length=255, blank=True, default="")
    capture_method = models.CharField(max_length=16, choices=CaptureMethod.choices)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["owner", "platform", "source_chat_id"],
                name="unique_owner_platform_chat",
            )
        ]


class Message(models.Model):
    class Role(models.TextChoices):
        USER = "user", "User"
        ASSISTANT = "assistant", "Assistant"

    conversation = models.ForeignKey(
        Conversation, on_delete=models.CASCADE, related_name="messages"
    )
    source_message_id = models.CharField(max_length=255)
    sequence = models.PositiveIntegerField()
    role = models.CharField(max_length=16, choices=Role.choices)
    content = models.TextField()
    is_complete = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sequence", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["conversation", "source_message_id"],
                name="unique_conversation_message",
            )
        ]

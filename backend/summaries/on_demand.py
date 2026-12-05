from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes
from rest_framework.response import Response

from accounts.extension import ExtensionAuthentication
from ai_engine.chunker import InputLimitError
from ai_engine.pipeline import MAX_MESSAGES, MAX_TRANSCRIPT_CHARS, build_handover
from ai_engine.provider import ProviderError
from ai_engine.tokenizer import estimate_tokens
from conversations.models import Conversation, Message, Platform
from transfers.models import TransferHistory

from .models import Summary
from .views import SummaryEditSerializer


class SourceSerializer(serializers.Serializer):
    source = serializers.ChoiceField(choices=Platform.choices)
    source_id = serializers.RegexField(r"\A[\w-]{1,255}\Z")
    title = serializers.CharField(max_length=255, allow_blank=True)
    mode = serializers.ChoiceField(choices=Summary.Mode.choices)


class ExtractedMessage(serializers.Serializer):
    role = serializers.ChoiceField(choices=Message.Role.choices)
    content = serializers.CharField(max_length=MAX_TRANSCRIPT_CHARS, trim_whitespace=False)


class GenerateSerializer(SourceSerializer):
    mode = serializers.ChoiceField(choices=[Summary.Mode.DETAILED, Summary.Mode.BALANCED, Summary.Mode.MINIMAL])
    messages = ExtractedMessage(many=True, allow_empty=False, max_length=MAX_MESSAGES)


class RawMessageSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=Message.Role.choices)
    content = serializers.CharField(max_length=5_000_000, trim_whitespace=False)
    id = serializers.CharField(max_length=255, trim_whitespace=False)
    sequence = serializers.IntegerField(min_value=1, max_value=2**31 - 1)
    is_complete = serializers.BooleanField(default=True)


class SaveSerializer(SourceSerializer, SummaryEditSerializer):
    operation_id = serializers.UUIDField()
    destination = serializers.ChoiceField(choices=[*Platform.choices, ("copy", "Copy")])
    outcome = serializers.ChoiceField(choices=TransferHistory.Outcome.choices)
    coverage = serializers.ChoiceField(choices=Summary.Coverage.choices)
    message_count = serializers.IntegerField(min_value=1, max_value=1_000_000)
    original_token_estimate = serializers.IntegerField(min_value=0, max_value=2**31 - 1)
    messages = RawMessageSerializer(many=True, required=False, allow_empty=False, max_length=100_000)
    clipboard_copied = serializers.BooleanField(required=False)

    def get_fields(self):
        fields = super().get_fields()
        if isinstance(self.initial_data, dict) and self.initial_data.get("mode") == Summary.Mode.RAW:
            fields["text"] = serializers.CharField(max_length=5_000_000, trim_whitespace=False)
        return fields

    def validate(self, data):
        outcome = data["outcome"]
        copy = data["destination"] == "copy"
        raw_workflow = "clipboard_copied" in data
        if data["destination"] == data["source"] or (copy and outcome not in (
            TransferHistory.Outcome.PENDING, TransferHistory.Outcome.COPIED, TransferHistory.Outcome.FAILED,
        )) or (not copy and outcome == TransferHistory.Outcome.COPIED):
            raise serializers.ValidationError("The destination and outcome do not match this transfer.")
        if (raw_workflow or outcome == TransferHistory.Outcome.PENDING) and (
            not raw_workflow or data["mode"] != Summary.Mode.RAW or "messages" not in data or
            (copy and data["clipboard_copied"])
        ):
            raise serializers.ValidationError("Send the extracted messages and clipboard status for a Raw transfer.")
        if "messages" in data:
            rows = data["messages"]
            if data["mode"] != Summary.Mode.RAW or len(rows) != data["message_count"]:
                raise serializers.ValidationError({"messages": "Send the extracted messages for Raw mode only."})
            ids = {row["id"] for row in rows}
            positions = [row["sequence"] for row in rows]
            if len(ids) != len(rows) or positions != sorted(set(positions)):
                raise serializers.ValidationError({"messages": "Messages must have unique IDs and be in chronological order."})
            if sum(len(row["content"]) for row in rows) > 5_000_000:
                raise serializers.ValidationError({"messages": "The transcript exceeds the Raw history limit."})
        return data


@api_view(["POST"])
@authentication_classes([ExtensionAuthentication])
def generate(request):
    form = GenerateSerializer(data=request.data)
    form.is_valid(raise_exception=True)
    data = form.validated_data
    messages = [dict(message, id=index) for index, message in enumerate(data["messages"], 1)]
    if sum(len(message["content"]) for message in messages) > MAX_TRANSCRIPT_CHARS:
        return Response({"detail": "This conversation exceeds the AI input limit. Choose Raw or extract a shorter conversation."}, status=413)
    # This object supplies metadata and usage ownership without storing the source transcript.
    conversation = Conversation(owner=request.user, platform=data["source"], title=data["title"])
    try:
        text, original, output, warnings = build_handover(
            conversation, messages, data["mode"], "",
            capture_warning="Based on the extracted conversation. Unloaded or unsupported content may be missing.",
        )
    except InputLimitError as error:
        return Response({"detail": str(error)}, status=413)
    except ProviderError as error:
        return Response({"detail": f"{error} Retry or choose Raw."}, status=error.status)
    return Response({
        "text": text, "original_token_estimate": original, "output_token_estimate": output,
        "warnings": warnings,
    })


@api_view(["POST"])
@authentication_classes([ExtensionAuthentication])
def save(request):
    form = SaveSerializer(data=request.data)
    form.is_valid(raise_exception=True)
    data = form.validated_data
    with transaction.atomic():
        summary = Summary.objects.select_related("conversation").filter(operation_id=data["operation_id"]).first()
        if summary is not None:
            if summary.conversation.owner_id != request.user.pk:
                return Response(status=404)
            if (summary.conversation.platform, summary.conversation.source_chat_id, summary.mode, summary.summary_text) != (
                data["source"], data["source_id"], data["mode"], data["text"],
            ):
                return Response({"detail": "This transfer was previously saved with different context."}, status=409)
            if "clipboard_copied" in data and summary.destination != data["destination"]:
                return Response({"detail": "This transfer was previously saved for a different destination."}, status=409)
            transfer = summary.transfers.filter(destination=summary.destination).order_by("pk").first()
            if transfer is None:
                return Response({"detail": "This transfer has no matching history entry."}, status=409)
            progress = [
                TransferHistory.Outcome.PENDING, TransferHistory.Outcome.FAILED,
                TransferHistory.Outcome.UNVERIFIED, TransferHistory.Outcome.INSERTED, TransferHistory.Outcome.COPIED,
            ]
            if transfer.outcome not in progress[3:] and progress.index(data["outcome"]) > progress.index(transfer.outcome):
                transfer.outcome = data["outcome"]
                transfer.destination = data["destination"]
                transfer.save(update_fields=["outcome", "destination"])
                summary.destination = data["destination"]
                summary.save(update_fields=["destination"])
        else:
            conversation, _ = Conversation.objects.get_or_create(
                owner=request.user, platform=data["source"], source_chat_id=data["source_id"],
                defaults={"title": data["title"], "capture_method": Conversation.CaptureMethod.MANUAL_IMPORT},
            )
            if "messages" in data:
                if data["title"] and conversation.title != data["title"]:
                    conversation.title = data["title"]
                    conversation.save(update_fields=["title", "updated_at"])
                Message.objects.bulk_create(
                    [Message(conversation=conversation, source_message_id=row["id"],
                             sequence=row["sequence"], role=row["role"], content=row["content"],
                             is_complete=row["is_complete"])
                     for row in data["messages"]],
                    update_conflicts=True, unique_fields=["conversation", "source_message_id"],
                    update_fields=["sequence", "role", "content", "is_complete", "updated_at"],
                )
            summary = Summary.objects.create(
                conversation=conversation, operation_id=data["operation_id"], source_title=data["title"],
                mode=data["mode"], summary_text=data["text"], destination=data["destination"],
                extracted_message_count=data["message_count"], coverage=data["coverage"],
                original_token_estimate=data["original_token_estimate"],
                output_token_estimate=estimate_tokens(data["text"]),
            )
            transfer = summary.transfers.create(destination=data["destination"], outcome=data["outcome"])
        if data.get("clipboard_copied"):
            summary.transfers.get_or_create(destination="copy", outcome=TransferHistory.Outcome.COPIED)
    return Response({"id": summary.pk, "title": summary.title, "outcome": transfer.outcome})

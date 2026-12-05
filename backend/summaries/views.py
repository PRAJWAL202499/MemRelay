from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from ai_engine.chunker import InputLimitError
from ai_engine.pipeline import build_handover, load_messages
from ai_engine.provider import ProviderError
from ai_engine.tokenizer import estimate_tokens
from conversations.models import Conversation, Platform

from .models import Summary


class SummarySerializer(serializers.ModelSerializer):
    title = serializers.CharField(read_only=True)
    source = serializers.CharField(source="conversation.platform", read_only=True)

    class Meta:
        model = Summary
        fields = (
            "id", "conversation_id", "title", "source", "mode", "destination", "created_at",
            "original_token_estimate", "output_token_estimate",
        )


class SummaryDetailSerializer(SummarySerializer):
    text = serializers.CharField(source="summary_text", read_only=True)

    class Meta(SummarySerializer.Meta):
        fields = (*SummarySerializer.Meta.fields, "text")


class SummaryEditSerializer(serializers.Serializer):
    # Raw transcripts can contain up to 500,000 message characters plus Markdown.
    text = serializers.CharField(max_length=750_000, trim_whitespace=False)

    def validate_text(self, value):
        if not value.strip():
            raise serializers.ValidationError("Enter some summary text.")
        return value


@api_view(["GET"])
def summary_list(request):
    summaries = Summary.objects.filter(conversation__owner=request.user).select_related(
        "conversation"
    ).order_by("-created_at", "-pk").defer("summary_text")
    return Response(SummarySerializer(summaries, many=True).data)


@api_view(["GET", "PATCH"])
def summary_detail(request, pk):
    summary = get_object_or_404(
        Summary.objects.select_related("conversation"), pk=pk, conversation__owner=request.user,
    )
    if request.method == "PATCH":
        if summary.operation_id:
            return Response({"detail": "This approved context is read-only."}, status=409)
        edit = SummaryEditSerializer(data=request.data)
        edit.is_valid(raise_exception=True)
        text = edit.validated_data["text"]
        count = estimate_tokens(text)
        updated = Summary.objects.filter(pk=pk, conversation__owner=request.user).update(
            summary_text=text, output_token_estimate=count,
        )
        if not updated:
            return Response({"detail": "Summary no longer exists."}, status=404)
        summary.summary_text = text
        summary.output_token_estimate = count
    return Response(SummaryDetailSerializer(summary).data)


class CompressSerializer(serializers.Serializer):
    conversation_id = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
    destination = serializers.ChoiceField(choices=Platform.choices)
    mode = serializers.ChoiceField(choices=Summary.Mode.choices, default=Summary.Mode.BALANCED)
    next_task = serializers.CharField(max_length=1000, allow_blank=True, default="")


@api_view(["POST"])
def compress(request):
    serializer = CompressSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    owned = Conversation.objects.filter(owner=request.user)
    conversation = get_object_or_404(owned, pk=data["conversation_id"])
    try:
        messages = load_messages(conversation)
        if not messages:
            return Response({"code": "empty_conversation", "detail": "No completed messages are saved."}, status=400)
        text, original, output, warnings = build_handover(
            conversation, messages, data["mode"], data["next_task"]
        )
    except InputLimitError as error:
        return Response({"code": "input_limit", "detail": str(error)}, status=413)
    except ProviderError as error:
        return Response({
            "code": error.code, "detail": f"{error} Retry or choose raw mode.",
        }, status=error.status)

    # Recheck after provider I/O in case the owner deleted the chat in another request.
    with transaction.atomic():
        conversation = get_object_or_404(owned, pk=conversation.pk)
        summary = Summary.objects.create(
            conversation=conversation, mode=data["mode"], destination=data["destination"],
            summary_text=text, original_token_estimate=original, output_token_estimate=output,
        )
    return Response({
        "summary_id": summary.pk,
        "text": text,
        "mode": summary.mode,
        "destination": summary.destination,
        "created_at": serializers.DateTimeField().to_representation(summary.created_at),
        "message_count": len(messages),
        "original_token_estimate": original,
        "output_token_estimate": output,
        "warnings": warnings,
    }, status=201)

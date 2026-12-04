from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import Conversation, Message
from .serializers import (
    ChatIdentitySerializer,
    ConversationDetailSerializer,
    ConversationSerializer,
    ConversationSyncSerializer,
    MessageSyncSerializer,
)


@api_view(["GET"])
def conversation_list(request):
    conversations = Conversation.objects.filter(owner=request.user)
    return Response(ConversationSerializer(conversations, many=True).data)


@api_view(["GET", "DELETE"])
def conversation_detail(request, conversation_id):
    conversations = Conversation.objects.filter(owner=request.user)
    if request.method == "DELETE":
        with transaction.atomic():
            conversation = get_object_or_404(conversations, pk=conversation_id)
            conversation.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    conversation = get_object_or_404(conversations, pk=conversation_id)
    return Response(ConversationDetailSerializer(conversation).data)


@api_view(["GET"])
def conversation_lookup(request):
    serializer = ChatIdentitySerializer(data=request.query_params)
    serializer.is_valid(raise_exception=True)
    conversation_id = Conversation.objects.filter(
        owner=request.user, **serializer.validated_data
    ).values_list("id", flat=True).first()
    return Response({"recorded": conversation_id is not None, "conversation_id": conversation_id})


@api_view(["POST"])
def conversation_sync(request):
    serializer = ConversationSyncSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    identity = {
        "owner": request.user,
        "platform": data["platform"],
        "source_chat_id": data["source_chat_id"],
    }

    with transaction.atomic():
        conversation = Conversation.objects.filter(**identity).first()
        created = conversation is None
        if created:
            if "capture_method" not in data:
                raise serializers.ValidationError(
                    {"capture_method": ["Choose new_chat or manual_import to start recording."]}
                )
            conversation = Conversation.objects.create(
                **identity, capture_method=data["capture_method"], title=data.get("title", "")
            )
        elif "title" in data and conversation.title != data["title"]:
            conversation.title = data["title"]
            conversation.save(update_fields=["title", "updated_at"])

    return Response(
        {"conversation": ConversationSerializer(conversation).data, "created": created},
        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
    )


@api_view(["POST"])
def message_sync(request):
    serializer = MessageSyncSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    with transaction.atomic():
        conversation = get_object_or_404(
            Conversation, owner=request.user, pk=data["conversation_id"]
        )
        messages = [Message(conversation=conversation, **item) for item in data["messages"]]
        Message.objects.bulk_create(
            messages,
            update_conflicts=True,
            unique_fields=["conversation", "source_message_id"],
            update_fields=["sequence", "role", "content", "is_complete", "updated_at"],
        )
        Conversation.objects.filter(pk=conversation.pk).update(updated_at=timezone.now())

    return Response({"saved_ids": [message.source_message_id for message in messages]})

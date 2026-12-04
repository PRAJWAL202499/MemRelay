from rest_framework import serializers

from .models import Conversation, Message, Platform


class ChatIdentitySerializer(serializers.Serializer):
    platform = serializers.ChoiceField(choices=Platform.choices)
    source_chat_id = serializers.CharField(max_length=255)


class ConversationSyncSerializer(ChatIdentitySerializer):
    title = serializers.CharField(max_length=255, allow_blank=True, required=False)
    capture_method = serializers.ChoiceField(
        choices=Conversation.CaptureMethod.choices, required=False
    )


class MessageInputSerializer(serializers.Serializer):
    source_message_id = serializers.CharField(max_length=255)
    sequence = serializers.IntegerField(min_value=1, max_value=2_147_483_647)
    role = serializers.ChoiceField(choices=Message.Role.choices)
    content = serializers.CharField(max_length=100_000, trim_whitespace=False)
    is_complete = serializers.BooleanField(default=True)

    def validate_is_complete(self, value):
        if not value:
            raise serializers.ValidationError("Only submitted prompts and completed replies can sync.")
        return value

    def validate_content(self, value):
        if not value.strip():
            raise serializers.ValidationError("Message content cannot be blank.")
        return value


class MessageSyncSerializer(serializers.Serializer):
    conversation_id = serializers.IntegerField(min_value=1, max_value=9_223_372_036_854_775_807)
    messages = MessageInputSerializer(many=True, allow_empty=False, max_length=100)

    def validate_messages(self, messages):
        ids = {message["source_message_id"] for message in messages}
        if len(ids) != len(messages):
            raise serializers.ValidationError("Use each source message ID once per batch.")

        sequences = [message["sequence"] for message in messages]
        if any(current >= following for current, following in zip(sequences, sequences[1:])):
            raise serializers.ValidationError("Send messages in strictly increasing sequence order.")

        if sum(len(message["content"]) for message in messages) > 500_000:
            raise serializers.ValidationError("Batch content cannot exceed 500,000 characters.")
        return messages


class ConversationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Conversation
        fields = [
            "id", "platform", "source_chat_id", "title", "capture_method",
            "created_at", "updated_at",
        ]


class MessageSerializer(serializers.ModelSerializer):
    class Meta:
        model = Message
        fields = ["source_message_id", "sequence", "role", "content", "is_complete", "updated_at"]


class ConversationDetailSerializer(ConversationSerializer):
    messages = MessageSerializer(many=True, read_only=True)

    class Meta(ConversationSerializer.Meta):
        fields = [*ConversationSerializer.Meta.fields, "messages"]

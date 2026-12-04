from django.db import transaction
from django.shortcuts import get_object_or_404

from .models import Conversation


@transaction.atomic
def delete_owned_conversation(owner, conversation_id):
    conversation = get_object_or_404(Conversation, owner=owner, pk=conversation_id)
    conversation.delete()

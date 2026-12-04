from django.contrib.auth import get_user_model
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from dev_dashboard.models import AIRequestLog
from summaries.models import Summary
from transfers.models import TransferHistory

from .models import Conversation, Message


class ConversationTests(APITestCase):
    list_url = "/api/conversations/"
    lookup_url = "/api/conversations/lookup/"
    sync_url = "/api/conversations/sync/"
    messages_url = "/api/messages/sync/"
    identity = {"platform": "chatgpt", "source_chat_id": "chat-abc"}
    prompt = {"source_message_id": "m01", "sequence": 1, "role": "user", "content": "Use Django"}
    reply = {"source_message_id": "m02", "sequence": 2, "role": "assistant", "content": "Use SQLite"}

    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.first_user = users.create_user(username="first")
        cls.second_user = users.create_user(username="second")
        cls.first_token = Token.objects.create(user=cls.first_user)
        cls.second_token = Token.objects.create(user=cls.second_user)

    def setUp(self):
        self.sign_in(self.first_token)

    def sign_in(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def sync_conversation(self, **fields):
        return self.client.post(self.sync_url, {**self.identity, **fields}, format="json")

    def create_conversation(self):
        response = self.sync_conversation(capture_method="new_chat", title="Django project")
        self.assertEqual(response.status_code, 201)
        return response.data["conversation"]["id"]

    def sync_messages(self, conversation_id, messages, **fields):
        return self.client.post(
            self.messages_url,
            {"conversation_id": conversation_id, "messages": messages, **fields},
            format="json",
        )

    def test_unauthenticated_requests_are_denied(self):
        self.client.credentials()
        for method, url in [
            ("get", self.list_url),
            ("get", self.lookup_url),
            ("get", f"{self.list_url}1/"),
            ("delete", f"{self.list_url}1/"),
            ("post", self.sync_url),
            ("post", self.messages_url),
        ]:
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 401)

    def test_lookup_is_read_only_and_creation_needs_capture_method(self):
        response = self.client.get(self.lookup_url, self.identity)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {"recorded": False, "conversation_id": None})
        self.assertFalse(Conversation.objects.exists())
        self.assertEqual(self.sync_conversation().status_code, 400)
        self.assertEqual(self.sync_conversation(capture_method="old_chat").status_code, 400)
        self.assertEqual(self.sync_conversation(platform="unsupported").status_code, 400)
        self.assertFalse(Conversation.objects.exists())

        imported = self.sync_conversation(capture_method="manual_import")
        self.assertEqual(imported.status_code, 201)
        conversation_id = imported.data["conversation"]["id"]
        lookup = self.client.get(self.lookup_url, self.identity)
        self.assertEqual(lookup.data, {"recorded": True, "conversation_id": conversation_id})
        resumed = self.sync_conversation(title="Renamed")
        self.assertEqual(resumed.status_code, 200)
        self.assertEqual(resumed.data["conversation"]["capture_method"], "manual_import")
        self.assertEqual(resumed.data["conversation"]["title"], "Renamed")

    def test_two_owners_cannot_read_update_or_delete_each_others_chats(self):
        first_id = self.create_conversation()
        self.assertEqual(self.sync_messages(first_id, [self.prompt]).status_code, 200)
        self.sign_in(self.second_token)

        detail_url = f"{self.list_url}{first_id}/"
        self.assertEqual(self.client.get(self.list_url).data, [])
        self.assertEqual(self.client.get(self.lookup_url, self.identity).data["recorded"], False)
        self.assertEqual(self.client.get(detail_url).status_code, 404)
        self.assertEqual(self.client.delete(detail_url).status_code, 404)
        self.assertEqual(self.sync_messages(first_id, [self.reply]).status_code, 404)
        self.assertEqual(self.sync_conversation(title="Foreign title").status_code, 400)

        second = self.sync_conversation(capture_method="manual_import", owner=self.first_user.pk)
        self.assertEqual(second.status_code, 201)
        second_id = second.data["conversation"]["id"]
        self.assertNotEqual(second_id, first_id)
        self.assertEqual(Conversation.objects.get(pk=second_id).owner, self.second_user)
        self.assertEqual(self.sync_messages(second_id, [self.reply]).status_code, 200)
        self.assertEqual(self.client.get(f"{self.list_url}{second_id}/").data["messages"][0]["role"], "assistant")
        self.assertEqual([chat["id"] for chat in self.client.get(self.list_url).data], [second_id])
        self.sign_in(self.first_token)
        first = self.client.get(detail_url).data
        self.assertEqual(first["title"], "Django project")
        self.assertEqual([message["source_message_id"] for message in first["messages"]], ["m01"])

    def test_repeated_sync_and_message_updates_by_stable_id(self):
        conversation_id = self.create_conversation()
        repeated = self.sync_conversation(capture_method="new_chat")
        self.assertEqual(repeated.status_code, 200)
        self.assertFalse(repeated.data["created"])
        self.assertEqual(repeated.data["conversation"]["id"], conversation_id)
        self.assertEqual(Conversation.objects.count(), 1)

        for _ in range(2):
            response = self.sync_messages(conversation_id, [self.prompt, self.reply])
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data, {"saved_ids": ["m01", "m02"]})
        self.assertEqual(Message.objects.count(), 2)

        original = Message.objects.get(source_message_id="m02")
        updated_reply = {**self.reply, "content": "  Use SQLite locally.\n", "sequence": 3}
        self.assertEqual(self.sync_messages(conversation_id, [updated_reply]).status_code, 200)
        original.refresh_from_db()
        self.assertEqual(original.content, updated_reply["content"])
        self.assertEqual(original.sequence, 3)
        detail = self.client.get(f"{self.list_url}{conversation_id}/")
        self.assertEqual([message["sequence"] for message in detail.data["messages"]], [1, 3])

    def test_invalid_batch_is_rejected_without_saving_any_messages(self):
        conversation_id = self.create_conversation()
        for reply in [
            {**self.reply, "role": "system"},
            {**self.reply, "sequence": 0},
            {**self.reply, "sequence": 1},
            {**self.reply, "source_message_id": "m01"},
            {**self.reply, "content": "x" * 100_001},
            {**self.reply, "is_complete": False},
            {**self.reply, "content": " \n "},
        ]:
            with self.subTest(fields=[key for key in reply if reply[key] != self.reply.get(key)]):
                response = self.sync_messages(conversation_id, [self.prompt, reply])
                self.assertEqual(response.status_code, 400)
                self.assertFalse(Message.objects.exists())
        self.assertEqual(self.sync_messages(conversation_id, [self.prompt] * 101).status_code, 400)
        self.assertEqual(self.sync_messages(conversation_id, []).status_code, 400)
        large_batch = [
            {**self.prompt, "source_message_id": f"large-{index}", "sequence": index, "content": "x" * 100_000}
            for index in range(1, 7)
        ]
        self.assertEqual(self.sync_messages(conversation_id, large_batch).status_code, 400)
        self.assertFalse(Message.objects.exists())

    def test_delete_cascades_and_message_retries_do_not_recreate_chat(self):
        conversation_id = self.create_conversation()
        self.assertEqual(self.sync_messages(conversation_id, [self.prompt]).status_code, 200)
        summary = Summary.objects.create(
            conversation_id=conversation_id, mode=Summary.Mode.BALANCED, summary_text="Test summary",
            original_token_estimate=10, output_token_estimate=2,
        )
        TransferHistory.objects.create(summary=summary, destination="claude", outcome="inserted")
        log = AIRequestLog.objects.create(
            owner=self.first_user, conversation_id=conversation_id, model="test",
            duration_ms=50, status=AIRequestLog.Status.SUCCESS,
        )
        detail_url = f"{self.list_url}{conversation_id}/"
        self.assertEqual(self.client.delete(detail_url).status_code, 204)
        self.assertEqual(self.client.get(detail_url).status_code, 404)
        self.assertEqual(self.sync_messages(conversation_id, [self.prompt]).status_code, 404)
        self.assertEqual(self.client.get(self.lookup_url, self.identity).data["recorded"], False)
        self.assertFalse(Conversation.objects.exists())
        self.assertFalse(Message.objects.exists())
        self.assertFalse(Summary.objects.exists())
        self.assertFalse(TransferHistory.objects.exists())
        log.refresh_from_db()
        self.assertIsNone(log.conversation_id)

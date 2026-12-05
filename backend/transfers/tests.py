from unittest.mock import patch

from django.contrib.auth import get_user_model
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient, APITestCase

from ai_engine.tokenizer import estimate_tokens
from conversations.models import Conversation, Message
from summaries.models import Summary
from transfers.models import TransferHistory


class TransferHistoryTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.owner = users.create_user("owner")
        cls.other = users.create_user("other")
        cls.chat = Conversation.objects.create(
            owner=cls.owner, platform="chatgpt", source_chat_id="p05", title="Source chat",
            capture_method="manual_import",
        )
        Message.objects.create(
            conversation=cls.chat, source_message_id="m1", role="user", sequence=1, content="Original prompt",
        )

    def token_client(self, user):
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Token {Token.objects.create(user=user).key}")
        return client

    @patch("ai_engine.provider.request_completion")
    def test_generate_edit_record_and_read_without_provider(self, provider):
        client = self.token_client(self.owner)
        payload = {"conversation_id": self.chat.pk, "destination": "claude", "mode": "raw"}
        generated = client.post("/api/compress/", payload, format="json")
        self.assertEqual(generated.status_code, 201)
        repeated = client.post("/api/compress/", payload, format="json")
        sid = generated.data["summary_id"]
        other_id = repeated.data["summary_id"]
        self.assertNotEqual(sid, other_id)
        url = f"/api/summaries/{sid}/"
        self.assertEqual(client.get(url).data["text"], generated.data["text"])
        text = "  Approved résumé\n\nkeep spaces  \n"
        edited = client.patch(url, {"text": text}, format="json")
        self.assertEqual(edited.status_code, 200)
        self.assertEqual(edited.data["text"], text)
        self.assertEqual(edited.data["output_token_estimate"], estimate_tokens(text))
        self.assertEqual(edited.data["original_token_estimate"], generated.data["original_token_estimate"])
        self.assertEqual(client.patch(url, {"text": "  \n"}, format="json").status_code, 400)
        listed = client.get("/api/summaries/").data
        self.assertEqual([record["id"] for record in listed], [other_id, sid])
        self.assertNotIn("text", listed[0])
        self.assertEqual(listed[0]["conversation_id"], self.chat.pk)
        self.assertEqual(listed[0]["title"], "Source chat")
        self.assertEqual(listed[0]["source"], "chatgpt")
        attempt = {"summary_id": sid, "destination": "claude", "outcome": "failed"}
        self.assertEqual(client.post("/api/transfer/", {**attempt, "outcome": "continued"}, format="json").status_code, 400)
        self.assertEqual(client.post("/api/transfer/", {**attempt, "destination": "gemini"}, format="json").status_code, 400)
        self.assertEqual(client.get("/api/history/").data, [])
        self.assertEqual(client.post("/api/transfer/", attempt, format="json").status_code, 201)
        self.assertEqual(client.get(url).data["text"], text)
        self.assertEqual(client.post("/api/transfer/", {**attempt, "outcome": "copied"}, format="json").status_code, 201)
        self.assertEqual([item["outcome"] for item in client.get("/api/history/").data], ["copied", "failed"])
        self.assertTrue(Summary.objects.filter(pk=other_id, transfers__isnull=True).exists())
        provider.assert_not_called()

    def test_owner_scope_and_legacy_destination(self):
        client = self.token_client(self.owner)
        other = self.token_client(self.other)
        summary = Summary.objects.create(
            conversation=self.chat, mode="balanced", summary_text="Saved summary", destination="",
            original_token_estimate=100, output_token_estimate=20,
        )
        url = f"/api/summaries/{summary.pk}/"
        attempt = {"summary_id": summary.pk, "destination": "gemini", "outcome": "inserted"}
        self.assertEqual(self.client.get("/api/summaries/").status_code, 401)
        self.assertEqual(other.get(url).status_code, 404)
        self.assertEqual(other.patch(url, {"text": "Other user"}, format="json").status_code, 404)
        self.assertEqual(other.post("/api/transfer/", attempt, format="json").status_code, 404)
        self.assertFalse(TransferHistory.objects.exists())
        self.assertEqual(client.post("/api/transfer/", attempt, format="json").status_code, 201)
        self.assertEqual(other.get("/api/history/").data, [])
        self.assertEqual(other.get("/api/summaries/").data, [])
        self.assertEqual(client.get(url).data["text"], "Saved summary")

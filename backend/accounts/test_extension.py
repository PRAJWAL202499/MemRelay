from datetime import timedelta
from hashlib import sha256
from uuid import uuid4
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from conversations.models import Conversation, Message
from summaries.models import Summary
from transfers.models import TransferHistory

from .models import ExtensionHandoff, ExtensionSession


class ExtensionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = get_user_model().objects.create_user("fixture-owner")
        cls.other = get_user_model().objects.create_user("fixture-other")
        cls.chat = Conversation.objects.create(
            owner=cls.owner, platform="chatgpt", source_chat_id="fixture-source",
            title="Historical title", capture_method=Conversation.CaptureMethod.NEW_CHAT,
        )
        Message.objects.create(
            conversation=cls.chat, role="user", source_message_id="original", sequence=1, content="Existing message",
        )

    def setUp(self):
        self.browser = Client(enforce_csrf_checks=True)
        self.browser.force_login(self.owner)
        self.extension = APIClient()
        self.verifier = uuid4().hex * 2
        self.challenge = sha256(self.verifier.encode()).hexdigest()
        self.approval = f"/extension/authorize/{self.challenge}/"
        self.assertEqual(self.extension.post("/api/extension/start/", {"challenge": self.challenge}, format="json").status_code, 201)

    def approve(self):
        self.assertEqual(self.browser.get(self.approval).status_code, 200)
        csrf = self.browser.cookies["csrftoken"].value
        self.assertEqual(self.browser.post(self.approval, {"csrfmiddlewaretoken": csrf}).status_code, 200)

    def redeem(self):
        return self.extension.post("/api/extension/redeem/", {"verifier": self.verifier}, format="json")

    def connect(self):
        self.approve()
        token = self.redeem().data["token"]
        self.extension.credentials(HTTP_AUTHORIZATION="Extension " + token)
        return token

    def test_proof_of_possession_csrf_and_single_use(self):
        self.assertEqual(self.redeem().status_code, 202)
        self.assertEqual(self.browser.post(self.approval).status_code, 403)
        token = self.connect()
        self.assertNotEqual(token, ExtensionSession.objects.get().digest)
        self.assertEqual(self.redeem().status_code, 404)
        self.assertEqual(self.extension.post("/api/extension/redeem/", {"verifier": self.challenge}, format="json").status_code, 404)
        self.assertEqual(self.extension.get("/api/extension/session/").data["user_id"], self.owner.pk)
        self.assertEqual(self.extension.delete("/api/extension/session/").status_code, 204)
        self.assertEqual(self.extension.get("/api/extension/session/").status_code, 401)

    def test_expiry_and_website_logout_revoke_session(self):
        self.connect()
        sessions = ExtensionSession.objects.all()
        expiry = sessions.get().expires_at
        sessions.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.extension.get("/api/extension/session/").status_code, 401)
        sessions.update(expires_at=expiry)
        self.assertEqual(self.extension.get("/api/extension/session/").status_code, 200)
        csrf = self.browser.cookies["csrftoken"].value
        self.assertEqual(self.browser.post("/logout/", {"csrfmiddlewaretoken": csrf}).status_code, 302)
        self.assertEqual(self.extension.get("/api/extension/session/").status_code, 401)

    def test_expired_approval_is_unusable(self):
        ExtensionHandoff.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.redeem().status_code, 404)
        self.assertEqual(self.browser.get(self.approval).status_code, 404)

    def test_final_edited_raw_history_is_idempotent_and_owner_scoped(self):
        self.connect()
        data = {
            "source": "chatgpt", "source_id": "fixture-source", "title": "Captured title", "mode": "raw",
            "destination": "claude", "outcome": "failed", "coverage": "best_effort", "message_count": 2,
            "original_token_estimate": 80, "operation_id": str(uuid4()), "text": "The edited context.\n",
        }
        url = "/api/extension/history/"
        with patch("ai_engine.provider.request_completion") as provider:
            result = self.extension.post(url, data, format="json")
            self.assertEqual(result.status_code, 200, result.data)
            saved_pk = result.data["id"]
            data.update(outcome="copied", destination="copy")
            for _ in range(2):
                result = self.extension.post(url, data, format="json")
                self.assertEqual(result.data, {"id": saved_pk, "title": "Captured title", "outcome": "copied"})
            provider.assert_not_called()
        self.assertEqual(TransferHistory.objects.count(), 1)
        self.assertEqual(Summary.objects.get().summary_text, "The edited context.\n")
        self.assertEqual(Conversation.objects.get().title, "Historical title")
        self.assertEqual(Message.objects.get().content, "Existing message")
        foreign = Client()
        foreign.force_login(self.other)
        self.assertEqual(foreign.get(f"/summaries/{saved_pk}/").status_code, 404)
        self.assertEqual(foreign.post(f"/summaries/{saved_pk}/delete/").status_code, 404)
        self.assertContains(self.browser.get("/summaries/?destination=copy"), "Captured title")

    def test_authenticated_overlay_setting(self):
        self.connect()
        self.assertTrue(self.extension.get("/api/extension/session/").data["overlay_enabled"])
        csrf = self.browser.cookies["csrftoken"].value
        self.assertEqual(self.browser.post("/account/", {"csrfmiddlewaretoken": csrf}).status_code, 302)
        self.assertFalse(self.extension.get("/api/extension/session/").data["overlay_enabled"])

    def test_raw_writes_ordered_native_messages_once_and_keeps_approved_history(self):
        self.connect()
        data = {
            "source": "chatgpt", "source_id": "fixture-source", "title": "Raw source", "mode": "raw",
            "destination": "copy", "outcome": "copied", "coverage": "complete", "message_count": 2,
            "original_token_estimate": 20, "operation_id": str(uuid4()), "text": "Edited approval.",
            "messages": [
                {"id": "native-prompt", "sequence": 2, "role": "user", "content": "New prompt"},
                {"id": "native-reply", "sequence": 3, "role": "assistant", "content": "New reply"},
            ],
        }
        url = "/api/extension/history/"
        with patch("ai_engine.provider.request_completion") as provider:
            first = self.extension.post(url, data, format="json")
            self.assertEqual(first.status_code, 200, first.data)
            self.assertEqual(self.extension.post(url, data, format="json").data, first.data)
            provider.assert_not_called()
        self.assertEqual(list(self.chat.messages.values_list("source_message_id", "sequence")), [
            ("original", 1), ("native-prompt", 2), ("native-reply", 3),
        ])
        detail = self.browser.get(f"/conversations/{self.chat.pk}/")
        self.assertContains(detail, "New prompt")
        self.assertContains(detail, "New reply")
        self.assertEqual(TransferHistory.objects.count(), 1)
        self.assertEqual(Summary.objects.get().summary_text, "Edited approval.")
        data["operation_id"] = str(uuid4())
        data["messages"].reverse()
        self.assertEqual(self.extension.post(url, data, format="json").status_code, 400)

    def test_p02_saves_transcript_before_insertion_and_records_fallback_idempotently(self):
        self.connect()
        url = "/api/extension/history/"
        data = {
            "source": "gemini", "source_id": "fresh-raw", "title": "Fresh Raw", "mode": "raw",
            "destination": "chatgpt", "outcome": "pending", "coverage": "partial", "message_count": 2,
            "original_token_estimate": 20, "operation_id": str(uuid4()),
            "text": "Edited 日本語\n\n```python\n  pass\n```\n", "clipboard_copied": False,
            "messages": [
                {"id": "native-user", "sequence": 1, "role": "user", "content": "password=[REDACTED]"},
                {"id": "native-assistant", "sequence": 2, "role": "assistant", "content": "Original **reply**"},
            ],
        }
        with patch("ai_engine.provider.request_completion") as provider:
            self.assertEqual(self.extension.post(url, {**data, "messages": []}, format="json").status_code, 400)
            first = self.extension.post(url, data, format="json")
            self.assertEqual(first.status_code, 200, first.data)
            self.assertEqual(first.data["outcome"], "pending")
            for outcome, fallback in [("unverified", False), ("unverified", True), ("inserted", True), ("pending", False)]:
                result = self.extension.post(url, {**data, "outcome": outcome, "clipboard_copied": fallback}, format="json")
                self.assertEqual(result.status_code, 200, result.data)
                self.assertEqual(result.data["id"], first.data["id"])
            provider.assert_not_called()
        summary = Summary.objects.get(pk=first.data["id"])
        self.assertEqual(summary.summary_text, data["text"])
        self.assertEqual(summary.coverage, "partial")
        self.assertEqual(summary.destination, "chatgpt")
        self.assertCountEqual(summary.transfers.values_list("destination", "outcome"),
                              [("chatgpt", "inserted"), ("copy", "copied")])
        self.assertEqual(summary.conversation.owner, self.owner)
        detail_url = f"/conversations/{summary.conversation_id}/"
        detail = self.browser.get(detail_url)
        self.assertContains(detail, "password=[REDACTED]")
        self.assertContains(detail, "Original **reply**")
        self.assertNotContains(detail, "No messages yet")
        self.assertEqual(summary.conversation.messages.count(), 2)
        for suffix in ("txt", "md"):
            response = self.browser.get(f"/summaries/{summary.pk}/download/{suffix}/")
            self.assertEqual(b"".join(response.streaming_content).decode("utf-8"), data["text"])
        self.browser.force_login(self.other)
        self.assertEqual(self.browser.get(detail_url).status_code, 404)
        self.assertEqual(self.browser.get(f"/summaries/{summary.pk}/download/md/").status_code, 404)
        verifier = uuid4().hex * 2
        challenge = sha256(verifier.encode()).hexdigest()
        self.extension.post("/api/extension/start/", {"challenge": challenge}, format="json")
        approval = f"/extension/authorize/{challenge}/"
        self.browser.get(approval)
        self.browser.post(approval, {"csrfmiddlewaretoken": self.browser.cookies["csrftoken"].value})
        other = self.extension.post("/api/extension/redeem/", {"verifier": verifier}, format="json").data["token"]
        self.extension.credentials(HTTP_AUTHORIZATION="Extension " + other)
        self.assertEqual(self.extension.post(url, data, format="json").status_code, 404)

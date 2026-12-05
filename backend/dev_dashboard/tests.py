from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import DatabaseError
from django.test import TestCase
from django.urls import reverse

from conversations.models import Conversation, Message
from summaries.models import Summary
from transfers.models import TransferHistory

from .models import AIRequestLog


class DeveloperDashboardTests(TestCase):
    def setUp(self):
        self.enterContext(self.settings(MEMRELAY_DEVELOPER_USER_ID=str(self.staff.pk)))

    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.staff = users.create_superuser(username="operator", email="operator@example.test", password="staff-password")
        cls.member = users.create_user(username="member", email="member@example.test")
        for owner, platform in [(cls.staff, "chatgpt"), (cls.member, "claude")]:
            chat = Conversation.objects.create(
                owner=owner, platform=platform, source_chat_id="sample",
                title="Private chat title", capture_method="new_chat",
            )
            Message.objects.create(
                conversation=chat, source_message_id="first", sequence=1, role="user",
                content="Private message text",
            )
            for _ in range(2):
                summary = Summary.objects.create(
                    conversation=chat, mode="balanced", summary_text="Private summary text",
                    original_token_estimate=10, output_token_estimate=5,
                )
                TransferHistory.objects.create(summary=summary, destination="gemini", outcome="copied")

    def test_designated_owner_only_and_builtin_user_admin(self):
        self.client.force_login(self.member)
        self.assertContains(self.client.get(reverse("developer")), "Access denied", status_code=403)
        self.member.is_staff = True
        self.member.save(update_fields=["is_staff"])
        self.assertContains(self.client.get(reverse("developer")), "Access denied", status_code=403)
        self.assertNotContains(self.client.get(reverse("website:dashboard")), 'href="/developer/"')
        self.client.force_login(self.staff)
        with self.settings(MEMRELAY_DEVELOPER_USER_ID=""):
            self.assertEqual(self.client.get(reverse("developer")).status_code, 403)
        response = self.client.get(reverse("developer"))
        self.assertContains(response, reverse("admin:auth_user_changelist"))
        self.assertContains(self.client.get(reverse("admin:auth_user_change", args=[self.member.pk])), 'name="is_active"')

    def test_real_counts_and_honest_empty_ai_status(self):
        self.member.is_active = False
        self.member.save(update_fields=["is_active"])
        self.client.force_login(self.staff)
        response = self.client.get(reverse("developer"))
        context = response.context
        self.assertEqual(len(context["users"]), 2)
        self.assertEqual(context["totals"], {"conversations": 2, "messages": 2, "summaries": 4})
        for account in context["users"]:
            self.assertEqual((account["conversations"], account["messages"], account["summaries"]), (1, 1, 2))
        self.assertEqual(dict(context["platforms"]), {"ChatGPT": 1, "Claude": 1, "Gemini": 0})
        self.assertEqual(dict(context["outcomes"]), {
            "Awaiting transfer result": 0, "Inserted": 0, "Copied": 4, "Insertion unverified": 0, "Failed": 0,
        })
        self.assertEqual(context["ai_count"], 0)
        self.assertContains(response, "Disabled")
        self.assertContains(response, "No requests logged")
        self.assertContains(response, "Not measured")
        self.assertContains(response, "Queries passed")
        self.assertContains(response, "UTC")
        for private in ["Private chat title", "Private message text", "Private summary text", self.staff.password]:
            self.assertNotContains(response, private)

    def test_reports_ai_usage_only_when_logged(self):
        AIRequestLog.objects.create(
            owner=self.staff, model="synthetic", duration_ms=120, status="success",
            input_tokens=0, output_tokens=20,
        )
        AIRequestLog.objects.create(
            owner=self.member, model="synthetic", duration_ms=80, status="failed",
            error_code="synthetic-error",
        )
        self.client.force_login(self.staff)
        response = self.client.get(reverse("developer"))
        self.assertEqual(response.context["ai_count"], 2)
        self.assertEqual(response.context["latest_ai"].status, "failed")
        self.assertEqual(dict(response.context["ai_statuses"]), {"Success": 1, "Failed": 1})
        self.assertEqual(response.context["ai_usage"], {"input_tokens": 0, "output_tokens": 20, "average_duration": 100.0})
        self.assertContains(response, "100 ms")

    def test_latest_sync_uses_message_timestamp_instead_of_chat_metadata(self):
        self.client.force_login(self.staff)
        latest_message = Message.objects.latest("updated_at")
        latest = latest_message.updated_at
        chat = latest_message.conversation
        chat.title = "Renamed after sync"
        chat.save(update_fields=["title", "updated_at"])
        Conversation.objects.create(
            owner=self.staff, platform="gemini", source_chat_id="empty", capture_method="new_chat",
        )
        response = self.client.get(reverse("developer"))
        self.assertEqual(response.context["latest_sync"], latest)
        self.assertContains(response, "Last recorded sync")
        self.assertContains(response, "Recent sync errors")

    def test_reports_database_error_without_fabricated_counts(self):
        self.client.force_login(self.staff)
        with patch("dev_dashboard.views.usage_context", side_effect=DatabaseError("Internal error")):
            response = self.client.get(reverse("developer"))
        self.assertContains(response, "Query failed", status_code=503)
        self.assertContains(response, "Usage metrics are temporarily unavailable", status_code=503)
        self.assertNotContains(response, "Internal error", status_code=503)

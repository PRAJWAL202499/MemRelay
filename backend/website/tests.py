import json
import re

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse

from conversations.models import Conversation, Message
from summaries.models import Summary
from transfers.models import TransferHistory


class SessionTests(TestCase):
    def test_register_sign_in_and_post_logout_with_csrf(self):
        client = Client(enforce_csrf_checks=True)
        register_url = reverse("website:register")
        login_url = reverse("website:login")
        logout_url = reverse("website:logout")
        dashboard_url = reverse("website:dashboard")
        self.assertContains(client.get(register_url), "Create your account")
        self.assertEqual(client.post(register_url, {}).status_code, 403)
        csrf = client.cookies["csrftoken"].value

        data = {
            "username": "student", "email": "student@example.test",
            "password1": "RelaY-college!945", "password2": "different",
            "csrfmiddlewaretoken": csrf,
        }
        self.assertContains(client.post(register_url, data), "didn’t match")
        data["password2"] = data["password1"]
        self.assertRedirects(client.post(register_url, data), login_url)
        user = get_user_model().objects.get(username="student")
        self.assertTrue(user.check_password(data["password1"]))

        self.assertRedirects(client.get(dashboard_url), f"{login_url}?next={dashboard_url}")
        self.assertContains(client.get(login_url), "Sign in")
        login_data = {"username": "student", "password": "wrong", "csrfmiddlewaretoken": csrf}
        self.assertContains(client.post(login_url, login_data), "correct username and password")
        login_data["password"] = data["password1"]
        self.assertRedirects(client.post(f"{login_url}?next=/account/", login_data), "/account/")
        self.assertContains(client.get(dashboard_url), "Workspace overview")

        self.assertEqual(client.get(logout_url).status_code, 405)
        self.assertEqual(client.post(logout_url).status_code, 403)
        rotated_token = client.cookies["csrftoken"].value
        self.assertRedirects(client.post(logout_url, {"csrfmiddlewaretoken": rotated_token}), "/")
        self.assertRedirects(client.get(dashboard_url), f"{login_url}?next={dashboard_url}")

    def test_inactive_user_cannot_sign_in(self):
        get_user_model().objects.create_user(username="disabled", password="test-pass", is_active=False)
        response = self.client.post(reverse("website:login"), {
            "username": "disabled", "password": "test-pass",
        })
        self.assertContains(response, "correct username and password")
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_private_pages_require_sign_in(self):
        self.assertContains(self.client.get("/"), "Carry your context forward")
        paths = [
            "/dashboard/", "/conversations/", "/conversations/1/", "/conversations/1/delete/",
            "/summaries/", "/summaries/1/", "/summaries/1/download/txt/", "/transfers/",
            "/account/", "/developer/",
        ]
        for path in paths:
            with self.subTest(path=path):
                self.assertRedirects(self.client.get(path), f"/login/?next={path}")


class WorkspaceTests(TestCase):
    summary_text = "# Saved context\n\n<script>example()</script>\nUse SQLite.\n"

    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.owner = users.create_user(username="owner")
        cls.other = users.create_user(username="other")
        cls.chat = Conversation.objects.create(
            owner=cls.owner, platform="chatgpt", source_chat_id="own", title="Django project",
            capture_method="new_chat",
        )
        Conversation.objects.create(
            owner=cls.owner, platform="claude", source_chat_id="own-2", title="Django demo",
            capture_method="manual_import",
        )
        cls.other_chat = Conversation.objects.create(
            owner=cls.other, platform="chatgpt", source_chat_id="other", title="Private project",
            capture_method="manual_import",
        )
        Message.objects.create(
            conversation=cls.chat, source_message_id="reply", role="assistant", sequence=2,
            content="print('<script>code()</script>')",
        )
        Message.objects.create(
            conversation=cls.chat, source_message_id="prompt", role="user", sequence=1,
            content="Explain a Django query.",
        )
        Message.objects.create(
            conversation=cls.other_chat, source_message_id="private", role="user", sequence=1,
            content="Another account's note",
        )
        cls.summary = Summary.objects.create(
            conversation=cls.chat, mode="balanced", summary_text=cls.summary_text,
            original_token_estimate=40, output_token_estimate=10, destination="claude",
        )
        Summary.objects.create(
            conversation=cls.chat, mode="detailed", summary_text="Second version",
            original_token_estimate=60, output_token_estimate=40,
        )
        Summary.objects.create(
            conversation=cls.chat, mode="raw", summary_text="Raw counterpart",
            original_token_estimate=100, output_token_estimate=100,
        )
        cls.other_summary = Summary.objects.create(
            conversation=cls.other_chat, mode="balanced", summary_text="Private summary",
            original_token_estimate=10, output_token_estimate=8,
        )
        TransferHistory.objects.create(summary=cls.summary, destination="claude", outcome="inserted")
        TransferHistory.objects.create(summary=cls.other_summary, destination="gemini", outcome="failed")

    def setUp(self):
        self.client.force_login(self.owner)

    def test_overview_and_account_use_owned_data(self):
        context = self.client.get(reverse("website:dashboard")).context
        self.assertEqual(context["chat_count"], 2)
        self.assertEqual(context["message_count"], 2)
        self.assertEqual(context["summary_count"], 3)
        self.assertEqual(context["transfer_count"], 1)
        self.assertEqual(context["reduction"], 50.0)

        self.client.force_login(self.other)
        context = self.client.get(reverse("website:dashboard")).context
        self.assertEqual(context["chat_count"], 1)
        self.assertEqual(context["message_count"], 1)
        self.assertEqual(context["summary_count"], 1)
        self.assertEqual(context["reduction"], 20.0)
        self.assertContains(self.client.get(reverse("website:account")), "None provided")

    def test_conversation_search_filter_ordering_and_delete(self):
        list_url = reverse("website:conversations")
        response = self.client.get(list_url, {"q": "dJAnGo"})
        self.assertContains(response, "Django project")
        self.assertContains(response, "Django demo")
        self.assertNotContains(response, "Private project")
        response = self.client.get(list_url, {"q": "django", "platform": "chatgpt"})
        self.assertContains(response, "Django project")
        self.assertNotContains(response, "Django demo")
        self.assertContains(self.client.get(list_url, {"q": "no match"}), "No matching conversations")

        detail = reverse("website:conversation", args=[self.chat.pk])
        response = self.client.get(detail)
        html = response.content.decode()
        self.assertLess(html.index("Explain a Django query."), html.index("code()"))
        self.assertContains(response, "&lt;script&gt;code()&lt;/script&gt;")
        self.assertNotContains(response, "<script>code()</script>")

        delete = reverse("website:conversation-delete", args=[self.chat.pk])
        self.assertContains(self.client.get(delete), "Delete conversation?")
        self.assertTrue(Conversation.objects.filter(pk=self.chat.pk).exists())
        csrf_client = Client(enforce_csrf_checks=True)
        csrf_client.force_login(self.owner)
        self.assertEqual(csrf_client.post(delete).status_code, 403)
        self.assertRedirects(self.client.post(delete), list_url)
        self.assertEqual(self.client.get(detail).status_code, 404)
        self.assertFalse(Summary.objects.filter(pk=self.summary.pk).exists())
        self.assertFalse(TransferHistory.objects.filter(summary_id=self.summary.pk).exists())

    def test_summary_view_clipboard_payload_and_downloads(self):
        response = self.client.get(reverse("website:summaries"))
        self.assertContains(response, "Django project")
        self.assertNotContains(response, "Private project")
        detail = self.client.get(reverse("website:summary", args=[self.summary.pk]))
        self.assertContains(detail, "Copy summary")
        self.assertContains(detail, "&lt;script&gt;example()&lt;/script&gt;")
        copy_data = re.search(r'<script id="summary-data" type="application/json">(.*?)</script>',
                              detail.content.decode()).group(1)
        self.assertEqual(json.loads(copy_data), self.summary_text)
        for kind, mime in [("txt", "text/plain"), ("md", "text/markdown")]:
            with self.subTest(kind=kind):
                response = self.client.get(reverse("website:summary-download", args=[self.summary.pk, kind]))
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response["Content-Type"], f"{mime}; charset=utf-8")
                self.assertIn(f'memrelay-summary-{self.summary.pk}.{kind}', response["Content-Disposition"])
                self.assertEqual(b"".join(response.streaming_content), self.summary_text.encode())
        self.assertEqual(self.client.get(reverse("website:summary-download", args=[self.summary.pk, "pdf"])).status_code, 404)

    def test_summary_filters_combine_with_owner_scope(self):
        url = reverse("website:summaries")
        filters = {"q": "<script>", "source": "chatgpt", "mode": "balanced", "destination": "claude"}
        response = self.client.get(url, filters)
        self.assertEqual(list(response.context["summaries"]), [self.summary])
        self.assertContains(response, "ChatGPT → Claude")
        self.assertContains(response, "40 original / 10 saved")
        self.assertContains(self.client.get(url, {**filters, "mode": "raw"}), "No matching summaries")
        self.assertContains(self.client.get(url, {"q": "Private summary"}), "No matching summaries")

    def test_cross_user_denial_and_transfer_history(self):
        routes = [
            ("get", "conversation", [self.other_chat.pk]),
            ("get", "conversation-delete", [self.other_chat.pk]),
            ("post", "conversation-delete", [self.other_chat.pk]),
            ("get", "summary", [self.other_summary.pk]),
            ("get", "summary-download", [self.other_summary.pk, "txt"]),
            ("get", "summary-download", [self.other_summary.pk, "md"]),
        ]
        for method, route, args in routes:
            with self.subTest(route=route, method=method):
                self.assertEqual(getattr(self.client, method)(reverse(f"website:{route}", args=args)).status_code, 404)
        self.assertTrue(Conversation.objects.filter(pk=self.other_chat.pk).exists())
        history = self.client.get(reverse("website:transfers"))
        self.assertContains(history, "Inserted")
        self.assertNotContains(history, "Failed")
        self.assertNotContains(history, "Private project")

    def test_empty_workspace(self):
        self.client.force_login(get_user_model().objects.create_user(username="new"))
        for route, heading in [
            ("dashboard", "Not measured"), ("conversations", "No conversations yet"),
            ("summaries", "No saved summaries yet"), ("transfers", "No transfer attempts yet"),
        ]:
            self.assertContains(self.client.get(reverse(f"website:{route}")), heading)

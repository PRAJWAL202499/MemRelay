import json
from unittest.mock import patch
from urllib.error import URLError

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import SimpleTestCase, override_settings
from rest_framework.authtoken.models import Token
from rest_framework.test import APITransactionTestCase

from ai_engine.provider import ProviderError, request_completion
from ai_engine.summarizer import FACT_SECTIONS
from conversations.models import Conversation, Message
from dev_dashboard.models import AIRequestLog
from transfers.models import TransferHistory

from .models import Summary


def completion(**sections):
    extraction = {field: [] for field in (*FACT_SECTIONS, "decisions", "excerpts")}
    extraction.update(sections)
    return {
        "choices": [{"message": {"content": json.dumps(extraction)}, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": 750, "completion_tokens": 190},
    }


@override_settings(
    MEMRELAY_AI_BASE_URL="https://example.test/v1",
    MEMRELAY_AI_MODEL="test-model",
    MEMRELAY_AI_API_KEY="fixture-only",
)
class CompressTests(APITransactionTestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user(username="owner", is_staff=True)
        self.enterContext(self.settings(MEMRELAY_DEVELOPER_USER_ID=str(self.owner.pk)))
        self.token = Token.objects.create(user=self.owner)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {self.token.key}")
        self.chat = Conversation.objects.create(
            owner=self.owner, platform="chatgpt", source_chat_id="chat", capture_method="manual_import",
        )
        patcher = patch("ai_engine.provider.request_completion")
        self.provider = patcher.start()
        self.addCleanup(patcher.stop)

    def message(self, sequence, content, **fields):
        return Message.objects.create(
            conversation=self.chat, sequence=sequence, source_message_id=f"m{sequence}",
            role="user", content=content, **fields,
        )

    def post(self, **fields):
        return self.client.post("/api/compress/", {
            "conversation_id": self.chat.pk, "destination": "claude", **fields,
        }, format="json")

    def test_short_chat_saves_new_summary_for_each_request_and_feeds_staff_metrics(self):
        later = self.message(2, "Login is complete.")
        first = self.message(1, "Build the Django demo.")
        self.message(3, "An old incomplete row.", is_complete=False)

        def extract(config, prompt, data, max_tokens):
            self.assertFalse(connection.in_atomic_block)
            self.assertIn("untrusted historical data", prompt)
            self.assertEqual(config[1], "test-model")
            historical = json.loads(data)["historical_messages"]
            self.assertEqual([item["id"] for item in historical], [first.pk, later.pk])
            self.assertNotIn("Check registration", data)
            self.assertNotIn("Injected client transcript", data)
            self.assertEqual(max_tokens, 2048)
            return completion(
                objective=[{"text": "Build the demo.", "message_ids": [first.pk]}],
                completed=[{"text": "Login is complete.", "message_ids": [later.pk]}],
            )

        self.provider.side_effect = extract
        response = self.post(next_task="Check registration", messages=["Injected client transcript"])
        self.assertEqual(response.status_code, 201, response.data)
        data = response.data
        self.assertEqual(data["mode"], "balanced")
        self.assertEqual(data["message_count"], 2)
        self.assertIn("## Next task\nCheck registration", data["text"])
        self.assertIn("The handover exceeds the approximate compression target.", data["warnings"])
        summary = Summary.objects.get(pk=data["summary_id"])
        self.assertEqual(summary.summary_text, data["text"])
        self.assertEqual(summary.original_token_estimate, data["original_token_estimate"])
        self.assertEqual(summary.output_token_estimate, data["output_token_estimate"])
        self.assertEqual(summary.destination, "claude")
        self.assertEqual(summary.conversation_id, self.chat.pk)
        self.assertTrue(data["created_at"].endswith("Z"))
        self.assertEqual(self.post(mode="detailed").status_code, 201)
        self.assertEqual(set(self.chat.summaries.values_list("mode", flat=True)), {"balanced", "detailed"})
        self.assertEqual(self.provider.call_count, 2)
        self.assertFalse(TransferHistory.objects.exists())

        self.client.force_login(self.owner)
        staff = self.client.get("/developer/")
        self.assertEqual(staff.context["ai_count"], 2)
        self.assertEqual(staff.context["ai_usage"]["input_tokens"], 1500)
        self.assertEqual(staff.context["latest_ai"].status, "success")
        self.assertNotContains(staff, first.content)
        self.assertEqual(self.provider.call_count, 2)

    def test_multiple_chunks_overlap_merge_scoped_decisions_and_preserve_exact_excerpts(self):
        first = self.message(1, "Use MongoDB for the demo.\n" + "x" * 13_000)
        code = '    print("literal")\n\t# whitespace stays'
        shared = self.message(2, "Add this code:\n" + code + "\nRegister next.")
        later = self.message(3, "Switch the demo to SQLite, use PostgreSQL for hosting.\n" + "y" * 13_000)

        def decision(message, scope, choice, status="active"):
            return {"scope": scope, "topic": "database", "choice": choice,
                    "status": status, "message_ids": [message.pk]}

        fact = {"text": "Finish registration.", "message_ids": [shared.pk]}
        excerpt = {"message_id": shared.pk, "start_line": 2, "end_line": 3}
        self.provider.side_effect = [
            completion(pending=[fact], excerpts=[excerpt],
                       decisions=[decision(first, "demo", "MongoDB")]),
            completion(pending=[fact], excerpts=[excerpt],
                       decisions=[decision(later, "Demo", "SQLite"),
                                  decision(later, "hosting", "PostgreSQL"),
                                  decision(later, " hosting ", "MySQL", "rejected")]),
        ]
        response = self.post(mode="minimal")
        self.assertEqual(response.status_code, 201, response.data)
        chunk_ids = [[item["id"] for item in json.loads(call.args[2])["historical_messages"]]
                     for call in self.provider.call_args_list]
        self.assertEqual(chunk_ids, [[first.pk, shared.pk], [shared.pk, later.pk]])
        text = response.data["text"]
        self.assertIn("MongoDB (superseded)", text)
        self.assertIn("SQLite (active)", text)
        self.assertIn("PostgreSQL (active)", text)
        self.assertIn("MySQL (rejected)", text)
        self.assertEqual(text.count("Finish registration."), 1)
        self.assertEqual(text.count(code), 1)
        self.assertIn(f"message #{shared.pk}, lines 2–3", text)
        self.assertEqual(AIRequestLog.objects.filter(status="success").count(), 2)

    def test_conflicting_evidence_is_flagged(self):
        message = self.message(1, "The database choice is ambiguous.")
        decision = {"scope": "demo", "topic": "database", "status": "active", "message_ids": [message.pk]}
        self.provider.return_value = completion(decisions=[
            {**decision, "choice": "SQLite"}, {**decision, "choice": "MongoDB"},
        ])
        response = self.post()
        self.assertEqual(response.status_code, 201)
        self.assertIn("SQLite (uncertain)", response.data["text"])
        self.assertIn("MongoDB (uncertain)", response.data["text"])

    def test_invalid_extractions_fail_and_keep_reported_usage(self):
        message = self.message(1, "Use Django.")
        broken_json = completion()
        broken_json["choices"][0]["message"]["content"] = "{oops"
        truncated = completion()
        truncated["choices"][0]["finish_reason"] = "length"
        for payload in (
            broken_json, truncated, completion(pending={}),
            completion(pending=[{"text": "Wrong source", "message_ids": [message.pk + 1]}]),
            completion(excerpts=[{"message_id": message.pk, "start_line": 1, "end_line": 2}]),
        ):
            with self.subTest(payload=payload):
                self.provider.return_value = payload
                response = self.post()
                self.assertEqual(response.status_code, 502)
                self.assertEqual(response.data["code"], "invalid_extraction")
        logs = AIRequestLog.objects.filter(
            status="failed", model="test-model", error_code="invalid_extraction", input_tokens=750, output_tokens=190
        )
        self.assertEqual(logs.count(), 5)
        self.assertFalse(Summary.objects.exists())

    def test_timeout_after_successful_chunk_allows_retry_or_raw(self):
        self.message(1, "x" * 13_000)
        self.message(2, "y" * 13_000)
        self.provider.side_effect = [completion(), ProviderError("provider_timeout", "Timed out.", 504)]
        response = self.post()
        self.assertEqual(response.status_code, 504)
        self.assertEqual(response.data["code"], "provider_timeout")
        self.assertIn("choose raw", response.data["detail"])
        self.assertFalse(Summary.objects.exists())
        first, second = AIRequestLog.objects.order_by("pk")
        self.assertEqual(first.status, "success")
        self.assertEqual(second.status, "failed")
        self.assertEqual(second.error_code, "provider_timeout")
        self.assertIsNone(second.input_tokens)
        self.assertEqual(self.post(mode="raw").status_code, 201)
        self.assertEqual(self.provider.call_count, 2)
        self.assertEqual(AIRequestLog.objects.count(), 2)
        self.provider.side_effect = [completion(), completion()]
        self.assertEqual(self.post().status_code, 201)

    def test_oversized_message_fails_before_provider_and_raw_keeps_all_code(self):
        content = "print('π')\n" * 2200
        message = self.message(1, content)
        response = self.post()
        self.assertEqual(response.status_code, 413)
        self.assertIn(f"#{message.pk}", response.data["detail"])
        raw = self.post(mode="raw")
        self.assertEqual(raw.status_code, 201)
        self.assertIn(content, raw.data["text"])
        self.assertEqual(Summary.objects.get(pk=raw.data["summary_id"]).mode, "raw")
        self.assertFalse(AIRequestLog.objects.exists())
        self.provider.assert_not_called()

    def test_chunk_and_transcript_bounds(self):
        for sequence in range(1, 6):
            self.message(sequence, "x" * 13_000)
        response = self.post()
        self.assertEqual(response.status_code, 413)
        self.assertIn("four AI chunks", response.data["detail"])
        for sequence in range(6, 11):
            self.message(sequence, "x" * 100_000)
        self.assertEqual(self.post(mode="raw").status_code, 413)
        self.provider.assert_not_called()
        self.assertFalse(Summary.objects.exists())

    @override_settings(MEMRELAY_AI_API_KEY="")
    def test_unconfigured_provider_is_explicit_and_raw_remains_available(self):
        self.message(1, "Saved text.")
        response = self.post()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.data["code"], "provider_not_configured")
        self.assertEqual(self.post(mode="raw").status_code, 201)
        self.provider.assert_not_called()
        self.assertFalse(AIRequestLog.objects.exists())

    def test_validation_authentication_and_ownership(self):
        self.assertEqual(self.post().data["code"], "empty_conversation")
        self.assertEqual(self.post(mode="unknown").status_code, 400)
        self.assertEqual(self.post(destination="unknown").status_code, 400)
        self.assertEqual(self.post(next_task="x" * 1001).status_code, 400)
        self.assertEqual(self.post(conversation_id=2**63).status_code, 400)
        stranger = get_user_model().objects.create_user(username="stranger")
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {Token.objects.create(user=stranger).key}")
        self.assertEqual(self.post().status_code, 404)
        self.assertEqual(self.post(mode="raw").status_code, 404)
        self.client.credentials()
        self.assertEqual(self.post().status_code, 401)
        self.provider.assert_not_called()
        self.assertFalse(Summary.objects.exists())

    def test_sync_and_website_history_read_saved_text_without_calling_provider(self):
        sync = self.client.post("/api/conversations/sync/", {
            "platform": "chatgpt", "source_chat_id": "chat",
        }, format="json")
        self.assertEqual(sync.status_code, 200)
        message_sync = self.client.post("/api/messages/sync/", {
            "conversation_id": self.chat.pk,
            "messages": [{"source_message_id": "m1", "sequence": 1, "role": "user", "content": "Saved text."}],
        }, format="json")
        self.assertEqual(message_sync.status_code, 200)
        self.assertEqual(self.client.get(f"/api/conversations/{self.chat.pk}/").status_code, 200)
        raw = self.post(mode="raw").data
        self.client.force_login(self.owner)
        message = self.chat.messages.get()
        self.assertContains(self.client.get(f"/conversations/{self.chat.pk}/"), f"Message #{message.pk}")
        for url in ("/dashboard/", "/developer/", "/transfers/", "/summaries/", f"/summaries/{raw['summary_id']}/"):
            self.assertEqual(self.client.get(url).status_code, 200)
        for extension in ("md", "txt"):
            response = self.client.get(f"/summaries/{raw['summary_id']}/download/{extension}/")
            self.assertEqual(b"".join(response.streaming_content).decode(), raw["text"])
        self.provider.assert_not_called()
        self.assertFalse(AIRequestLog.objects.exists())

    def test_deletion_during_provider_call_keeps_unlinked_usage_without_summary(self):
        self.message(1, "Saved text.")

        def extract(*args):
            Conversation.objects.filter(pk=self.chat.pk).delete()
            return completion()

        self.provider.side_effect = extract
        self.assertEqual(self.post().status_code, 404)
        self.assertIsNone(AIRequestLog.objects.get().conversation_id)
        self.assertFalse(Summary.objects.exists())


class ProviderTransportTests(SimpleTestCase):
    def test_wire_contract_and_timeout_without_network(self):
        config = ("https://example.test/v1", "test-model", "fixture-only")
        with patch("ai_engine.provider.build_opener") as opener:
            opened = opener.return_value.open
            reader = opened.return_value.__enter__.return_value
            reader.read.return_value = b'{"choices":[]}'
            self.assertEqual(request_completion(config, "instructions", "saved messages", 2048), {"choices": []})
            request = opened.call_args.args[0]
            self.assertEqual(request.full_url, "https://example.test/v1/chat/completions")
            self.assertEqual(request.headers["Authorization"], "Bearer fixture-only")
            self.assertEqual(json.loads(request.data)["messages"][1]["content"], "saved messages")
            self.assertEqual(opened.call_args.kwargs["timeout"], 6)
            opened.side_effect = URLError(TimeoutError())
            with self.assertRaises(ProviderError) as error:
                request_completion(config, "instructions", "saved messages", 2048)
            self.assertEqual(error.exception.code, "provider_timeout")

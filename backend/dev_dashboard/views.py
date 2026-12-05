from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.core.exceptions import PermissionDenied
from django.db import DatabaseError
from django.db.models import Avg, Count, Max, Sum
from django.shortcuts import render
from django.utils import timezone
from django.views.decorators.http import require_GET

from conversations.models import Conversation, Message, Platform
from summaries.models import Summary
from transfers.models import TransferHistory

from .models import AIRequestLog
from .access import is_developer


def usage_context():
    conversations = Conversation.objects.all()
    platforms = dict(conversations.order_by().values_list("platform").annotate(total=Count("pk")))
    users = list(get_user_model().objects.order_by("username").values(
        "id", "username", "email", "date_joined", "is_active",
    ))

    sources = [
        ("conversations", conversations, "owner_id"),
        ("messages", Message.objects.all(), "conversation__owner_id"),
        ("summaries", Summary.objects.all(), "conversation__owner_id"),
    ]
    totals = {}
    for key, queryset, owner_field in sources:
        counts = dict(queryset.order_by().values_list(owner_field).annotate(total=Count("pk")))
        totals[key] = sum(counts.values())
        for user in users:
            user[key] = counts.get(user["id"], 0)

    outcomes = dict(TransferHistory.objects.values_list("outcome").annotate(total=Count("pk")))
    extraction_counts = Summary.objects.exclude(coverage="").values("coverage").annotate(total=Count("pk"))
    coverage = {row["coverage"]: row["total"] for row in extraction_counts}
    ai_statuses = dict(AIRequestLog.objects.values_list("status").annotate(total=Count("pk")))
    ai_errors = AIRequestLog.objects.exclude(error_code="").values_list("error_code").annotate(total=Count("pk"))
    ai_usage = AIRequestLog.objects.aggregate(
        input_tokens=Sum("input_tokens"), output_tokens=Sum("output_tokens"),
        average_duration=Avg("duration_ms"),
    )
    latest_sync = Message.objects.aggregate(latest=Max("updated_at"))["latest"]
    return {
        "users": users,
        "totals": totals,
        "platforms": [(label, platforms.get(value, 0)) for value, label in Platform.choices],
        "outcomes": [(label, outcomes.get(value, 0)) for value, label in TransferHistory.Outcome.choices],
        "extractions": [(label, coverage.get(value, 0)) for value, label in Summary.Coverage.choices],
        "ai_statuses": [(label, ai_statuses.get(value, 0)) for value, label in AIRequestLog.Status.choices],
        "ai_count": sum(ai_statuses.values()),
        "ai_errors": [(code.replace("_", " "), number) for code, number in ai_errors],
        "ai_usage": ai_usage,
        "latest_ai": AIRequestLog.objects.only("status", "created_at").order_by("-created_at", "-pk").first(),
        "latest_sync": latest_sync,
    }


@login_required
@require_GET
def developer_dashboard(request):
    if not is_developer(request.user):
        raise PermissionDenied
    try:
        context = usage_context()
    except DatabaseError:
        return render(request, "developer/dashboard.html", {
            "database_ok": False, "checked_at": timezone.now(),
        }, status=503)
    return render(request, "developer/dashboard.html", {
        **context, "database_ok": True, "checked_at": timezone.now(),
    })

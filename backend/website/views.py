from io import BytesIO

from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.db.models import Q, Sum
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_GET, require_http_methods

from accounts.forms import RegistrationForm
from accounts.models import ExtensionPreference
from conversations.models import Conversation, Message, Platform
from conversations.services import delete_owned_conversation
from summaries.models import Summary
from transfers.models import TransferHistory


@require_GET
def landing(request):
    return render(request, "website/landing.html")


@require_http_methods(["GET", "POST"])
def register(request):
    next_url = request.POST.get("next", request.GET.get("next", ""))
    if not url_has_allowed_host_and_scheme(next_url, {request.get_host()}, require_https=request.is_secure()):
        next_url = ""
    if request.user.is_authenticated:
        return redirect(next_url or "website:dashboard")
    form = RegistrationForm(request.POST if request.method == "POST" else None)
    if form.is_valid():
        form.save()
        messages.success(request, "Your account is ready. Sign in to open your workspace.")
        return redirect(reverse("website:login", query={"next": next_url}) if next_url else "website:login")
    return render(request, "website/auth.html", {"form": form, "register": True, "next": next_url})


@login_required
@require_GET
def dashboard(request):
    chats = Conversation.objects.filter(owner=request.user)
    summaries = Summary.objects.filter(conversation__owner=request.user)
    token_totals = summaries.exclude(mode=Summary.Mode.RAW).filter(
        original_token_estimate__gt=0
    ).aggregate(original=Sum("original_token_estimate"), output=Sum("output_token_estimate"))
    reduction = None
    if token_totals["original"]:
        reduction = round(100 * (1 - token_totals["output"] / token_totals["original"]), 1)
    return render(request, "website/dashboard.html", {
        "chat_count": chats.count(),
        "message_count": Message.objects.filter(conversation__owner=request.user).count(),
        "summary_count": summaries.count(),
        "transfer_count": TransferHistory.objects.filter(summary__conversation__owner=request.user).count(),
        "reduction": reduction,
        "recent_chats": chats[:5],
    })


@login_required
@require_GET
def conversation_list(request):
    query = request.GET.get("q", "").strip()[:255]
    platform = request.GET.get("platform", "")
    if platform not in Platform.values:
        platform = ""
    chats = Conversation.objects.filter(owner=request.user)
    if query:
        chats = chats.filter(title__icontains=query)
    if platform:
        chats = chats.filter(platform=platform)
    return render(request, "website/conversations.html", {
        "chats": chats, "query": query, "platform": platform, "platforms": Platform.choices,
    })


@login_required
@require_GET
def conversation_detail(request, pk):
    chat = get_object_or_404(Conversation, owner=request.user, pk=pk)
    return render(request, "website/conversation.html", {"chat": chat})


@login_required
@require_http_methods(["GET", "POST"])
def conversation_delete(request, pk):
    if request.method == "POST":
        delete_owned_conversation(request.user, pk)
        messages.success(request, "Conversation deleted.")
        return redirect("website:conversations")
    chat = get_object_or_404(Conversation, owner=request.user, pk=pk)
    return render(request, "website/confirm_delete.html", {"chat": chat})


@login_required
@require_GET
def summary_list(request):
    query = request.GET.get("q", "").strip()[:255]
    filters = {}
    destinations = [*Platform.choices, ("copy", "Copy")]
    for field, values in (("source", Platform.values), ("mode", Summary.Mode.values), ("destination", dict(destinations))):
        value = request.GET.get(field, "")
        if value in values:
            filters[field] = value
    summaries = Summary.objects.filter(conversation__owner=request.user).select_related(
        "conversation"
    ).order_by("-created_at", "-pk").defer("summary_text")
    if query:
        summaries = summaries.filter(
            Q(source_title__icontains=query) | Q(source_title="", conversation__title__icontains=query) |
            Q(summary_text__icontains=query)
        )
    if "source" in filters:
        summaries = summaries.filter(conversation__platform=filters["source"])
    if "mode" in filters:
        summaries = summaries.filter(mode=filters["mode"])
    if "destination" in filters:
        summaries = summaries.filter(destination=filters["destination"])
    return render(request, "website/summaries.html", {
        "summaries": summaries, "query": query, "filters": filters,
        "platforms": Platform.choices, "modes": Summary.Mode.choices, "destinations": destinations,
    })


@login_required
@require_GET
def summary_detail(request, pk):
    summary = get_object_or_404(
        Summary.objects.select_related("conversation"), pk=pk, conversation__owner=request.user,
    )
    return render(request, "website/summary.html", {"summary": summary})


@login_required
@require_GET
def summary_download(request, pk, kind):
    formats = {"txt": "text/plain", "md": "text/markdown"}
    if kind not in formats:
        raise Http404
    summary = get_object_or_404(Summary, pk=pk, conversation__owner=request.user)
    return FileResponse(
        BytesIO(summary.summary_text.encode("utf-8")),
        as_attachment=True,
        filename=f"memrelay-summary-{summary.pk}.{kind}",
        content_type=f"{formats[kind]}; charset=utf-8",
    )


@login_required
@require_http_methods(["GET", "POST"])
def summary_delete(request, pk):
    summary = get_object_or_404(Summary.objects.select_related("conversation"), pk=pk, conversation__owner=request.user)
    if request.method == "POST":
        summary.delete()
        messages.success(request, "Saved context deleted.")
        return redirect("website:summaries")
    return render(request, "website/confirm_context_delete.html", {"summary": summary})


@login_required
@require_GET
def transfer_history(request):
    transfers = TransferHistory.objects.filter(
        summary__conversation__owner=request.user
    ).select_related("summary__conversation").order_by("-attempted_at", "-pk")
    return render(request, "website/transfers.html", {"transfers": transfers})


@login_required
@require_http_methods(["GET", "POST"])
def account(request):
    if request.method == "POST":
        ExtensionPreference.objects.update_or_create(
            owner=request.user, defaults={"overlay_enabled": request.POST.get("overlay_enabled") == "on"},
        )
        messages.success(request, "Extension settings saved.")
        return redirect("website:account")
    enabled = ExtensionPreference.objects.filter(owner=request.user).values_list("overlay_enabled", flat=True).first()
    return render(request, "website/account.html", {"overlay_enabled": enabled is not False})

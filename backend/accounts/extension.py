from datetime import timedelta
from hashlib import sha256
import secrets

from django.contrib.auth.decorators import login_required
from django.contrib.sessions.models import Session
from django.db import transaction
from django.shortcuts import get_object_or_404, render
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.clickjacking import xframe_options_deny
from django.views.decorators.http import require_http_methods
from rest_framework import serializers
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import ExtensionHandoff, ExtensionPreference, ExtensionSession


HANDOFF_LIFETIME = timedelta(minutes=5)


def digest(value):
    return sha256(value).hexdigest()


class ExtensionAuthentication(BaseAuthentication):
    def authenticate_header(self, request):
        return "Extension"

    def authenticate(self, request):
        parts = get_authorization_header(request).split()
        if not parts or parts[0].lower() != b"extension":
            return None
        if len(parts) != 2 or len(parts[1]) != 43:
            raise AuthenticationFailed("Sign in again to reconnect MemRelay.")
        session = ExtensionSession.objects.select_related("owner").filter(
            digest=digest(parts[1]), expires_at__gt=timezone.now(), owner__is_active=True,
        ).first()
        if session is None or not Session.objects.filter(
            session_key=session.session_key, expire_date__gt=timezone.now(),
        ).exists():
            raise AuthenticationFailed("Sign in again to reconnect MemRelay.")
        return session.owner, session


class HandoffStart(serializers.Serializer):
    challenge = serializers.RegexField(r"\A[0-9a-f]{64}\Z")


class HandoffRedeem(serializers.Serializer):
    verifier = serializers.RegexField(r"\A[0-9a-f]{64}\Z")


@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def start(request):
    form = HandoffStart(data=request.data)
    form.is_valid(raise_exception=True)
    now = timezone.now()
    ExtensionHandoff.objects.filter(expires_at__lte=now).delete()
    ExtensionSession.objects.filter(expires_at__lte=now).delete()
    handoff, _ = ExtensionHandoff.objects.get_or_create(
        challenge=form.validated_data["challenge"], defaults={"expires_at": now + HANDOFF_LIFETIME},
    )
    return Response({"expires_at": handoff.expires_at}, status=201)


@never_cache
@xframe_options_deny
@login_required
@require_http_methods(["GET", "POST"])
def authorize(request, challenge):
    query = ExtensionHandoff.objects.filter(challenge=challenge, expires_at__gt=timezone.now())
    handoff = get_object_or_404(query)
    if request.method == "POST":
        if not query.filter(owner__isnull=True, redeemed=False).update(
            owner=request.user, session_key=request.session.session_key,
        ):
            return render(request, "website/extension_auth.html", {"closed": True}, status=409)
        return render(request, "website/extension_auth.html", {"approved": True})
    return render(request, "website/extension_auth.html", {"closed": handoff.owner_id is not None})


@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def redeem(request):
    form = HandoffRedeem(data=request.data)
    form.is_valid(raise_exception=True)
    challenge = digest(form.validated_data["verifier"].encode())
    now = timezone.now()
    with transaction.atomic():
        handoff = ExtensionHandoff.objects.select_related("owner").filter(
            challenge=challenge, expires_at__gt=now, redeemed=False,
        ).first()
        if handoff is None:
            return Response({"detail": "Start a new sign-in request."}, status=404)
        if handoff.owner_id is None:
            return Response(status=202)
        if not handoff.owner.is_active or not Session.objects.filter(
            session_key=handoff.session_key, expire_date__gt=now,
        ).exists():
            return Response({"detail": "Sign in on the website and try again."}, status=403)
        token = secrets.token_urlsafe(32)
        ExtensionSession.objects.create(
            digest=digest(token.encode()), owner=handoff.owner, session_key=handoff.session_key,
            expires_at=now + timedelta(days=14),
        )
        handoff.redeemed = True
        handoff.save(update_fields=["redeemed"])
    return Response({"token": token}, headers={"Cache-Control": "no-store"})


@api_view(["GET", "DELETE"])
@authentication_classes([ExtensionAuthentication])
def session(request):
    if request.method == "DELETE":
        request.auth.delete()
        return Response(status=204)
    enabled = ExtensionPreference.objects.filter(owner=request.user).values_list("overlay_enabled", flat=True).first()
    return Response({"user_id": request.user.pk, "overlay_enabled": enabled is not False})

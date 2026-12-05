from django.conf import settings
from django.db import models


class ExtensionHandoff(models.Model):
    challenge = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField(db_index=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.CASCADE)
    session_key = models.CharField(max_length=40, blank=True)
    redeemed = models.BooleanField(default=False)


class ExtensionSession(models.Model):
    digest = models.CharField(max_length=64, unique=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    session_key = models.CharField(max_length=40)
    expires_at = models.DateTimeField(db_index=True)


class ExtensionPreference(models.Model):
    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    overlay_enabled = models.BooleanField(default=True)

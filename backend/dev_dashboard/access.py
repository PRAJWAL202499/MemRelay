from django.conf import settings


def is_developer(user):
    return user.is_authenticated and user.is_active and str(user.pk) == settings.MEMRELAY_DEVELOPER_USER_ID


def developer_access(request):
    return {"can_view_developer": is_developer(request.user)}

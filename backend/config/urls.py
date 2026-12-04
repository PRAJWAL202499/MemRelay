from django.contrib import admin
from django.urls import include, path

from dev_dashboard.views import developer_dashboard

urlpatterns = [
    path("admin/", admin.site.urls),
    path("developer/", developer_dashboard, name="developer"),
    path("api/", include("accounts.urls")),
    path("api/", include("conversations.urls")),
    path("", include("website.urls")),
]

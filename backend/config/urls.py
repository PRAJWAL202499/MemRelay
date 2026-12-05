from django.contrib import admin
from django.urls import include, path

from accounts import extension
from dev_dashboard.views import developer_dashboard
from summaries import on_demand
from summaries.views import compress, summary_detail, summary_list
from transfers.views import history, record_transfer

urlpatterns = [
    path("admin/", admin.site.urls),
    path("developer/", developer_dashboard, name="developer"),
    path("api/", include("accounts.urls")),
    path("api/", include("conversations.urls")),
    path("api/compress/", compress, name="compress"),
    path("api/summaries/", summary_list, name="summary-list"),
    path("api/summaries/<int:pk>/", summary_detail, name="summary-detail"),
    path("api/transfer/", record_transfer, name="record-transfer"),
    path("api/history/", history, name="transfer-history"),
    path("api/extension/start/", extension.start, name="extension-start"),
    path("api/extension/redeem/", extension.redeem, name="extension-redeem"),
    path("api/extension/session/", extension.session, name="extension-session"),
    path("api/extension/generate/", on_demand.generate, name="extension-generate"),
    path("api/extension/history/", on_demand.save, name="extension-history"),
    path("extension/authorize/<str:challenge>/", extension.authorize, name="extension-authorize"),
    path("", include("website.urls")),
]

from django.contrib.auth import views as auth_views
from django.urls import path

from . import views


app_name = "website"
urlpatterns = [
    path("", views.landing, name="landing"),
    path("register/", views.register, name="register"),
    path("login/", auth_views.LoginView.as_view(
        template_name="website/auth.html", redirect_authenticated_user=True,
    ), name="login"),
    path("logout/", auth_views.LogoutView.as_view(), name="logout"),
    path("dashboard/", views.dashboard, name="dashboard"),
    path("conversations/", views.conversation_list, name="conversations"),
    path("conversations/<int:pk>/", views.conversation_detail, name="conversation"),
    path("conversations/<int:pk>/delete/", views.conversation_delete, name="conversation-delete"),
    path("summaries/", views.summary_list, name="summaries"),
    path("summaries/<int:pk>/", views.summary_detail, name="summary"),
    path("summaries/<int:pk>/delete/", views.summary_delete, name="summary-delete"),
    path("summaries/<int:pk>/download/<str:kind>/", views.summary_download, name="summary-download"),
    path("transfers/", views.transfer_history, name="transfers"),
    path("account/", views.account, name="account"),
]

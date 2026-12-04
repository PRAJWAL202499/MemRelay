from django.urls import path

from . import views


app_name = "conversations"
urlpatterns = [
    path("conversations/", views.conversation_list, name="list"),
    path("conversations/lookup/", views.conversation_lookup, name="lookup"),
    path("conversations/sync/", views.conversation_sync, name="sync"),
    path("conversations/<int:conversation_id>/", views.conversation_detail, name="detail"),
    path("messages/sync/", views.message_sync, name="message-sync"),
]

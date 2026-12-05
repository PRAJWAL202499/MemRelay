from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from conversations.models import Platform
from summaries.models import Summary

from .models import TransferHistory


class TransferSerializer(serializers.ModelSerializer):
    class Meta:
        model = TransferHistory
        fields = ("id", "summary_id", "destination", "outcome", "attempted_at")


class TransferOutcomeSerializer(serializers.Serializer):
    summary_id = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
    destination = serializers.ChoiceField(choices=Platform.choices)
    outcome = serializers.ChoiceField(choices=[
        choice for choice in TransferHistory.Outcome.choices if choice[0] != TransferHistory.Outcome.PENDING
    ])


@api_view(["POST"])
def record_transfer(request):
    serializer = TransferOutcomeSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    with transaction.atomic():
        summary = get_object_or_404(
            Summary, pk=data["summary_id"], conversation__owner=request.user,
        )
        if summary.operation_id:
            return Response({"detail": "Use extension history for this operation."}, status=409)
        if summary.destination and summary.destination != data["destination"]:
            return Response({"destination": ["Use the destination selected for this summary."]}, status=400)
        transfer = TransferHistory.objects.create(
            summary=summary, destination=data["destination"], outcome=data["outcome"],
        )
    return Response(TransferSerializer(transfer).data, status=201)


@api_view(["GET"])
def history(request):
    transfers = TransferHistory.objects.filter(
        summary__conversation__owner=request.user
    ).order_by("-attempted_at", "-pk")
    return Response(TransferSerializer(transfers, many=True).data)

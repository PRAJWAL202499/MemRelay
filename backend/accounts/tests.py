from django.contrib.auth import get_user_model
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase


class AccountTests(APITestCase):
    credentials = {"username": "p01_student", "password": "Django-Relay!479"}
    register_url = "/api/register/"
    login_url = "/api/login/"
    logout_url = "/api/logout/"

    def test_register_login_and_logout(self):
        registered = self.client.post(self.register_url, self.credentials, format="json")
        self.assertEqual(registered.status_code, 201)
        self.assertNotIn("password", registered.data)
        user = get_user_model().objects.get(pk=registered.data["id"])
        self.assertNotEqual(user.password, self.credentials["password"])
        self.assertTrue(user.check_password(self.credentials["password"]))

        logged_in = self.client.post(self.login_url, self.credentials, format="json")
        self.assertEqual(logged_in.status_code, 200)
        self.assertEqual(logged_in.data["user"]["id"], user.pk)
        token = logged_in.data["token"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token}")
        self.assertEqual(self.client.get("/api/conversations/").status_code, 200)
        self.assertEqual(self.client.post(self.logout_url).status_code, 204)
        self.assertFalse(Token.objects.filter(user=user).exists())
        self.assertEqual(self.client.get("/api/conversations/").status_code, 401)
        self.assertEqual(self.client.post(self.logout_url).status_code, 401)

        # A stale token header should not prevent a fresh login.
        signed_in_again = self.client.post(self.login_url, self.credentials, format="json")
        self.assertEqual(signed_in_again.status_code, 200)
        self.assertNotEqual(signed_in_again.data["token"], token)

    def test_inactive_account_and_wrong_password_are_denied(self):
        user = get_user_model().objects.create_user(**self.credentials, is_active=False)
        token = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
        self.assertEqual(self.client.get("/api/conversations/").status_code, 401)
        inactive_login = self.client.post(self.login_url, self.credentials, format="json")
        self.assertEqual(inactive_login.status_code, 401)
        user.is_active = True
        user.save(update_fields=["is_active"])
        wrong = {**self.credentials, "password": "wrong-password"}
        wrong_login = self.client.post(self.login_url, wrong, format="json")
        self.assertEqual(wrong_login.status_code, 401)
        self.assertEqual(inactive_login.data, wrong_login.data)

    def test_duplicate_username_and_weak_password_are_rejected(self):
        self.assertEqual(self.client.post(self.register_url, self.credentials, format="json").status_code, 201)
        duplicate = self.client.post(self.register_url, self.credentials, format="json")
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("username", duplicate.data)
        weak = {"username": "someone_else", "password": "123"}
        rejected = self.client.post(self.register_url, weak, format="json")
        self.assertEqual(rejected.status_code, 400)
        self.assertIn("password", rejected.data)
        self.assertEqual(get_user_model().objects.count(), 1)

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from pydantic import ValidationError

import fleetmind_command as command


def facts():
    fields = {k: 0 for k in command.Facts.model_fields}
    fields.update(
        capturedAt="2026-12-20T00:00:00.000Z",
        vehicles=1,
        availableVehicles=1,
        drivers=1,
        shipments=2,
        delayedShipments=1,
        overdueOpenShipments=1
    )
    return fields


class FleetCommandTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.key = Path(self.temp.name) / "key"
        self.key.write_text("a" * 64)
        self.context = patch.object(command, "KEY_PATH", self.key)
        self.context.start()
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(self.context.stop)
        self.client = TestClient(command.app)
        self.headers = {"Authorization": "Bearer " + "a" * 64}

    def test_internal_auth(self):
        self.assertEqual(self.client.get("/health").status_code, 401)
        self.assertEqual(self.client.get("/health", headers=self.headers).status_code, 200)

    def test_local_chat_uses_database_counts_and_no_provider(self):
        with patch.object(
            command, "gemini_answer", side_effect=AssertionError("Should never call Gemini")
        ):
            r = self.client.post(
                "/v1/command",
                headers=self.headers,
                json={
                    "kind": "CHAT",
                    "mode": "LOCAL",
                    "question": "delayed shipments",
                    "facts": facts()
                }
            )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["source"], "LOCAL")
        self.assertIn("1 marked delayed", r.json()["answer"])

    def test_maintenance_and_cost_no_fake_data(self):
        f = command.Facts.model_validate(facts())
        self.assertIn("not a machine-learning prediction", command.report("maintenance", f))
        self.assertIn("No fuel records", command.report("cost", f))

    def test_agent_rejects_gemini_and_other_fields(self):
        payload = {"kind": "AGENT", "mode": "GEMINI", "agent": "monitor", "facts": facts()}
        r = self.client.post("/v1/command", headers=self.headers, json=payload)
        self.assertEqual(r.status_code, 422)
        payload.update(mode="LOCAL", organizationId="unauthorized")
        self.assertEqual(
            self.client.post("/v1/command", headers=self.headers, json=payload).status_code, 422
        )

    def test_gemini_unconfigured(self):
        with patch.object(command, "gemini_configured", return_value=False):
            r = self.client.post(
                "/v1/command",
                headers=self.headers,
                json={
                    "kind": "CHAT",
                    "mode": "GEMINI",
                    "question": "fleet overview",
                    "facts": facts()
                }
            )
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json()["detail"], "GEMINI_NOT_CONFIGURED")


if __name__ == "__main__":
    unittest.main()

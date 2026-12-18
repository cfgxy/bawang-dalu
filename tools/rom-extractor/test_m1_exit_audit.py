"""Offline tests for the Batch-3 exit audit and Tier-1 contract."""

from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from hashlib import sha256
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import m1_exit_audit as audit
from redacted_contract import validate_contract


def synthetic_image() -> bytes:
    header = b"NES\x1a" + bytes([16, 32, 0x36, 0x10, 1, 0, 0, 0, 0, 0, 0, 0])
    return header + b"\x7e" * 512 + bytes(256 * 1024) + bytes(256 * 1024)


def ready_runner(_prg):
    return {"exit_gate_ready": True, "conflicts": 0, "tier1_contract": {"formula_cards": 36}}


def failed_runner(_prg):
    return {"exit_gate_ready": False, "conflicts": 1, "failure": "fixture"}


class Tier1ContractTests(unittest.TestCase):
    def test_manifest_is_full_and_redacted(self):
        manifest = audit.build_traceability_manifest()
        result = validate_contract(manifest)
        self.assertEqual(result["contract_version"], "m1-redacted-v1")
        self.assertEqual(result["dangling_references"], 0)
        self.assertEqual(len(manifest), 18)  # contract_version plus 17 collections
        self.assertEqual(len(manifest["formula_cards"]), 36)
        self.assertEqual(len(manifest["test_cases"]), 72)
        self.assertEqual(audit.validate_tier1(manifest)["remaining_unmapped_unverified"], [])
        self.assertEqual(audit.validate_tier1(manifest)["conflicts"], 0)

    def test_merged_unverified_union_is_exact(self):
        self.assertEqual(sum(map(len, audit.ORACLE_UNVERIFIED.values())), 34)
        self.assertEqual(len(audit._expected_unverified_pairs()), 43)
        self.assertEqual(len(audit.ORACLE_UNVERIFIED["R03"]), 5)
        self.assertEqual(len(audit.ORACLE_UNVERIFIED["R08"]), 3)
        self.assertEqual(len(audit.ORIGINAL_DECISION_REGISTRY), 43)

    def test_registry_set_difference_is_rejected(self):
        missing = dict(audit.ORIGINAL_DECISION_REGISTRY)
        missing.pop(("R03", "experience-source-coverage-and-growth-other-fields"))
        with patch.object(audit, "ORIGINAL_DECISION_REGISTRY", missing):
            with self.assertRaisesRegex(ValueError, "registry mismatch"):
                audit.validate_tier1()
        extra = dict(audit.ORIGINAL_DECISION_REGISTRY)
        extra[("R99", "unexpected-topic")] = {"decision_key": "decision-999", "source": "m2-original"}
        with patch.object(audit, "ORIGINAL_DECISION_REGISTRY", extra):
            with self.assertRaisesRegex(ValueError, "registry mismatch"):
                audit.validate_tier1()

    def test_reciprocity_rejects_city_and_unit_drift(self):
        manifest = audit.build_traceability_manifest()
        broken_city = deepcopy(manifest)
        broken_city["cities"][0]["stationed_officers"].pop()
        with self.assertRaisesRegex(ValueError, "reciprocity|back-reference"):
            audit.validate_tier1(broken_city)
        broken_unit = deepcopy(manifest)
        broken_unit["units"][0]["officers"] = ["officer-007"]
        with self.assertRaisesRegex(ValueError, "reciprocity|dual-location"):
            audit.validate_tier1(broken_unit)

    def test_event_contract_uses_blueprint_keys(self):
        manifest = audit.build_traceability_manifest()
        keys = {row["event_key"] for row in manifest["interactions_events"]}
        self.assertEqual(keys, {
            "event-month-open", "event-illegal-command", "event-legal-attempt-failed",
            "event-dispatch-departure", "event-battle-encounter", "event-attack-resolve",
            "event-tactic-resolve", "event-duel-offer", "event-duel-outcome",
            "event-upgrade-unlock", "event-faction-eliminated", "event-unification-ending",
            "event-defeat-ending", "event-save-rejected", "event-load-rejected",
        })


    def setUp(self):
        tree = tempfile.TemporaryDirectory()
        self.addCleanup(tree.cleanup)
        self.root = Path(tree.name).resolve()
        self.proof = self.root / "research" / "rom-analysis" / "m1-batch3-proof"
        self.proof.mkdir(parents=True)
        self.image = self.root / "fixture.nes"
        data = synthetic_image()
        self.image.write_bytes(data)
        self.digest = sha256(data).hexdigest()
        self.patch = patch.object(audit, "PROOF_DIR", self.proof)
        self.patch.start()
        self.addCleanup(self.patch.stop)

    def run_cli(self, out, runner=ready_runner, digest=None, extra=()):
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr):
            code = audit.main([
                "verify-exit", str(self.image), "--expected-sha256", digest or self.digest,
                "--out", str(out), *extra,
            ], _synthetic_runner=runner)
        return code, stdout.getvalue(), stderr.getvalue()

    def test_validate_tier1_cli_is_deterministic_json(self):
        first = io.StringIO()
        with redirect_stdout(first):
            self.assertEqual(audit.main(["validate-tier1"]), 0)
        value = json.loads(first.getvalue())
        self.assertEqual(value["formula_cards"], 36)
        self.assertEqual(value["dangling_references"], 0)
        self.assertEqual(value["remaining_unmapped_unverified"], [])

    def test_success_stdout_matches_file_and_repeats(self):
        a, b = self.proof / "a.json", self.proof / "b.json"
        ra, sa, ea = self.run_cli(a)
        rb, sb, eb = self.run_cli(b)
        self.assertEqual((ra, rb, ea, eb), (0, 0, "", ""))
        self.assertEqual(sa.encode("ascii"), a.read_bytes())
        self.assertEqual(a.read_bytes(), b.read_bytes())
        self.assertEqual(sa, sb)

    def test_failed_audit_writes_summary_but_no_stdout(self):
        path = self.proof / "failed.json"
        code, stdout, stderr = self.run_cli(path, runner=failed_runner)
        self.assertEqual((code, stdout), (1, ""))
        self.assertIn("exit gate audit failed", stderr)
        self.assertFalse(json.loads(path.read_text())["exit_gate_ready"])

    def test_hash_and_production_external_flag_are_rejected(self):
        path = self.proof / "hash.json"
        code, stdout, _ = self.run_cli(path, digest="0" * 64, runner=lambda _: self.fail("runner called"))
        self.assertEqual((code, stdout), (1, ""))
        self.assertFalse(path.exists())
        external = self.root / "external.json"
        code, stdout, _ = self.run_cli(external, runner=None, extra=("--allow-external-out-for-test",))
        self.assertEqual((code, stdout), (1, ""))

    def test_ancestor_symlink_and_production_subprocess_external_flag(self):
        research = self.root / "research"
        relocated = self.root / "research-relocated"
        research.rename(relocated)
        research.symlink_to(relocated, target_is_directory=True)
        code, stdout, _ = self.run_cli(research / "rom-analysis" / "m1-batch3-proof" / "escape.json")
        self.assertEqual((code, stdout), (1, ""))
        external = Path(tempfile.gettempdir()) / "m1-batch3-production-external.json"
        external.unlink(missing_ok=True)
        proc = subprocess.run([
            sys.executable, "tools/rom-extractor/m1_exit_audit.py", "verify-exit", str(self.image),
            "--expected-sha256", self.digest, "--out", str(external), "--allow-external-out-for-test",
        ], capture_output=True, text=True)
        self.assertEqual((proc.returncode, proc.stdout), (1, ""))
        self.assertFalse(external.exists())

    def test_paths_symlink_ancestor_dotdot_and_hardlink(self):
        outside = self.root / "outside.json"
        link = self.proof / "escape"
        link.symlink_to(self.root, target_is_directory=True)
        for path in (outside, link / "x.json", self.proof / ".." / "outside.json"):
            code, stdout, _ = self.run_cli(path)
            self.assertEqual((code, stdout), (1, ""))
            self.assertFalse(outside.exists())
        keep = self.root / "keep.json"
        keep.write_text("keep")
        target = self.proof / "hardlink.json"
        target.hardlink_to(keep)
        code, _, _ = self.run_cli(target)
        self.assertEqual(code, 0)
        self.assertEqual(keep.read_text(), "keep")
        self.assertNotEqual(target.read_text(), "keep")


if __name__ == "__main__":
    unittest.main()

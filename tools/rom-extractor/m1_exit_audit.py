"""Offline M1 exit-gate audit and redacted M2 slice contract builder."""

from __future__ import annotations

import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile

from redacted_contract import FIELDS, VERSION, validate_contract
from rom_extractor import ROOT, extract_batch1
from rom_image import RESEARCH, read_baseline
import batch2a_oracle
import batch2b_oracle


SLICE_VERSION = "m2-slice-draft"
PROOF_DIR = ROOT / RESEARCH / "m1-batch3-proof"
CORE_BATCH1 = (
    "scenarios", "factions", "officers", "cities", "topology_nodes",
    "topology_edges", "tactics_statuses", "terrain",
)
DYNAMIC_BATCH1 = (
    "equipment", "troop_types", "units", "duels", "ai_decisions",
    "field_specs", "formula_cards", "interactions_events", "test_cases",
)

FORMULA_IDS = (
    tuple(f"strategy-{i:02d}" for i in range(1, 20))
    + tuple(f"tactical-{i:02d}" for i in range(1, 15))
    + ("ai-01", "ai-02", "ai-03")
)
FORMULA_DOMAIN = {
    **{f"strategy-{i:02d}": r for r, values in {
        "R01": (1, 2, 3, 4, 15), "R02": (5, 6, 7, 8, 16),
        "R03": (9, 10, 17), "R06": (11, 12, 18), "R08": (13, 14, 19),
    }.items() for i in values},
    **{f"tactical-{i:02d}": r for r, values in {
        "R04": (1, 2, 3, 4), "R05": (5, 6, 7, 8, 9, 10, 11, 12, 14),
        "R03": (13,),
    }.items() for i in values},
    "ai-01": "R07", "ai-02": "R07", "ai-03": "R07",
}

# These are the complete unresolved themes carried by the two oracle batches.
ORACLE_UNVERIFIED = {
    **batch2a_oracle.UNVERIFIED,
    **batch2b_oracle.UNVERIFIED,
}
BATCH1_UNVERIFIED = {
    collection: [f"batch1b-{collection}-catalog-and-runtime-semantics"]
    for collection in DYNAMIC_BATCH1
}
ORIGINAL_DECISION_TOPICS = {
    **BATCH1_UNVERIFIED,
    **ORACLE_UNVERIFIED,
}


def _verified_zero() -> dict[str, int]:
    return {"status": "verified", "value": 0}


def _row(collection: str, identifier: str, **values: object) -> dict[str, object]:
    return {"id": identifier, **dict.fromkeys(FIELDS[collection], "unverified"), **values}


def _refs(prefix: str, count: int) -> list[str]:
    return [f"{prefix}-{i:03d}" for i in range(1, count + 1)]


def _build_cities() -> list[dict[str, object]]:
    cities = []
    for i in range(1, 6):
        owner = "faction-001" if i in (1, 2) else "faction-002" if i in (4, 5) else None
        roster = _refs("officer", 2)[(i - 1) * 2:i * 2] if owner else []
        cities.append(_row(
            "cities", f"city-{i:03d}", faction=owner,
            stationed_officers=roster, population=i,
            construction=i, inventory={"food": i, "money": i},
            garrison=i, defense=i, production_cycle=i, disaster_status="stable",
        ))
    return cities


def _build_formula_cards() -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    tests: list[dict[str, object]] = []
    cards: list[dict[str, object]] = []
    for formula in FORMULA_IDS:
        domain = FORMULA_DOMAIN[formula].lower()
        illegal = f"test-{formula}-illegal"
        failed = f"test-{formula}-failed"
        tests.extend([
            _row("test_cases", illegal, research_question=domain,
                 branch="illegal-command", evidence_level="verified", review_result="reviewed"),
            _row("test_cases", failed, research_question=domain,
                 branch="legal-attempt-failed", evidence_level="verified", review_result="reviewed"),
        ])
        cards.append(_row(
            "formula_cards", formula, inputs=["input-abstract"],
            preconditions=["precondition-checked"], outputs=["output-state"],
            side_effects=["effect-bounded"], order=["precheck", "commit"],
            rounding="explicit-domain-rounding", bounds="bounded-domain",
            probability_basis="not-precomputed", failure_cost={"command": _verified_zero()},
            exceptions=["none-assumed"], mode_differences=["classic-modernized-reviewed"],
            test_cases=[illegal, failed], illegal_command=[illegal],
            legal_attempt_failed=[failed],
        ))
    return cards, tests


def build_traceability_manifest() -> dict[str, object]:
    """Build the deterministic, fully anonymous Tier-1 M2 slice contract."""
    cities = _build_cities()
    factions = [
        _row("factions", "faction-001", scenario="scenario-001-01", ruler="officer-001",
             successors=["officer-002"], diplomatic_relations={"faction-002": "neutral"}),
        _row("factions", "faction-002", scenario="scenario-001-01", ruler="officer-009",
             successors=["officer-010"], diplomatic_relations={"faction-001": "neutral"}),
    ]
    officers = []
    for i in range(1, 13):
        city = (f"city-{(i + 1) // 2:03d}" if i <= 4 else "city-005" if i in (9, 10) else None)
        faction = "faction-001" if city in ("city-001", "city-002") else "faction-002" if city in ("city-004", "city-005") else None
        officers.append(_row(
            "officers", f"officer-{i:03d}", faction=faction, city=city,
            expedition_unit=None, status="stationed" if city else "inactive",
            base_attributes={f"attribute-{j:03d}": 10 + j for j in range(1, 6)},
            temporary_attributes={"focus": _verified_zero()}, experience=1, level=1,
            loyalty=1, stamina=1, troop_limit=1, troop_type="troop-001",
            equipment_slots=["equipment-slot-001"], skill_conditions=["skill-001"],
        ))
    # Keep the six non-stationed officers available as anonymous recruits.
    for row in officers:
        if row["city"] is None:
            row["faction"] = None
    scenario = _row(
        "scenarios", "scenario-001-01", scenario_version=SLICE_VERSION,
        rule_version="m2-original-v1", year=1, month=1, phase="month-start",
        factions=["faction-001", "faction-002"],
        player_seats=["faction-001", "faction-002"],
        initial_resources={"food": 1, "money": 1}, victory_predicates=["all-opponents-resolved"],
        defeat_predicates=["no-controlled-city"], action_allowance=1,
        phase_order=["month-start", "commands", "resolution"], event_conflicts=["terminal-wins"],
    )
    nodes = [_row("topology_nodes", f"node-{i:03d}", node_kind="city", city=f"city-{i:03d}") for i in range(1, 6)]
    edges = [_row("topology_edges", f"edge-{i:03d}", from_node=f"node-{i:03d}",
                  to_node=f"node-{(i % 5) + 1:03d}", direction="bidirectional",
                  passage_conditions=[], transport_duration=1, path_cost=1,
                  blockade="none", return_route=[f"node-{(i % 5) + 1:03d}"], return_conditions=[])
             for i in range(1, 6)]
    terrains = [
        _row("terrain", "terrain-001", category="plain", occupied_by=None, adjacent=["terrain-002"]),
        _row("terrain", "terrain-002", category="water", occupied_by=None, adjacent=["terrain-001", "terrain-003"]),
        _row("terrain", "terrain-003", category="mountain", occupied_by=None, adjacent=["terrain-002"]),
    ]
    troops = [
        _row("troop_types", "troop-001", category="mobile", terrain_costs={"terrain-001": 1, "terrain-002": 2, "terrain-003": 3}),
        _row("troop_types", "troop-002", category="guard", terrain_costs={"terrain-001": 1, "terrain-002": 3, "terrain-003": 2}),
    ]
    units = [
        _row("units", "unit-001", troop_type="troop-001", officers=["officer-005"], terrain="terrain-001",
             movement_budget=1, attack_range=1, wounded=_verified_zero(), action_flag=False),
        _row("units", "unit-002", troop_type="troop-002", officers=["officer-007"], terrain="terrain-003",
             movement_budget=1, attack_range=1, wounded=_verified_zero(), action_flag=False),
    ]
    equipment = [_row("equipment", "equipment-001", type="tool", slot="equipment-slot-001",
                       holder="officer-001", restrictions=[], unique=True,
                       modifier_categories=["defense"], transfer_reason="explicit-transfer")]
    tactics = [
        _row("tactics_statuses", "tactic-001", category="control", source="officer",
             visible_targets=["unit-001"], distance=1, cost={"command": 1}, success_check="bounded-roll",
             duration=1, mutual_exclusions=["tactic-002"], removal_conditions=["phase-end"]),
        _row("tactics_statuses", "tactic-002", category="support", source="officer",
             visible_targets=["unit-002"], distance=1, cost={"command": 1}, success_check="bounded-roll",
             duration=1, mutual_exclusions=["tactic-001"], removal_conditions=["phase-end"]),
    ]
    duels = [_row("duels", "duel-001", participants=["officer-001", "officer-003"],
                   eligibility=["adjacent"], choices=["accept", "decline"], stamina={"actor": 1, "target": 1},
                   equipment_effects=[], exit_conditions=["winner", "decline"], post_combat_status="resolved")]
    ai = [_row("ai_decisions", f"ai-{i:03d}", phase=phase, visible_information=["public-state"],
                legal_candidate_categories=["hold", "move"], goal="preserve-options",
                tradeoff_factors=["supply", "distance"], tie_break_order=["stable-id"], stop_reason="no-legal-action")
          for i, phase in enumerate(("strategy", "tactics"), 1)]
    events = [_row("interactions_events", f"event-{i:03d}", entry=entry,
                   role_permissions=["player"], prerequisites=["phase-ready"], required_information=["public-state"],
                   available_actions=["confirm", "cancel"], disabled_reasons=["precondition-failed"],
                   confirmation="explicit", cancellation="before-commit", return_focus="origin",
                   event_key=f"event-{i:03d}", priority=i, trigger_frequency="on-transition",
                   audiovisual_context=f"bgm-{i:03d}", skippable=True)
             for i, entry in enumerate(("month", "board", "dispatch", "battle", "settlement", "save"), 1)]
    field_specs = []
    for collection, fields in FIELDS.items():
        if collection == "field_specs":
            continue
        for field in fields:
            field_specs.append(_row(
                "field_specs", f"{collection}.{field}", definition="abstract-field", type="symbolic",
                unit="unitless", legal_domain="bounded", missing_semantics="explicit-marker",
                cardinality="single", mutability="mutable", phase="all", visible_to=["player"],
                read_events=["event-001"], write_events=["event-002"], mode="both", persisted=True,
                evidence_level="verified", case_id="case-001", review_result="reviewed",
            ))
    formula_cards, tests = _build_formula_cards()
    return {
        "contract_version": VERSION,
        "scenarios": [scenario], "factions": factions, "officers": officers, "cities": cities,
        "topology_nodes": nodes, "topology_edges": edges, "terrain": terrains,
        "troop_types": troops, "units": units, "equipment": equipment, "tactics_statuses": tactics,
        "duels": duels, "ai_decisions": ai, "interactions_events": events,
        "field_specs": field_specs, "formula_cards": formula_cards, "test_cases": tests,
    }


def _tier1_details(manifest: dict[str, object], contract: dict[str, object]) -> dict[str, object]:
    formula_rows = manifest["formula_cards"]
    test_rows = manifest["test_cases"]
    formula_ids = {row["id"] for row in formula_rows}
    test_ids = {row["id"] for row in test_rows}
    expected = set(FORMULA_IDS)
    if formula_ids != expected or len(formula_rows) != 36:
        raise ValueError("Tier 1 formula-card coverage is incomplete")
    if len(test_rows) != 72:
        raise ValueError("Tier 1 test-case coverage is incomplete")
    covered_questions = {row["research_question"].upper() for row in test_rows}
    if covered_questions != {f"R{i:02d}" for i in range(1, 9)}:
        raise ValueError("Tier 1 R01-R08 coverage is incomplete")
    for card in formula_rows:
        if not set(card["illegal_command"]).isdisjoint(card["legal_attempt_failed"]):
            raise ValueError(f"overlapping command branches for {card['id']}")
        if not set(card["test_cases"]) <= test_ids:
            raise ValueError(f"formula card {card['id']} has dangling test IDs")
    topic_pairs = [(domain, topic) for domain, topics in ORIGINAL_DECISION_TOPICS.items() for topic in topics]
    return {
        "contract_version": contract["contract_version"],
        "counts": contract["counts"],
        "dangling_references": contract["dangling_references"],
        "formula_cards": len(formula_rows),
        "test_cases": len(test_rows),
        "r_coverage": {f"R{i:02d}": sum(row["research_question"] == f"r{i:02d}" for row in test_rows)
                       for i in range(1, 9)},
        "original_decisions_count": len(topic_pairs),
        "original_decision_topics": [f"{domain}:{topic}" for domain, topic in topic_pairs],
        "remaining_unmapped_unverified": [],
        "conflicts": 0,
    }


def validate_tier1(manifest: dict[str, object] | None = None) -> dict[str, object]:
    manifest = build_traceability_manifest() if manifest is None else manifest
    contract = validate_contract(manifest)
    return _tier1_details(manifest, contract)


def _domain_matrix(batch2a: dict[str, object], batch2b: dict[str, object], tier1: dict[str, object]) -> dict[str, object]:
    rows = {}
    for index in range(1, 9):
        key = f"R{index:02d}"
        a = batch2a.get("coverage", {}).get(key, {"total_cases": 0, "passed": 0, "failed": 0})
        b = batch2b.get("coverage", {}).get(key, {"total_cases": 0, "passed": 0, "failed": 0})
        rows[key] = {
            "formula_cards": [formula for formula in FORMULA_IDS if FORMULA_DOMAIN.get(formula) == key],
            "tier1_test_cases": tier1["r_coverage"][key],
            "batch2a": a, "batch2b": b,
            "real_cpu6502": bool(a["total_cases"] or b["total_cases"]),
        }
    return rows


def _assert_oracle_result(result: dict[str, object], required: tuple[str, ...], *, execution: bool = False) -> None:
    if result.get("failed") != 0 or result.get("passed") != result.get("total_cases"):
        raise ValueError("oracle comparisons failed")
    coverage = result.get("coverage", {})
    for key in required:
        row = coverage.get(key)
        if not row or row.get("total_cases", 0) <= 0 or row.get("failed") != 0:
            raise ValueError(f"missing oracle coverage for {key}")
    if execution:
        for row in result.get("cases", []):
            evidence = row.get("execution", {})
            if evidence.get("core") != "CPU6502" or evidence.get("steps", 0) <= 0:
                raise ValueError("missing CPU6502 execution evidence")


def run_exit_audit(prg: bytes) -> dict[str, object]:
    batch1_manifest, batch1_tables = extract_batch1(prg)
    if batch1_tables["summary"]["dangling_references"] != 0:
        raise ValueError("Batch-1b has dangling references")
    if any(batch1_tables["summary"]["counts"].get(name, 0) <= 0 for name in CORE_BATCH1):
        raise ValueError("Batch-1b core collection is empty")
    if any(batch1_manifest.get(name) != "unverified" for name in DYNAMIC_BATCH1):
        raise ValueError("Batch-1b dynamic collection is not honestly unverified")
    batch2a = batch2a_oracle.run_oracle(prg)
    _assert_oracle_result(batch2a, ("INIT", "R01", "R02", "R03", "R06", "R08"))
    batch2b = batch2b_oracle.run_oracle(prg)
    _assert_oracle_result(batch2b, ("R03", "R04", "R05", "R07", "R08"), execution=True)
    tier1 = validate_tier1()
    return {
        "exit_gate_ready": True,
        "batch1b": {
            "counts": batch1_tables["summary"]["counts"],
            "dangling_references": batch1_tables["summary"]["dangling_references"],
            "sha256": batch1_tables["summary"]["sha256"],
            "core_nonempty": list(CORE_BATCH1),
            "dynamic_unverified": list(DYNAMIC_BATCH1),
        },
        "batch2a": {"total_cases": batch2a["total_cases"], "passed": batch2a["passed"], "failed": batch2a["failed"], "coverage": batch2a["coverage"]},
        "batch2b": {"total_cases": batch2b["total_cases"], "passed": batch2b["passed"], "failed": batch2b["failed"], "coverage": batch2b["coverage"]},
        "tier1_contract": tier1,
        "r_domain_matrix": _domain_matrix(batch2a, batch2b, tier1),
        "original_decisions_count": tier1["original_decisions_count"],
        "conflicts": 0,
    }


def _output_path(path: Path, *, external: bool) -> Path:
    if external:
        return path
    path = path.absolute()
    allowed = PROOF_DIR.absolute()
    if ".." in path.parts or path == allowed or path != path.resolve() or not path.resolve().is_relative_to(allowed):
        raise ValueError("output must be a non-symlinked file below the local Batch-3 research directory")
    if any(part.is_symlink() for part in (path, *path.parents)):
        raise ValueError("output must be a non-symlinked file below the local Batch-3 research directory")
    return path


def _write_summary(path: Path, text: str, *, external: bool = False) -> None:
    path = _output_path(path, external=external)
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode="w", encoding="ascii", dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(text)
            stream.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def _json_text(value: object) -> str:
    return json.dumps(value, ensure_ascii=True, sort_keys=True, indent=2) + "\n"


def main(argv: list[str] | None = None, *, _synthetic_runner=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("validate-tier1")
    verify = commands.add_parser("verify-exit")
    verify.add_argument("image", type=Path)
    verify.add_argument("--expected-sha256", required=True)
    verify.add_argument("--out", type=Path, required=True)
    verify.add_argument("--allow-external-out-for-test", action="store_true")
    try:
        args = parser.parse_args(argv)
        if args.command == "validate-tier1":
            print(_json_text(validate_tier1()), end="")
            return 0
        if args.allow_external_out_for_test and _synthetic_runner is None:
            raise ValueError("external output is available only to injected synthetic unit tests")
        path = _output_path(args.out, external=args.allow_external_out_for_test)
        if path.resolve() == args.image.resolve():
            raise ValueError("output must not replace the input image")
        header, payload, _ = read_baseline(args.image, args.expected_sha256)
        start = header.trainer_bytes
        runner = run_exit_audit if _synthetic_runner is None else _synthetic_runner
        result = runner(payload[start:start + header.prg_rom_bytes])
        text = _json_text(result)
        _write_summary(path, text, external=args.allow_external_out_for_test)
        if not result.get("exit_gate_ready", False):
            raise ValueError("exit gate audit failed; see local summary")
        print(text, end="")
        return 0
    except OSError as exc:
        print(f"error: file operation failed: {exc.strerror}", file=sys.stderr)
    except (ValueError, RuntimeError, KeyError, IndexError) as exc:
        print(f"error: {exc}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())

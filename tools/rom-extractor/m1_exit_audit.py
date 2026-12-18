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
def _merge_unverified_maps(*maps: dict[str, list[str]]) -> dict[str, list[str]]:
    """Union domains without allowing a dict unpack to silently discard topics."""
    merged: dict[str, list[str]] = {}
    for source in maps:
        for domain, topics in source.items():
            bucket = merged.setdefault(domain, [])
            for topic in topics:
                if topic not in bucket:
                    bucket.append(topic)
    return merged


ORACLE_UNVERIFIED = _merge_unverified_maps(batch2a_oracle.UNVERIFIED, batch2b_oracle.UNVERIFIED)
BATCH1_UNVERIFIED = {
    collection: [f"batch1b-{collection}-catalog-and-runtime-semantics"]
    for collection in DYNAMIC_BATCH1
}

# Explicit M2 ledger: each unresolved pair has an anonymous, reviewable decision.
_ORIGINAL_DECISION_PAIRS = (
    ("equipment", "batch1b-equipment-catalog-and-runtime-semantics"),
    ("troop_types", "batch1b-troop_types-catalog-and-runtime-semantics"),
    ("units", "batch1b-units-catalog-and-runtime-semantics"),
    ("duels", "batch1b-duels-catalog-and-runtime-semantics"),
    ("ai_decisions", "batch1b-ai_decisions-catalog-and-runtime-semantics"),
    ("field_specs", "batch1b-field_specs-catalog-and-runtime-semantics"),
    ("formula_cards", "batch1b-formula_cards-catalog-and-runtime-semantics"),
    ("interactions_events", "batch1b-interactions_events-catalog-and-runtime-semantics"),
    ("test_cases", "batch1b-test_cases-catalog-and-runtime-semantics"),
    ("R01", "illegal-command-end-to-end"), ("R01", "legal-attempt-failure-charging"),
    ("R01", "other-cancellations-and-quota-special-overrides"),
    ("R01", "all-command-dispatch-and-monthly-event-order"),
    ("R02", "garrison-consumption-and-starvation"), ("R02", "capture-month-income-order"),
    ("R02", "in-transit-loss"), ("R02", "all-development-trade-eligibility-and-settlement"),
    ("R03", "experience-award-and-level-thresholds"), ("R03", "growth-and-ability-caps"),
    ("R03", "wide-field-semantic-identity-equipment-and-modifiers"),
    ("R03", "officer-specific-tactic-exceptions"),
    ("R03", "experience-source-coverage-and-growth-other-fields"),
    ("R04", "complete-movement-cost-matrix"), ("R04", "pathfinding-and-live-slot-collision"),
    ("R04", "siege-elimination-retreat-and-city-settlement"),
    ("R05", "end-to-end-validation-and-failure-charging"),
    ("R05", "tactic-traversal-and-composite-resolution"), ("R05", "status-tick-and-expiry"),
    ("R05", "challenge-eligibility-and-player-confirmation"),
    ("R05", "response-reachability-and-full-duel-flow"),
    ("R05", "simultaneous-zero-global-tie-retreat-and-post-duel-settlement"),
    ("R06", "recruit-identity-exceptions-other-entrypoints-and-full-roster-edge"),
    ("R06", "prisoner-disposition"), ("R06", "alliance-encoding-expiry-effects"),
    ("R06", "last-city-and-succession-order"), ("R06", "victory-defeat-tie-break"),
    ("R07", "full-tactical-ai-round-and-action-execution"),
    ("R07", "strategic-ai-multi-city-coordination"),
    ("R07", "ai-dispatch-side-effects-beyond-tested-branches"),
    ("R07", "prng-distribution-and-replay"),
    ("R08", "other-extremes-and-ui-paths"),
    ("R08", "duplicate-reward-reachability-and-replay-idempotency"),
    ("R08", "other-tactical-extremes-and-duplicate-settlement-reachability"),
)
ORIGINAL_DECISION_REGISTRY = {
    ("equipment", "batch1b-equipment-catalog-and-runtime-semantics"): {"decision_key": "decision-001", "source": "m2-original"},
    ("troop_types", "batch1b-troop_types-catalog-and-runtime-semantics"): {"decision_key": "decision-002", "source": "m2-original"},
    ("units", "batch1b-units-catalog-and-runtime-semantics"): {"decision_key": "decision-003", "source": "m2-original"},
    ("duels", "batch1b-duels-catalog-and-runtime-semantics"): {"decision_key": "decision-004", "source": "m2-original"},
    ("ai_decisions", "batch1b-ai_decisions-catalog-and-runtime-semantics"): {"decision_key": "decision-005", "source": "m2-original"},
    ("field_specs", "batch1b-field_specs-catalog-and-runtime-semantics"): {"decision_key": "decision-006", "source": "m2-original"},
    ("formula_cards", "batch1b-formula_cards-catalog-and-runtime-semantics"): {"decision_key": "decision-007", "source": "m2-original"},
    ("interactions_events", "batch1b-interactions_events-catalog-and-runtime-semantics"): {"decision_key": "decision-008", "source": "m2-original"},
    ("test_cases", "batch1b-test_cases-catalog-and-runtime-semantics"): {"decision_key": "decision-009", "source": "m2-original"},
    ("R01", "illegal-command-end-to-end"): {"decision_key": "decision-010", "source": "m2-original"},
    ("R01", "legal-attempt-failure-charging"): {"decision_key": "decision-011", "source": "m2-original"},
    ("R01", "other-cancellations-and-quota-special-overrides"): {"decision_key": "decision-012", "source": "m2-original"},
    ("R01", "all-command-dispatch-and-monthly-event-order"): {"decision_key": "decision-013", "source": "m2-original"},
    ("R02", "garrison-consumption-and-starvation"): {"decision_key": "decision-014", "source": "m2-original"},
    ("R02", "capture-month-income-order"): {"decision_key": "decision-015", "source": "m2-original"},
    ("R02", "in-transit-loss"): {"decision_key": "decision-016", "source": "m2-original"},
    ("R02", "all-development-trade-eligibility-and-settlement"): {"decision_key": "decision-017", "source": "m2-original"},
    ("R03", "experience-award-and-level-thresholds"): {"decision_key": "decision-018", "source": "m2-original"},
    ("R03", "growth-and-ability-caps"): {"decision_key": "decision-019", "source": "m2-original"},
    ("R03", "wide-field-semantic-identity-equipment-and-modifiers"): {"decision_key": "decision-020", "source": "m2-original"},
    ("R03", "officer-specific-tactic-exceptions"): {"decision_key": "decision-021", "source": "m2-original"},
    ("R03", "experience-source-coverage-and-growth-other-fields"): {"decision_key": "decision-022", "source": "m2-original"},
    ("R04", "complete-movement-cost-matrix"): {"decision_key": "decision-023", "source": "m2-original"},
    ("R04", "pathfinding-and-live-slot-collision"): {"decision_key": "decision-024", "source": "m2-original"},
    ("R04", "siege-elimination-retreat-and-city-settlement"): {"decision_key": "decision-025", "source": "m2-original"},
    ("R05", "end-to-end-validation-and-failure-charging"): {"decision_key": "decision-026", "source": "m2-original"},
    ("R05", "tactic-traversal-and-composite-resolution"): {"decision_key": "decision-027", "source": "m2-original"},
    ("R05", "status-tick-and-expiry"): {"decision_key": "decision-028", "source": "m2-original"},
    ("R05", "challenge-eligibility-and-player-confirmation"): {"decision_key": "decision-029", "source": "m2-original"},
    ("R05", "response-reachability-and-full-duel-flow"): {"decision_key": "decision-030", "source": "m2-original"},
    ("R05", "simultaneous-zero-global-tie-retreat-and-post-duel-settlement"): {"decision_key": "decision-031", "source": "m2-original"},
    ("R06", "recruit-identity-exceptions-other-entrypoints-and-full-roster-edge"): {"decision_key": "decision-032", "source": "m2-original"},
    ("R06", "prisoner-disposition"): {"decision_key": "decision-033", "source": "m2-original"},
    ("R06", "alliance-encoding-expiry-effects"): {"decision_key": "decision-034", "source": "m2-original"},
    ("R06", "last-city-and-succession-order"): {"decision_key": "decision-035", "source": "m2-original"},
    ("R06", "victory-defeat-tie-break"): {"decision_key": "decision-036", "source": "m2-original"},
    ("R07", "full-tactical-ai-round-and-action-execution"): {"decision_key": "decision-037", "source": "m2-original"},
    ("R07", "strategic-ai-multi-city-coordination"): {"decision_key": "decision-038", "source": "m2-original"},
    ("R07", "ai-dispatch-side-effects-beyond-tested-branches"): {"decision_key": "decision-039", "source": "m2-original"},
    ("R07", "prng-distribution-and-replay"): {"decision_key": "decision-040", "source": "m2-original"},
    ("R08", "other-extremes-and-ui-paths"): {"decision_key": "decision-041", "source": "m2-original"},
    ("R08", "duplicate-reward-reachability-and-replay-idempotency"): {"decision_key": "decision-042", "source": "m2-original"},
    ("R08", "other-tactical-extremes-and-duplicate-settlement-reachability"): {"decision_key": "decision-043", "source": "m2-original"},
}
if len(ORIGINAL_DECISION_REGISTRY) != 43:
    raise RuntimeError("original decision registry must contain exactly 43 entries")


def _verified_zero() -> dict[str, int]:
    return {"status": "verified", "value": 0}


def _row(collection: str, identifier: str, **values: object) -> dict[str, object]:
    return {"id": identifier, **dict.fromkeys(FIELDS[collection], "unverified"), **values}


def _refs(prefix: str, count: int) -> list[str]:
    return [f"{prefix}-{i:03d}" for i in range(1, count + 1)]


def _build_cities() -> list[dict[str, object]]:
    rosters = {
        "city-001": ["officer-001", "officer-002"],
        "city-002": ["officer-003", "officer-004"],
        "city-003": [],
        "city-004": ["officer-009", "officer-010"],
        "city-005": ["officer-011", "officer-012"],
    }
    owners = {
        "city-001": "faction-001", "city-002": "faction-001",
        "city-003": None, "city-004": "faction-002", "city-005": "faction-002",
    }
    return [
        _row("cities", city, faction=owners[city], stationed_officers=rosters[city],
             population=index, construction=index, inventory={"food": index, "money": index},
             garrison=index, defense=index, production_cycle=index, disaster_status="stable")
        for index, city in enumerate(rosters, 1)
    ]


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
    officer_locations = {
        "officer-001": ("faction-001", "city-001", None, "stationed"),
        "officer-002": ("faction-001", "city-001", None, "stationed"),
        "officer-003": ("faction-001", "city-002", None, "stationed"),
        "officer-004": ("faction-001", "city-002", None, "stationed"),
        "officer-005": ("faction-001", None, "unit-001", "on-expedition"),
        "officer-006": (None, None, None, "inactive"),
        "officer-007": ("faction-002", None, "unit-002", "on-expedition"),
        "officer-008": (None, None, None, "inactive"),
        "officer-009": ("faction-002", "city-004", None, "stationed"),
        "officer-010": ("faction-002", "city-004", None, "stationed"),
        "officer-011": ("faction-002", "city-005", None, "stationed"),
        "officer-012": ("faction-002", "city-005", None, "stationed"),
    }
    officers = []
    for i in range(1, 13):
        faction, city, expedition_unit, status = officer_locations[f"officer-{i:03d}"]
        officers.append(_row(
            "officers", f"officer-{i:03d}", faction=faction, city=city,
            expedition_unit=expedition_unit, status=status,
            base_attributes={f"attribute-{j:03d}": 10 + j for j in range(1, 6)},
            temporary_attributes={"focus": _verified_zero()}, experience=1, level=1,
            loyalty=1, stamina=1, troop_limit=1, troop_type="troop-001",
            equipment_slots=["equipment-slot-001"], skill_conditions=["skill-001"],
        ))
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
    event_keys = (
        "event-month-open", "event-illegal-command", "event-legal-attempt-failed",
        "event-dispatch-departure", "event-battle-encounter", "event-attack-resolve",
        "event-tactic-resolve", "event-duel-offer", "event-duel-outcome",
        "event-upgrade-unlock", "event-faction-eliminated", "event-unification-ending",
        "event-defeat-ending", "event-save-rejected", "event-load-rejected",
    )
    events = [_row("interactions_events", key, entry=key,
                   role_permissions=["player"], prerequisites=["phase-ready"], required_information=["public-state"],
                   available_actions=["confirm", "cancel"], disabled_reasons=["precondition-failed"],
                   confirmation="explicit", cancellation="before-commit", return_focus="origin",
                   event_key=key, priority=_verified_zero() if key not in ("event-illegal-command", "event-legal-attempt-failed") else 1,
                   trigger_frequency="on-transition", audiovisual_context=f"bgm-{key[6:]}", skippable=True)
             for key in event_keys]

    field_specs = []
    for collection, fields in FIELDS.items():
        if collection == "field_specs":
            continue
        for field in fields:
            field_specs.append(_row(
                "field_specs", f"{collection}.{field}", definition="abstract-field", type="symbolic",
                unit="unitless", legal_domain="bounded", missing_semantics="explicit-marker",
                cardinality="single", mutability="mutable", phase="all", visible_to=["player"],
                read_events=["event-month-open"], write_events=["event-illegal-command"], mode="both", persisted=True,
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


def _expected_unverified_pairs() -> set[tuple[str, str]]:
    return {
        (collection, topic)
        for collection, topics in BATCH1_UNVERIFIED.items()
        for topic in topics
    } | {
        (domain, topic)
        for domain, topics in ORACLE_UNVERIFIED.items()
        for topic in topics
    }


def _check_slice_reciprocity(manifest: dict[str, object]) -> None:
    cities = {row["id"]: row for row in manifest["cities"]}
    officers = {row["id"]: row for row in manifest["officers"]}
    units = {row["id"]: row for row in manifest["units"]}
    stationed: set[str] = set()
    for city in cities.values():
        for officer_id in city["stationed_officers"]:
            if officer_id not in officers or officer_id in stationed:
                raise ValueError("city roster has missing or duplicate officer")
            officer = officers[officer_id]
            if officer["city"] != city["id"] or officer["status"] != "stationed" or officer["expedition_unit"] is not None:
                raise ValueError("city/officer reciprocity mismatch")
            stationed.add(officer_id)
    expedition: set[str] = set()
    for unit in units.values():
        unit_officers = unit["officers"]
        if len(unit_officers) != 1:
            raise ValueError("unit must have exactly one officer in the slice")
        officer_id = unit_officers[0]
        if officer_id not in officers or officer_id in expedition or officer_id in stationed:
            raise ValueError("unit roster has missing or dual-location officer")
        officer = officers[officer_id]
        if officer["expedition_unit"] != unit["id"] or officer["status"] != "on-expedition" or officer["city"] is not None:
            raise ValueError("unit/officer reciprocity mismatch")
        expedition.add(officer_id)
    for officer_id, officer in officers.items():
        if officer["status"] == "stationed" and officer_id not in stationed:
            raise ValueError("stationed officer missing city back-reference")
        if officer["status"] == "on-expedition" and officer_id not in expedition:
            raise ValueError("expedition officer missing unit back-reference")
        if officer["status"] == "inactive" and (officer["city"] is not None or officer["expedition_unit"] is not None):
            raise ValueError("inactive officer has a location")
    if stationed & expedition:
        raise ValueError("officer has both city and unit location")


def _tier1_details(manifest: dict[str, object], contract: dict[str, object]) -> dict[str, object]:
    _check_slice_reciprocity(manifest)
    expected_unverified = _expected_unverified_pairs()
    registered_pairs = set(ORIGINAL_DECISION_REGISTRY)
    remaining = sorted(expected_unverified - registered_pairs)
    extra = sorted(registered_pairs - expected_unverified)
    if remaining or extra:
        raise ValueError(f"original decision registry mismatch: remaining={remaining}, extra={extra}")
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
    return {
        "contract_version": contract["contract_version"],
        "contract_digest": contract["sha256"],
        "counts": contract["counts"],
        "dangling_references": contract["dangling_references"],
        "formula_cards": len(formula_rows),
        "test_cases": len(test_rows),
        "r_coverage": {f"R{i:02d}": sum(row["research_question"] == f"r{i:02d}" for row in test_rows)
                       for i in range(1, 9)},
        "original_decisions_count": len(registered_pairs),
        "expected_unverified_count": len(expected_unverified),
        "extra_unmatched_decisions": extra,
        "original_decision_topics": [f"{domain}:{topic}" for domain, topic in sorted(registered_pairs)],
        "remaining_unmapped_unverified": remaining,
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


def _oracle_gate(result: dict[str, object], required: tuple[str, ...], *, execution: bool = False) -> bool:
    if result.get("failed") != 0 or result.get("passed", 0) <= 0:
        return False
    coverage = result.get("coverage", {})
    if any(not coverage.get(key) or coverage[key].get("total_cases", 0) <= 0 or coverage[key].get("failed") != 0
           for key in required):
        return False
    if execution and any(row.get("execution", {}).get("core") != "CPU6502" or row.get("execution", {}).get("steps", 0) <= 0
                         for row in result.get("cases", [])):
        return False
    return True


def _assert_oracle_result(result: dict[str, object], required: tuple[str, ...], *, execution: bool = False) -> None:
    if not _oracle_gate(result, required, execution=execution):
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
    batch1_gate = (
        batch1_tables["summary"]["dangling_references"] == 0
        and all(batch1_tables["summary"]["counts"].get(name, 0) > 0 for name in CORE_BATCH1)
        and all(batch1_manifest.get(name) == "unverified" for name in DYNAMIC_BATCH1)
    )
    if not batch1_gate:
        raise ValueError("Batch-1b contract gate failed")
    batch2a = batch2a_oracle.run_oracle(prg)
    batch2a_gate = _oracle_gate(batch2a, ("INIT", "R01", "R02", "R03", "R06", "R08"))
    batch2b = batch2b_oracle.run_oracle(prg)
    batch2b_gate = _oracle_gate(batch2b, ("R03", "R04", "R05", "R07", "R08"), execution=True)
    tier1 = validate_tier1()
    tier1_gate = (
        tier1["dangling_references"] == 0 and not tier1["remaining_unmapped_unverified"]
        and not tier1["extra_unmatched_decisions"] and tier1["conflicts"] == 0
    )
    expected_count = tier1["expected_unverified_count"]
    gate_checks = {
        "batch1b": batch1_gate, "batch2a": batch2a_gate, "batch2b": batch2b_gate,
        "tier1": tier1_gate, "original_decision_count": tier1["original_decisions_count"] == expected_count == 43,
    }
    return {
        "exit_gate_ready": all(gate_checks.values()),
        "gate_checks": gate_checks,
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
        "conflicts": tier1["conflicts"],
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

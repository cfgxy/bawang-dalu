# M1 local extractor and contract validator

Python 3.10+ standard library only. Run from the repository root:

```sh
python3 tools/rom-extractor/rom_extractor.py inspect
python3 tools/rom-extractor/rom_extractor.py inspect --expected-sha256 "$BASELINE_SHA256"
python3 tools/rom-extractor/rom_extractor.py split --expected-sha256 "$BASELINE_SHA256"
python3 tools/rom-extractor/rom_extractor.py extract-batch1 "$ROM_IMAGE" \
  --expected-sha256 "$BASELINE_SHA256" --out "$LOCAL_MANIFEST"
python3 tools/rom-extractor/rom_extractor.py validate-contract "$LOCAL_MANIFEST"
```

`inspect` and `split` use the local default image if no image path is supplied. Without an expected hash `inspect` reports a candidate fingerprint and header metadata only; neither structure nor fingerprint alone establishes provenance. `split` requires a locked fingerprint and writes to a **new** directory below the ignored ROM research root. It skips the trainer if present and writes 32 × 8 KiB PRG and 256 × 1 KiB CHR bank files. If a write is interrupted, discard the partial local directory before retrying. Keep raw banks and research evidence local.

`extract-batch1` reads PRG only, requires a locked SHA-256, and validates all tables and cross-references before writing the anonymous manifest. Set `LOCAL_MANIFEST` to a file below the ignored `research/` ROM research root of this worktree, not another checkout. The external-output flag is reserved for generated test fixtures. Failed extraction or validation returns nonzero and writes diagnostics to stderr only.

## Batch-2a headless comparison

```sh
python3 -m unittest discover -s tools/rom-extractor -v
python3 tools/rom-extractor/batch2a_oracle.py run-oracle "$ROM_IMAGE" \
  --expected-sha256 "$BASELINE_SHA256" \
  --out research/rom-analysis/m1-batch2a-proof/oracle.json
```

`nes_harness.py` runs all official NMOS 6502 opcodes in mapped memory. Use `CPU6502(bus, decimal=False)` for NES binary arithmetic (the decimal status bit remains readable); the default is NMOS decimal behavior. `Mapper19` initializes the three switchable 8 KiB windows, fixes the last PRG bank, mirrors internal RAM, and enforces the Mapper 19 WRAM unlock and per-quarter protection. `CPU6502.call(entry)` pushes an RTS sentinel; set `traps` to stop before an address, `hooks` to supply deterministic inputs or replace a peripheral call with `cpu.rts()`, and `trace` to observe instruction boundaries. Steps and instruction cycles are bounded; a step that would cross the budget causes the run to fail before accepting its result. This is not an NES emulator: there is no PPU/APU, DMA, automatic IRQ, open-bus fidelity, or cycle-by-cycle peripheral timing. External I/O can be stubbed at explicit addresses. `test_nes_harness.py` exercises this API using only hand-written synthetic fixtures.

`run-oracle` requires the caller's locked SHA-256 and passes Batch-1b initialization checks before doing strategic comparisons. It writes a deterministic redacted summary with aggregated counts, checked formula IDs, unverified topics and per-case verdicts; it emits no raw game state. SHA/path rejection happens before any output file is created and yields a nonzero exit with no stdout. A comparison mismatch returns nonzero and writes only the local redacted summary, not successful stdout. Output must be a non-symlinked path below the ignored Batch-2a directory of this checkout. The external-output flag is accepted only by the injected synthetic test runner in `test_batch2a_oracle.py`, not by the production CLI.

Keep traces, disassembly, raw values, local fingerprints and evidence logs in the ignored local research area; do not embed these into fixtures, committed documentation, or release assets. The [formula cards](../../docs/specs/m1-batch2a-strategic-rules.md) describe the tested paths and what they do **not** prove.

## Batch-2b tactical and AI headless comparison

```sh
python3 tools/rom-extractor/batch2b_oracle.py run-oracle "$ROM_IMAGE" \
  --expected-sha256 "$BASELINE_SHA256" \
  --out research/rom-analysis/m1-batch2b-proof/oracle.json
```

Supply the locally locked fingerprint. Every production case runs the supplied PRG through `CPU6502(Mapper19(...), decimal=False)` and compares observed flags, state or random draw counts/values against an independent reference. The deterministic JSON includes per-domain coverage (R03 experience, R04 battlefield, R05 tactics and duels, R07 AI, R08 numeric extremes), formula and case IDs, execution Bank/entry/steps, verdicts, and unverified topics; it never emits raw state, parameter tables or input fingerprints. The R08 extremes re-execute the corresponding PRG on fresh CPU instances. RNG injection and any intentional early stop are scoped in the [Batch-2b formula cards](../../docs/specs/m1-batch2b-tactical-and-ai-rules.md). This is headless execution, not a full NES simulation or end-to-end command validation.

Output must be a file below the ignored Batch-2b proof directory in this worktree. Symlinks in any part of the path are rejected; a same-directory atomic replacement avoids writing through existing hard links. `--allow-external-out-for-test` is disabled in production. Missing or mismatched SHA-256, unsafe paths and execution errors exit 1 with empty stdout. A comparison mismatch also exits 1 with empty stdout, but leaves the redacted summary at the safe output path. On success stdout matches the written file. Keep baseline-derived outputs and logs in the local ignored proof directory; unit tests use only handmade fixtures.

## M2-01 frozen formula cross-check

Build the TypeScript simulator first. The verifier runs both locked M1 oracles and compares 14 applicable formula projections with `core-sim` in both modes:

```sh
pnpm build
python3 tools/rom-extractor/m2_formula_crosscheck.py verify-m2-01 "$ROM_IMAGE" \
  --expected-sha256 "$BASELINE_SHA256" \
  --out research/rom-analysis/m2-proof/m2-01.json
```

The Node subprocess receives only numeric test vectors: ordinary inputs, threshold neighbors, and fixed accepted draws. Runtime coefficients stay local and do not replace M2 gameplay defaults. The report separates formula parity from R08 safety regressions and the 43 original M2 decisions; it does not claim end-to-end command parity or matching PRNG streams.

Success prints the same sorted ASCII JSON written to disk. A comparison mismatch writes only the redacted report and exits 1 with empty stdout; image, path, or execution errors do not write a report. The verifier rejects symlinks, parent traversal, and input replacement, and writes atomically below the ignored M2 proof directory. Do not commit images, proof files, fingerprints, or raw traces. The offline Python tests use synthetic images and require the built simulator, not the locked image.

## Redacted manifest (`m1-redacted-v1`)

This is a wire representation of [section 3 of the M0/M1 scope](../../docs/product/M0-M1-scope-and-acceptance.md), not a gameplay or distribution schema. [`SCHEMA` and `BATCH_FIELDS`](redacted_contract.py) define the collection and field names. Earlier v1 manifests remain readable without the Batch-1b fields. The top-level object has `contract_version` and every named collection. Records must have `id` and every field required for their profile. IDs and symbolic values are lowercase ASCII keys (not prose, source paths, original names, or asset bytes); `field_specs.id` is a qualified `collection.field` key. References are typed to the destination collection and must resolve there. Narrative and formulas are represented by symbolic keys only; definitions and approved abstract evidence can be maintained separately.

| Value | Meaning |
| --- | --- |
| `"unverified"` | Applicable or potentially applicable, not yet substantiated |
| `"not_applicable"` | Established not applicable |
| `null` | Explicit absent/unspecified value without either of the above assertions |
| `[]` / `{}` | Known empty list / map |
| `{"status":"verified","value":0}` | Explicitly verified numeric zero; bare `0` is rejected |

Batch-1b exports the initial city rosters and resources, officer appearances, faction rulers/control before seat selection, the fixed January 189 scenario, reciprocal city links, tactic eligibility lists, and terrain tile classes. An appearance year is an eligibility date, not evidence of a stationed officer. `validate-contract` checks the separation, ruler ownership, node coverage/connectivity, option positions and terrain coverage. Equipment, troop types and other unsubstantiated collections remain `unverified`. See the [data dictionary](../../docs/specs/m1-batch1-data-dictionary.md) for exact provenance and limitations.

## M1 Batch-3 exit audit and Tier-1 slice

The Batch-3 audit is offline and deterministic:

```sh
python3 tools/rom-extractor/m1_exit_audit.py validate-tier1
python3 tools/rom-extractor/m1_exit_audit.py verify-exit "$ROM_IMAGE" \
  --expected-sha256 "$BASELINE_SHA256" \
  --out research/rom-analysis/m1-batch3-proof/exit.json
```

`validate-tier1` builds the anonymous `m2-slice-draft` contract, validates all 17 collections, checks the 36 formula cards, R01–R08 test coverage, disjoint `illegal_command`/`legal_attempt_failed` IDs, and the complete original-decision register. The register is a real set-difference check over **43** unresolved themes (9 Batch-1b plus 34 Batch-2a/2b, including R03=5 and R08=3), and output includes the contract's `contract_digest`. The Tier-1 contract is a synthetic M2 slice contract; it deliberately does not use Batch-1b extension fields or claim that its values are research findings.

`verify-exit` first verifies the caller-supplied image SHA-256, then runs Batch-1b extraction/validation, the Batch-2a and Batch-2b CPU6502 oracles, and the Tier-1 audit. On success it writes and prints one sorted ASCII JSON document containing `exit_gate_ready`, per-batch totals, R01–R08 coverage, the Tier-1 `contract_digest`, original decision count (43), set-difference fields, and `conflicts: 0`. `exit_gate_ready` is the conjunction of the real Batch-1b, both oracle, Tier-1, and registry-count gate checks. A failed comparison writes only the local redacted summary and returns 1 with empty stdout; hash, path, or execution errors also return 1 with empty stdout.

The production `--out` path must be a non-symlinked file below the ignored `research/rom-analysis/m1-batch3-proof/` directory. The complete ancestor chain is checked for symlinks, explicit `..`, resolution escape, and attempts to replace the input image. Output is written through a same-directory temporary file and atomic replacement, so an existing hard link's other inode is not modified. `--allow-external-out-for-test` is accepted only when a synthetic runner is injected by unit tests; production invocations reject it. Keep `REPORT.md`, `verify.log`, ROM-derived summaries and all logs in that ignored proof directory; never commit them.

The functional interaction/event blueprint and the M1→M2 traceability/decision register are [here](../../docs/specs/m1-batch3-interactions-and-events.md) and [here](../../docs/specs/m1-exit-traceability-and-decisions.md).

The validator preserves each missing value in the digest; for whole collections it also preserves the marker in `counts` (an empty collection instead counts as `0`). The digest is SHA-256 of compact JSON with sorted object keys and each collection sorted by `id`; arrays within records retain order. Storage order and formatting therefore do not affect the digest, but ordering within a route or tie-break sequence does. Shape and reference checks do not attest to the contents of symbolic keys, evidence quality, or M1 exit readiness; review still owns those gates.

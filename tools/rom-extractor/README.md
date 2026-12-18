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

The validator preserves each missing value in the digest; for whole collections it also preserves the marker in `counts` (an empty collection instead counts as `0`). The digest is SHA-256 of compact JSON with sorted object keys and each collection sorted by `id`; arrays within records retain order. Storage order and formatting therefore do not affect the digest, but ordering within a route or tie-break sequence does. Shape and reference checks do not attest to the contents of symbolic keys, evidence quality, or M1 exit readiness; review still owns those gates.

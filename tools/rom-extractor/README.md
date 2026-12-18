# M1 local extractor and contract validator

Python 3.10+ standard library only. Run from the repository root:

```sh
python3 tools/rom-extractor/rom_extractor.py inspect
python3 tools/rom-extractor/rom_extractor.py inspect --expected-sha256 "$BASELINE_SHA256"
python3 tools/rom-extractor/rom_extractor.py split --expected-sha256 "$BASELINE_SHA256"
python3 tools/rom-extractor/rom_extractor.py extract-batch1 --expected-sha256 "$BASELINE_SHA256" \
  --out research/rom-analysis/output/m1-batch1/manifest.json
python3 tools/rom-extractor/rom_extractor.py validate-contract path/to/redacted.json
```

`inspect` defaults to `research/rom-analysis/baseline.nes`; pass an explicit image path to override it. Without an expected hash it reports a candidate fingerprint and header metadata only; neither the structure nor the fingerprint alone establishes provenance. `split` requires a locked fingerprint and writes to a **new** directory under `research/rom-analysis/` (default `output/banks` there; override with `--out`). It skips the trainer if present and writes 32 × 8 KiB PRG and 256 × 1 KiB CHR bank files. `--allow-external-out-for-test` is for generated test data only. If a write is interrupted, discard the partial local directory before retrying. Keep raw banks and research evidence local; this tool does not extract entities or certify legal provenance.

`extract-batch1` reads PRG only, emits the anonymous `m1-redacted-v1` manifest, and requires the locked SHA-256. It writes a manifest file only below the local `research/rom-analysis/` root; `--allow-external-out-for-test` is reserved for synthetic unit fixtures.

## Redacted manifest (`m1-redacted-v1`)

This is a wire representation of [section 3 of the M0/M1 scope](../../docs/product/M0-M1-scope-and-acceptance.md), not observed game data or a gameplay schema. [`SCHEMA`](redacted_contract.py) defines the exact collection and field names; [`fixture()`](test_redacted_contract.py) gives a generated example. The top-level object has `contract_version` and every named collection. Records must have `id` and every schema field. IDs and symbolic values are lowercase ASCII keys (not prose, source paths, original names, or asset bytes); `field_specs.id` is a qualified `collection.field` key. References are typed to the destination collection and must resolve there. Narrative and formulas are represented by symbolic keys only; definitions and approved abstract evidence can be maintained separately.

| Value | Meaning |
| --- | --- |
| `"unverified"` | Applicable or potentially applicable, not yet substantiated |
| `"not_applicable"` | Established not applicable |
| `null` | Explicit absent/unspecified value without either of the above assertions |
| `[]` / `{}` | Known empty list / map |
| `{"status":"verified","value":0}` | Explicitly verified numeric zero; bare `0` is rejected |

The validator preserves each missing value in the digest; for whole collections it also preserves the marker in `counts` (an empty collection instead counts as `0`). The digest is SHA-256 of compact JSON with sorted object keys and each collection sorted by `id`; arrays within records retain order. Storage order and formatting therefore do not affect the digest, but ordering within a route or tie-break sequence does. Shape and reference checks do not attest to the contents of symbolic keys, evidence quality, or M1 exit readiness; review still owns those gates.

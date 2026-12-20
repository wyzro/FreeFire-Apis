# Full Testing

**Date:** 20 December 2026
**Version:** `v3.2.1` (npm `@wyzro/freefire-apis`)
**Default OB:** `OB56` (live-discovered, `config/settings.yaml` fallback)

| Check | Status |
|-------|--------|
| Typecheck + build | ✅ pass |
| `test:imports` (CJS + ESM + `@wyzro/freefire-apis/types`) | ✅ pass |
| `test:ob` offline OB-version tests | ✅ 32/32 pass |
| Consumer tarball install (no credentials bundled, clear no-credential error) | ✅ pass |
| Live login (random pool account, banned accounts skipped) | ✅ pass |
| Live search `folaa` → 10 players, top `Folaa 16778836` | ✅ pass |
| Live profile / stats / items (UID `16778836`) | ✅ pass |
| Live like 1/1 (IND pool, dead guests skipped) | ✅ pass |

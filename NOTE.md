# Maintenance Notes

## OB Version Update

When Free Fire updates to a new Operation Bundle (OB), the login host, client
version and release version are discovered live from `URL_VERSION_INFO`, so a
plain OB bump usually needs no change. What does rotate per OB (OB55 broke
login this way) is the MajorLogin secure token and sometimes the AES key/IV:

```yaml
HEADERS_COMMON_RELEASE_VERSION: "OB56"   # fallback default
CLIENT_VERSION: "1.135.4"               # fallback default
CLIENT_VERSION_CODE: "2019121503"
LOGIN_SECURE_TOKEN: "..."               # MajorLogin field 94, rotates per OB
AE_MAIN_KEY / AE_MAIN_IV                # rotated in OB56
```

`LOGIN_SECURE_TOKEN` can also be overridden at runtime via the
`FF_LOGIN_SECURE_TOKEN` env var. A `400` from MajorLogin after an OB update
almost always means the secure token (or AES key) is stale.

> Users don't have to wait for this update. They can override per request
> (`api.searchAccount('nick', 'OB55')`), per instance (`new FreeFireAPI(null, { obVersion: 'OB55' })`),
> or via env (`FF_OB_VERSION=OB55`). See `docs/configuration.md`.
> Updating `settings.yaml` is still recommended so the default stays current.

No code changes needed unless Garena changes the auth flow, protobuf schemas, or API endpoints.

## Pull Request Checklist

- [ ] Update `config/settings.yaml` OB defaults + `LOGIN_SECURE_TOKEN` (and AES key/IV if rotated)
- [ ] Run `npm test` — all 6 tests must pass
- [ ] Verify `config/credentials/` YAML files are valid and have accounts
- [ ] Check `data/items.json` is present (27989+ items expected)
- [ ] Ensure `proto/` directory contains all `.proto` files

## Common Failures After OB Update

See [`docs/troubleshooting.md`](./docs/troubleshooting.md) (single source of truth for the error table).

## Quick Rebuild

```bash
npm run build
npm test
```

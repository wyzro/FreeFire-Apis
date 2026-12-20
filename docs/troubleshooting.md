# Troubleshooting

## Common Errors

| Error | Cause | Fix |
|-------|-------|-----|
| `401 Unauthorized` | Session expired / OB version mismatch | Update `HEADERS_COMMON_RELEASE_VERSION` in `config/settings.yaml` (see [`configuration.md`](./configuration.md)) |
| `400 Bad Request` (MajorLogin) | Stale `LOGIN_SECURE_TOKEN` / AES key after OB update (required since OB55) | Update `LOGIN_SECURE_TOKEN` (or `FF_LOGIN_SECURE_TOKEN` env) and `AE_MAIN_KEY`/`AE_MAIN_IV` in `config/settings.yaml` |
| `Account banned: ...` | Pooled guest account is banned | Library auto-retries other pool accounts on random login; replenish `config/credentials/` if the pool is exhausted |
| `ECONNRESET` | Server rate limit / unstable | Retry after delay, use fresh credential |
| `No credentials available` | npm package bundles no guest accounts and no `login()` was called | Call `await api.login(uid, password)` with your own guest credential, or add a local `config/credentials/{region}.yaml` pool in a repo clone |
| `ENOENT: ...items.json` | Missing data file | Ensure `data/items.json` exists |
| `ENOENT: ...proto` | Missing proto files | Ensure `proto/` dir exists with all `.proto` files |

## OB Version Update

Login host/client/OB are discovered live from the version endpoint. When Free Fire updates to a new OB and MajorLogin starts returning `400`, update `LOGIN_SECURE_TOKEN` (and AES key/IV if rotated) in `config/settings.yaml`, then:

```bash
npm run build
npm run test:imports   # offline CJS/ESM smoke test
npm run test:ob        # offline OB-version tests
npm run test:search -- folaa   # live check
```

## Debug

Each script in `src/test/` shows the full API flow.

```bash
npm test                # All live tests (sends likes too — use with care)
npm run test:search     # Search only
npm run test:profile    # Profile only
npm run test:stats      # Stats only
npm run test:items      # Items only
npm run test:register   # Register test
npm run test:like       # Send likes (pass args: uid region count)
npm run test:groq-ai    # AI tool calling test
```

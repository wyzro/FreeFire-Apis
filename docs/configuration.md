# Configuration

## `config/settings.yaml`

Core constants. Login host, client version and OB are discovered live from `URL_VERSION_INFO`; the values here are fallbacks. `LOGIN_SECURE_TOKEN` rotates per OB and can be overridden via `FF_LOGIN_SECURE_TOKEN` env.

```yaml
AE_MAIN_KEY: "..."          # rotated in OB56
AE_MAIN_IV: "..."

HEADERS_COMMON_RELEASE_VERSION: "OB56"  # fallback; live OB is auto-discovered
CLIENT_VERSION: "1.135.4"
CLIENT_VERSION_CODE: "2019121503"
LOGIN_SECURE_TOKEN: "..."   # MajorLogin field 94, required since OB55, rotates per OB
URL_VERSION_INFO: "https://version.ggwhitehawk.com/live/ver.php"

URL_MAJOR_LOGIN: "https://loginbp.ppmainecoonghj.com/MajorLogin"  # fallback host
URL_MAJOR_REGISTER: "https://loginbp.ppmainecoonghj.com/MajorRegister"
```

## OB Override (No Library Update Needed)

If the game moved to a new OB but `settings.yaml` still has the old one, override it directly:

```ts
// Per request (highest priority)
await api.searchAccount('nick', 'OB56');

// Per instance (applies to all requests from it)
const api = new FreeFireAPI(null, { obVersion: 'OB56' });

// Via env (no code changes)
 // FF_OB_VERSION=OB56 npm test
 // FFAPIS_OB_VERSION / FFAPIS_OB also supported
```

Auto-normalized: `"56"` → `"OB56"`, `"ob56"` → `"OB56"`.
Priority: request > instance > env > `settings.yaml`.

Exported helpers:

```ts
import { DEFAULT_OB_VERSION, normalizeObVersion, resolveObVersion, getCommonHeaders } from '@wyzro/freefire-apis';
```

## Credentials

The npm package does **not** bundle guest accounts. Log in with your own:

```ts
await api.login('uid', 'password');
```

Repo clones can instead keep a local pool at `config/credentials/{region}.yaml`
(lowercase keys, exactly this shape):

```yaml
- uid: "123456789"
  password: "guest-password"
- uid: "987654321"
  password: "guest-password"
```

Random login picks from the pool and skips banned accounts automatically.
Used credentials are tracked per target to prevent reuse for likes.

## Regions

Supported: `IND`, `SG`, `BR`, `US`, `RU`, `TH`, `VN`, `TW`, `ME`, `CIS`, `BD`

**Note:** ID and PK do NOT support guest registration.

## Environment Variables

| Variable | Purpose |
|----------|---------|
| `FF_OB_VERSION` | OB override (also `FFAPIS_OB_VERSION` / `FFAPIS_OB`) |
| `FF_LOGIN_SECURE_TOKEN` | MajorLogin secure token override when it rotates before a library update |

# API Reference — `v3.1.0`

> Every method below accepts an optional `obVersion` (`'OB56'`, `'55'`, or `{ obVersion: 'OB56' }`).
> Priority: request > instance > env (`FF_OB_VERSION`) > `config/settings.yaml`.
> See [`configuration.md`](./configuration.md) for details.

## FreeFireAPI

### `new FreeFireAPI(region?, options?)`

```ts
const api = new FreeFireAPI(); // default OB from settings.yaml
const api56 = new FreeFireAPI(null, { obVersion: 'OB56' });
api56.setObVersion('OB56');
api56.getObVersion(); // "OB56"
```

### `searchAccount(keyword: string, obVersion?): Promise<SearchResult[]>`

Search players by nickname.

```ts
const results = await api.searchAccount('FannBot');
// [{ accountid, nickname, level }, ...]
```

### `getPlayerProfile(uid: string | number, obVersion?): Promise<PlayerProfile>`

Player details: basic info, clan, pet, equipped skills.

```ts
const profile = await api.getPlayerProfile('7512027025');
// { basicinfo, claninfo, petinfo, profileinfo }
```

### `getPlayerItems(uid: string | number, obVersion?): Promise<ProcessedPlayerItems | null>`

Equipped items with metadata from `data/items.json`.

```ts
const items = await api.getPlayerItems('7512027025');
// { outfit, weapons, skills, pet, basic_info }
```

### `getPlayerStats(uid, mode, matchType, obVersion?): Promise<PlayerStats>`

| Param | Type | Description |
|-------|------|-------------|
| `mode` | `'br' \| 'cs'` | Battle Royale or Clash Squad |
| `matchType` | `'career' \| 'ranked' \| 'normal'` | Match type |

```ts
const br = await api.getPlayerStats('uid', 'br', 'career');
const cs = await api.getPlayerStats('uid', 'cs', 'ranked');
```

### `register(region: string, nickname?: string | null, obVersion?): Promise<RegisterResult>`

Create a guest account.

```ts
const acc = await api.register('IND');
// { uid, password, passwordHash, region, nickname }
```

### `login(uid, password, obVersion?): Promise<Session>`

```ts
await api.login('uid', 'password');
```

## LikeAPI

### `new LikeAPI(options?)`

```ts
import { LikeAPI } from '@wyzro/freefire-apis';
const like = new LikeAPI();
const like56 = new LikeAPI({ obVersion: 'OB56' });
```

### `sendLikes(targetUid, region, likeCount?, obVersion?): Promise<LikeResult>`

Send profile likes using guest accounts. Max 100/day per target.

```ts
import { LikeAPI } from '@wyzro/freefire-apis';
const like = new LikeAPI();
await like.sendLikes('target_uid', 'IND', 100);
await like.sendLikes('target_uid', 'IND', { likeCount: 10, obVersion: 'OB56' });
```

## Helpers

### `fetchVersionInfo(): Promise<VersionInfo>`

Live OB/client version and login-host discovery (cached 10 minutes, `settings.yaml` fallback, host allowlist enforced).

```ts
import { fetchVersionInfo } from '@wyzro/freefire-apis';
const info = await fetchVersionInfo();
// { releaseVersion: 'OB56', clientVersion: '1.135.4', majorLoginUrl: 'https://loginbp.../MajorLogin', ... }
```

### `BannedAccountError`

Thrown when MajorLogin returns a blacklist response instead of a session. Random-pool login and `LikeAPI` catch it internally and skip to the next account; a direct `login(uid, password)` surfaces it.

```ts
import { BannedAccountError } from '@wyzro/freefire-apis';
try {
  await api.login('uid', 'password');
} catch (err) {
  if (err instanceof BannedAccountError) console.error('banned:', err.reason);
}
```

# API reference

Every method takes an optional OB version as its last argument. Pass `'OB56'`, `'55'`, or `{ obVersion: 'OB56' }`. When you leave it out, the library uses the instance setting, then the `FF_OB_VERSION` environment variable, then the default in `config/settings.yaml`.

## FreeFireAPI

### `new FreeFireAPI(region?, options?)`

```ts
const api = new FreeFireAPI();
const api56 = new FreeFireAPI(null, { obVersion: 'OB56' });
api56.setObVersion('OB56');
api56.getObVersion(); // "OB56"
```

### `login(uid, password, obVersion?)`

Logs in with a guest account and caches the session for later calls.

```ts
await api.login('uid', 'password');
```

### `searchAccount(keyword, obVersion?)`

Searches players by nickname. Returns an array of `{ accountid, nickname, level }`.

```ts
const results = await api.searchAccount('FannBot');
```

### `getPlayerProfile(uid, obVersion?)`

Returns the full profile: basic info, clan, pet, and equipped skills.

```ts
const profile = await api.getPlayerProfile('7512027025');
console.log(profile.basicinfo.nickname, profile.basicinfo.level);
```

### `getPlayerStats(uid, mode, matchType, obVersion?)`

`mode` is `'br'` for Battle Royale or `'cs'` for Clash Squad. `matchType` is `'career'`, `'ranked'`, or `'normal'`.

```ts
const br = await api.getPlayerStats('uid', 'br', 'career');
const cs = await api.getPlayerStats('uid', 'cs', 'ranked');
```

### `getPlayerItems(uid, obVersion?)`

Returns equipped items with their metadata, or `null` when nothing comes back.

```ts
const items = await api.getPlayerItems('7512027025');
// { outfit, weapons, skills, pet, basic_info }
```

### `register(region, nickname?, obVersion?)`

Creates a new guest account and returns its credentials. Log in and store pool entries with `passwordHash`, not the raw `password`. The server assigns the account region from your connection, so it may differ from the region you pass.

```ts
const acc = await api.register('IND');
// { uid, password, passwordHash, region, nickname }
await api.login(acc.uid, acc.passwordHash);
```

## LikeAPI

### `sendLikes(targetUid, region, likeCount?, obVersion?)`

Sends profile likes from guest accounts. A target can receive up to 100 likes a day.

```ts
import { LikeAPI } from '@wyzro/freefire-apis';

const like = new LikeAPI();
await like.sendLikes('target_uid', 'IND', 100);
await like.sendLikes('target_uid', 'IND', { likeCount: 10, obVersion: 'OB56' });
```

## LLM tools

The package includes OpenAI style function schemas plus a handler that runs them. They work with Groq, OpenAI, Claude, or anything else that speaks the same format.

```ts
import { freefireTools, FreeFireAIToolHandler } from '@wyzro/freefire-apis';

const handler = new FreeFireAIToolHandler();
const result = await handler.execute({
  id: 'call_1',
  type: 'function',
  function: { name: 'search_player', arguments: '{"keyword":"FannBot"}' },
});
```

The available tools are `search_player`, `get_player_profile`, `get_player_items`, `get_player_stats`, `send_likes`, and `register_account`. Use `handler.executeMany([...])` to run several calls at once. A full streaming example lives in `src/test/groq-ai-tool-calling.ts`.

## Helpers

### `fetchVersionInfo()`

Returns the live OB, client version, and login host. Results are cached for 10 minutes, with `config/settings.yaml` as a fallback.

```ts
import { fetchVersionInfo } from '@wyzro/freefire-apis';

const info = await fetchVersionInfo();
// { releaseVersion: 'OB56', clientVersion: '1.135.8', majorLoginUrl: 'https://.../MajorLogin' }
```

### `BannedAccountError`

Thrown when the account you log in with is banned. Pool based logins catch it and move on to the next account automatically. A direct `login()` call lets it through so you can handle it yourself.

```ts
import { BannedAccountError } from '@wyzro/freefire-apis';

try {
  await api.login('uid', 'password');
} catch (err) {
  if (err instanceof BannedAccountError) console.error('banned:', err.reason);
}
```

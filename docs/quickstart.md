# Quick Start

## Install

```bash
npm install @wyzro/freefire-apis
```

Requires Node.js >= 18. Works with both ESM (`import`) and CommonJS (`require`):

```js
const { FreeFireAPI } = require('@wyzro/freefire-apis');
```

TypeScript types are included; shared types are also available from `@wyzro/freefire-apis/types`.

## First API Call

```ts
import { FreeFireAPI } from '@wyzro/freefire-apis';

const api = new FreeFireAPI();
await api.login('guest-uid', 'guest-password'); // your own guest credential

// Search players
const players = await api.searchAccount('FannBot');
console.log(players);

// Get profile
const profile = await api.getPlayerProfile('7512027025');
console.log(profile.basicinfo.nickname, profile.basicinfo.level);

// Get stats
const br = await api.getPlayerStats('7512027025', 'br', 'career');
const cs = await api.getPlayerStats('7512027025', 'cs', 'career');
```

## Auth Flow

The published package does not bundle guest accounts. Log in with your own guest credential first:

```ts
await api.login('uid', 'password');
```

That requests a Garena guest token, encodes MajorLogin via Protobuf, and caches the session for subsequent calls.

When running from a repo clone with `config/credentials/{region}.yaml` present, the first API call can instead load a random credential from that local pool automatically.

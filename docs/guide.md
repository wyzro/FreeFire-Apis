# Guide

## Credentials

The npm package does not come with guest accounts. Bring your own and log in before making calls:

```ts
await api.login('uid', 'password');
```

If you run from a clone of this repo, you can keep a pool of accounts in `config/credentials/{region}.yaml` instead. The first call then picks one at random and skips any that turn out to be banned.

```yaml
- uid: "123456789"
  password: "secret"
- uid: "987654321"
  password: "secret"
```

## Regions

Supported regions: `IND`, `SG`, `ID`, `BR`, `US`, `RU`, `TH`, `VN`, `TW`, `ME`, `CIS`, `BD`. A new guest account's region is assigned by the server from your connection, so `register('ID')` only produces an ID account when you run it from an Indonesian connection.

## Configuration

Defaults live in `config/settings.yaml`. The login host, client version, and OB are discovered live, so the values in the file are only fallbacks. Two things rotate with game updates and are worth knowing about: the MajorLogin secure token and, occasionally, the AES key and IV.

You can override the secure token without touching the file:

```bash
FF_LOGIN_SECURE_TOKEN=your-token node app.js
```

Environment variables:

| Variable | What it does |
|----------|--------------|
| `FF_OB_VERSION` | Pins the OB version. `FFAPIS_OB_VERSION` and `FFAPIS_OB` work too. |
| `FF_LOGIN_SECURE_TOKEN` | Overrides the MajorLogin secure token. |

## Common errors

| Error | Likely cause | What to do |
|-------|--------------|------------|
| `401 Unauthorized` | Session expired, or the OB version is off | Log in again, or pin the current OB |
| `400 Bad Request` on MajorLogin | The secure token or AES key rotated with a game update | Update `LOGIN_SECURE_TOKEN` and `AE_MAIN_KEY` / `AE_MAIN_IV` in `config/settings.yaml`, or set `FF_LOGIN_SECURE_TOKEN` |
| `Account banned` | That guest account is banned | Use another account. Pool logins skip banned ones on their own |
| `No credentials available` | No login yet and no local pool | Call `api.login(uid, password)` first |
| `ECONNRESET` | Rate limit or a flaky connection | Wait a bit and retry |
| `ENOENT` for items or proto files | Missing data files in a clone | Make sure `data/items.json` and the `proto/` folder are present |

## Running the tests

```bash
npm run build
npm run test:imports        # offline import check
npm run test:ob             # offline OB version tests
npm run test:search -- folaa
npm run test:profile -- 7512027025
npm run test:like -- 7512027025 IND 1
```

Careful with plain `npm test`. It runs the live suite and sends real likes.

## Publishing

Bump the version in `package.json` and `package-lock.json`, commit with a Conventional Commits message, push to `main`, then publish `@wyzro/freefire-apis` to npm.

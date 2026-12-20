import axios from 'axios';
import crypto from 'crypto';
import {
  URLS,
  HEADERS,
  GARENA_CLIENT,
  CLIENT_VERSION,
  CLIENT_VERSION_CODE,
  LOGIN_SECURE_TOKEN,
  VERSION_INFO_URL,
  getCommonHeaders,
} from './constants';
import { encrypt } from './crypto';
import { getErrorMessage } from '@/types';

/**
 * OB55+ MajorLogin flow.
 *
 * Since OB55 the login server rejects the old minimal payload
 * ({ openid, logintoken, platform }) with HTTP 400. A working login now needs:
 *  - the rotated AES key/IV (config/settings.yaml),
 *  - a full device-profile protobuf payload including the secure token
 *    (field 94, `LOGIN_SECURE_TOKEN` in settings.yaml — rotates per OB),
 *  - UnityPlayer headers with the `X-GA-SV` timestamp,
 *  - the current MajorLogin host / client version, discovered live from
 *    the version endpoint (falling back to settings.yaml values),
 *  - skipping the 64-byte prefix in front of the MajorLoginRes protobuf.
 *
 * Payload layout follows the verified OB56 flow in TSun-FF-JWT-API (MIT):
 * https://github.com/TSun-FreeFire/TSun-FF-JWT-API
 */

export class BannedAccountError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`Account banned: ${reason}`);
    this.name = 'BannedAccountError';
    this.reason = reason;
  }
}

export interface VersionInfo {
  clientVersion: string;
  clientVersionCode: string;
  releaseVersion: string;
  majorLoginUrl: string;
}

export interface MajorLoginResult {
  token: string;
  serverUrl: string;
  accountId: string;
  region: string;
}

// The version response chooses the MajorLogin host, so only trust known
// Garena login domains before sending an access token there.
const ALLOWED_LOGIN_HOST_SUFFIXES = [
  '.ppmainecoonghj.com',
  '.ggpolarbear.com',
  '.ggblueshark.com',
  '.freefiremobile.com',
  '.freefireind.in',
];

let versionCache: { info: VersionInfo; fetchedAt: number } | null = null;
const VERSION_CACHE_TTL_MS = 10 * 60 * 1000;

function fallbackVersionInfo(obVersionOverride?: string | null): VersionInfo {
  return {
    clientVersion: CLIENT_VERSION,
    clientVersionCode: CLIENT_VERSION_CODE,
    releaseVersion: obVersionOverride || getCommonHeaders()['ReleaseVersion'],
    majorLoginUrl: URLS.MAJOR_LOGIN,
  };
}

export async function fetchVersionInfo(obVersionOverride?: string | null): Promise<VersionInfo> {
  if (versionCache && Date.now() - versionCache.fetchedAt < VERSION_CACHE_TTL_MS) {
    const cached = versionCache.info;
    return obVersionOverride ? { ...cached, releaseVersion: obVersionOverride } : cached;
  }
  try {
    const response = await axios.get(VERSION_INFO_URL, {
      params: {
        version: CLIENT_VERSION,
        lang: 'en',
        device: 'android',
        channel: '3rd_party',
        appstore: 'thirdparty',
        region: 'DEFAULT',
        release_version: getCommonHeaders()['ReleaseVersion'],
        whitelist_version: '1.8.1',
        whitelist_sp_version: '1.0.0',
        device_name: 'vivo V2238',
        device_CPU: 'ARM64 FP ASIMD AES',
        device_GPU: 'Mali-G610',
        device_mem: '5460',
      },
      headers: {
        'User-Agent': HEADERS.COMMON['User-Agent'],
        Accept: '*/*',
        'Accept-Encoding': 'deflate, gzip',
        'X-GA-SV': String(Math.floor(Date.now() / 1000)),
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Unity-Version': HEADERS.COMMON['X-Unity-Version'],
      },
      timeout: 15000,
    });
    const info = response.data as Record<string, unknown>;
    const serverUrl = String(info.server_url || '').replace(/\/$/, '');
    const host = new URL(serverUrl).hostname.toLowerCase();
    if (!ALLOWED_LOGIN_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
      throw new Error(`Untrusted MajorLogin host from version info: ${host}`);
    }
    const result: VersionInfo = {
      clientVersion: String(info.remote_version || CLIENT_VERSION),
      clientVersionCode: String(info.client_version_code || info.version_code || CLIENT_VERSION_CODE),
      releaseVersion: String(info.latest_release_version || getCommonHeaders()['ReleaseVersion']),
      majorLoginUrl: `${serverUrl}/MajorLogin`,
    };
    versionCache = { info: result, fetchedAt: Date.now() };
    return obVersionOverride ? { ...result, releaseVersion: obVersionOverride } : result;
  } catch {
    // Discovery is best-effort; settings.yaml carries working defaults.
    return fallbackVersionInfo(obVersionOverride);
  }
}

// --- minimal protobuf wire helpers (field-number keyed) ---

type ProtoValue = number | string | Buffer;

function encodeVarint(n: number): Buffer {
  const out: number[] = [];
  let value = n;
  while (value > 0x7f) {
    out.push((value & 0x7f) | 0x80);
    value = Math.floor(value / 128);
  }
  out.push(value);
  return Buffer.from(out);
}

export function encodeProtoFields(data: Record<number, ProtoValue>): Buffer {
  const parts: Buffer[] = [];
  for (const [fieldNum, value] of Object.entries(data).sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const num = Number(fieldNum);
    if (typeof value === 'number') {
      parts.push(encodeVarint((num << 3) | 0), encodeVarint(value));
    } else {
      const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
      parts.push(encodeVarint((num << 3) | 2), encodeVarint(bytes.length), bytes);
    }
  }
  return Buffer.concat(parts);
}

/** Parse a protobuf message into field-number -> values (varints as bigint, bytes as Buffer). */
export function parseProtoFields(buf: Buffer): Map<number, Array<bigint | Buffer>> {
  const fields = new Map<number, Array<bigint | Buffer>>();
  let offset = 0;
  const readVarint = (): bigint => {
    let shift = 0n;
    let result = 0n;
    while (offset < buf.length) {
      const byte = buf[offset++];
      result |= BigInt(byte & 0x7f) << shift;
      if (!(byte & 0x80)) break;
      shift += 7n;
    }
    return result;
  };
  while (offset < buf.length) {
    const tag = Number(readVarint());
    const num = tag >> 3;
    const wire = tag & 7;
    if (num === 0) break;
    let value: bigint | Buffer;
    if (wire === 0) {
      value = readVarint();
    } else if (wire === 2) {
      const len = Number(readVarint());
      value = buf.subarray(offset, offset + len);
      offset += len;
    } else if (wire === 5) {
      value = buf.subarray(offset, offset + 4);
      offset += 4;
    } else if (wire === 1) {
      value = buf.subarray(offset, offset + 8);
      offset += 8;
    } else {
      break;
    }
    const list = fields.get(num) || [];
    list.push(value);
    fields.set(num, list);
  }
  return fields;
}

function buildLoginPayload(
  openId: string,
  accessToken: string,
  region: string,
  version: VersionInfo
): Buffer {
  const fields: Record<number, ProtoValue> = {
    3: new Date().toISOString().slice(0, 19).replace('T', ' '),
    4: 'free fire',
    5: 1,
    7: version.clientVersion,
    8: 'Android OS 13 / API-33 (TP1A.220624.014_MOD1/eng.compil.20241021.172233)',
    9: 'Handheld',
    10: '45412',
    11: 'WIFI',
    12: 1280,
    13: 720,
    14: '360',
    15: 'ARM64 FP ASIMD AES | 2256 | 8',
    16: 5459,
    17: 'Mali-G610',
    18: 'OpenGL ES 3.2 v1.g18p0-01eac0.cd571ae59e7ea544df5464df2f921592',
    19: `Google|${crypto.randomUUID()}`,
    20: '162.128.225.202',
    21: 'en',
    22: openId,
    23: '4',
    24: 'Handheld',
    25: 'vivo V2238',
    26: region || 'SG',
    29: accessToken,
    30: 1,
    41: '45412',
    42: 'WIFI',
    57: '1ac4b80ecf0478a44203bf8fac6120f5',
    60: 28294,
    61: 23330,
    62: 2268,
    64: 23458,
    65: 28294,
    66: 23458,
    67: 28294,
    70: 4, // platform
    73: 1,
    74: '/data/app/~~WdrRGrSpLpM8bAOBWGlNbA==/com.dts.freefireth-6xEWJNa-_NAixi-6sdVZ4Q==/lib/arm64',
    76: 1,
    77: '5c88d87289ac28a96ef28de08b51e00c|/data/app/~~WdrRGrSpLpM8bAOBWGlNbA==/com.dts.freefireth-6xEWJNa-_NAixi-6sdVZ4Q==/base.apk',
    78: 6,
    79: 2,
    81: '64',
    83: version.clientVersionCode,
    85: 3,
    86: 'OpenGLES2',
    87: 8191,
    88: 4,
    92: 10247,
    93: '3rd_party',
    94: LOGIN_SECURE_TOKEN, // secure token — required since OB55, rotates per OB
    95: 2000000,
    96: '{"cur_rate":[30,45,60],"support_etc2":false}',
    97: 1,
    98: 1,
    99: '4',
    100: '4',
    104: 54817,
    105: 1,
    106: 'https://dl.cdn.freefiremobile.com/live/ABHotUpdates/|https://dl-core.cdn.freefiremobile.com/live/ABHotUpdates/|6a424c8e961f5b2ca2bb70259b5a2685',
    107: '1.4ef81b4991eb0446',
  };
  return encodeProtoFields(fields);
}

function parseLoginResponse(body: Buffer): MajorLoginResult {
  // Responses carry a 64-byte prefix before the MajorLoginRes protobuf.
  for (const offset of [64, 0, 8, 16, 32, 48]) {
    if (body.length <= offset) continue;
    const fields = parseProtoFields(body.subarray(offset));
    const tokenBuf = fields.get(8)?.[0];
    const token = Buffer.isBuffer(tokenBuf) ? tokenBuf.toString('utf8') : '';
    if (token.startsWith('eyJ')) {
      const str = (num: number): string => {
        const v = fields.get(num)?.[0];
        return Buffer.isBuffer(v) ? v.toString('utf8') : '';
      };
      return {
        token,
        serverUrl: str(10),
        accountId: String(fields.get(1)?.[0] ?? ''),
        region: str(2),
      };
    }
    // Banned accounts get a blacklist message (field 13) instead of a token:
    // { 1: 1, 3: ban timestamp, 4: reason }
    const blacklist = fields.get(13)?.[0];
    if (Buffer.isBuffer(blacklist)) {
      const nested = parseProtoFields(blacklist);
      const reasonBuf = nested.get(4)?.[0];
      const reason = Buffer.isBuffer(reasonBuf) ? reasonBuf.toString('utf8') : 'unknown reason';
      throw new BannedAccountError(reason);
    }
  }
  throw new Error('Major login failed: no token in response');
}

/** Exchange a Garena access token for a game session (JWT + server URL). */
export async function performMajorLogin(options: {
  accessToken: string;
  openId: string;
  region?: string;
  obVersionOverride?: string | null;
}): Promise<MajorLoginResult> {
  const version = await fetchVersionInfo(options.obVersionOverride);
  const encryptedBody = encrypt(
    buildLoginPayload(options.openId, options.accessToken, options.region || 'SG', version)
  );
  const headers = getCommonHeaders(version.releaseVersion);
  // The login host occasionally answers 404/503 for a valid request; retry once.
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await axios.post(version.majorLoginUrl, encryptedBody, {
        headers: {
          ...headers,
          Accept: '*/*',
          Authorization: 'Bearer',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        responseType: 'arraybuffer',
        timeout: 30000,
      });
      return parseLoginResponse(Buffer.from(response.data as ArrayBuffer));
    } catch (error) {
      if (error instanceof BannedAccountError) throw error;
      const status = axios.isAxiosError(error) ? error.response?.status : 0;
      if (attempt === 0 && status && [404, 502, 503, 504].includes(status)) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      throw new Error(`Major Login Request Failed: ${getErrorMessage(error)}`);
    }
  }
}

/** Garena guest token grant: uid + password -> access token + open id. */
export async function getGarenaAccessToken(
  uid: string,
  password: string
): Promise<{ accessToken: string; openId: string }> {
  const params = new URLSearchParams();
  params.append('uid', uid);
  params.append('password', password);
  params.append('response_type', 'token');
  params.append('client_type', '2');
  params.append('client_secret', GARENA_CLIENT.CLIENT_SECRET);
  params.append('client_id', GARENA_CLIENT.CLIENT_ID);
  try {
    const response = await axios.post(URLS.GARENA_TOKEN, params, {
      headers: HEADERS.GARENA_AUTH,
      timeout: 30000,
    });
    const data = response.data as { access_token?: string; open_id?: string };
    if (!data?.access_token || !data?.open_id) {
      throw new Error('Garena authentication failed: Invalid credentials or response');
    }
    return { accessToken: data.access_token, openId: data.open_id };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Garena authentication')) throw error;
    throw new Error(`Garena Auth Request Failed: ${getErrorMessage(error)}`);
  }
}

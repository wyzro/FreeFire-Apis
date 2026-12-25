import axios from 'axios';
import crypto from 'crypto';
import { protoHandler } from './protobuf';
import { HEADERS, URLS, GARENA_CLIENT, getCommonHeaders, resolveObVersion, normalizeObVersion } from './constants';
import { performMajorLogin, getGarenaAccessToken, fetchVersionInfo, BannedAccountError } from './major-login';
import { processPlayerItems } from './utils';
import { CredentialManager } from './credential-manager';
import fs from 'fs';
import path from 'path';
import type { Session, GarenaTokenResponse, GarenaGuestRegisterResponse, SearchResult, RegisterResult, ProcessedPlayerItems, PlayerProfile, PlayerStats, FreeFireAPIOptions } from '@/types';
import { getErrorMessage } from '@/types';
import { resolveProjectDir } from './resolve-path';

type ObVersionParam = string | number | { obVersion?: string | number | null } | null | undefined;

function parseObArg(arg: ObVersionParam): string | null {
  if (arg === undefined || arg === null) return null;
  if (typeof arg === 'object') return normalizeObVersion((arg as { obVersion?: string | number | null }).obVersion);
  return normalizeObVersion(arg as string | number);
}

/**
 * Main API client for interacting with the Free Fire game servers.
 * Handles authentication, player lookup, stats retrieval, and account registration.
 */
export class FreeFireAPI {
  public session: Session;
  public region: string | null;
  public credentialManager: CredentialManager | null;
  public obVersion: string | null = null;
  private allCredentials: Array<{ uid: string; password: string; region: string }> | null = null;

  /**
   * Creates a new FreeFireAPI instance.
   * @param region - Optional region code (e.g., 'IND', 'BR') to scope credential lookup.
   * @param options - Optional instance options or OB string. Example: `new FreeFireAPI(null, { obVersion: 'OB55' })`
   *   or `new FreeFireAPI('IND', 'OB55')`. When omitted, OB falls back to `config/settings.yaml` (or `FF_OB_VERSION` env).
   *   Per-request `obVersion` param always wins over this instance value: useful when the bundled
   *   library is outdated but you already know the newest OB.
   */
  constructor(region: string | null = null, options?: FreeFireAPIOptions | string | null) {
    this.session = { token: null, serverUrl: null, openId: null, accountId: null };
    this.region = region;
    this.credentialManager = region ? new CredentialManager(region) : null;
    if (typeof options === 'string') {
      this.obVersion = normalizeObVersion(options);
    } else if (options && typeof options === 'object') {
      this.obVersion = normalizeObVersion(options.obVersion);
    }
  }

  /**
   * Set instance-level OB override (e.g. `api.setObVersion('OB55')`).
   * Pass `null` to clear and fall back to `config/settings.yaml` / env.
   */
  setObVersion(version: string | number | null): void {
    this.obVersion = normalizeObVersion(version);
  }

  /**
   * Get effective OB version (instance override > env > settings.yaml default).
   */
  getObVersion(): string {
    return resolveObVersion(null, this.obVersion);
  }

  private _headers(requestOb?: ObVersionParam): Record<string, string> {
    return getCommonHeaders(parseObArg(requestOb), this.obVersion);
  }

  /**
   * Switches the active region and initializes a new credential manager.
   * @param region - Region code to switch to.
   */
  setRegion(region: string): void {
    this.region = region;
    this.credentialManager = new CredentialManager(region);
  }

  private _loadAllCredentials(): Array<{ uid: string; password: string; region: string }> {
    if (this.allCredentials) return this.allCredentials;

    const allCreds: Array<{ uid: string; password: string; region: string }> = [];

    try {
      const credentialsDir = resolveProjectDir('config/credentials');
      const files = fs.readdirSync(credentialsDir);
      for (const file of files) {
        if (file.endsWith('.yaml')) {
          const filePath = path.join(credentialsDir, file);
          const content = fs.readFileSync(filePath, 'utf8');
          const lines = content.split('\n');
          const region = file.replace(/\.yaml$/, '');
          let currentAccount: { uid: string; password: string; region: string } | null = null;

          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.startsWith('- uid:')) {
              if (currentAccount) allCreds.push(currentAccount);
              const uidMatch = trimmed.match(/uid:\s*"([^"]+)"/);
              currentAccount = { uid: uidMatch ? uidMatch[1] : '', password: '', region };
            } else if (trimmed.startsWith('password:') && currentAccount) {
              const pwdMatch = trimmed.match(/password:\s*"([^"]+)"/);
              if (pwdMatch) currentAccount.password = pwdMatch[1];
            }
          }

          if (currentAccount && currentAccount.password) allCreds.push(currentAccount);
        }
      }
    } catch (error) {
      console.error('[API] Failed to load all credentials:', getErrorMessage(error));
    }

    this.allCredentials = allCreds;
    console.log(`[API] Loaded ${allCreds.length} credentials from all regions`);
    return allCreds;
  }

  private _shuffledCredentialsFromAll(): Array<{ uid: string; password: string; region: string }> {
    const creds = [...this._loadAllCredentials()];
    if (creds.length === 0) throw new Error('No credentials available: the npm package does not bundle guest accounts. Call login(uid, password) with your own guest credential, or add config/credentials/{REGION}.yaml when running from a repo clone.');
    for (let i = creds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [creds[i], creds[j]] = [creds[j], creds[i]];
    }
    return creds;
  }

  /**
   * Logs in using a random credential from any available region pool.
   * @param obVersion - Optional OB override for this request only (e.g. 'OB55'). Falls back to instance/env/default.
   * @returns A valid session containing token, server URL, and account details.
   */
  async loginWithRandomCredentialFromAll(obVersion?: ObVersionParam): Promise<Session> {
    // Much of the bundled pool is banned; keep trying other accounts
    // instead of failing the whole call on the first banned one.
    const maxAttempts = 12;
    let lastError: Error | null = null;
    for (const cred of this._shuffledCredentialsFromAll().slice(0, maxAttempts)) {
      try {
        console.log(`[API] Using random credential from ${cred.region}: ${cred.uid}`);
        return await this._loginWithRegion(cred.uid, cred.password, cred.region, obVersion);
      } catch (error) {
        if (!(error instanceof BannedAccountError)) throw error;
        console.log(`[API] Credential ${cred.uid} banned (${error.reason}), trying another`);
        lastError = error;
      }
    }
    throw lastError || new Error('Login failed: no usable credential found');
  }

  /**
   * Logs in using a random credential from the currently set region pool.
   * Falls back to all-region lookup if no region is configured.
   * @param obVersion - Optional OB override for this request only.
   * @returns A valid session containing token, server URL, and account details.
   */
  async loginWithRandomCredential(obVersion?: ObVersionParam): Promise<Session> {
    if (!this.credentialManager) {
      return this.loginWithRandomCredentialFromAll(obVersion);
    }
    const pool = [...this.credentialManager.getPool()];
    if (pool.length === 0) throw new Error(`No credentials available in pool for region ${this.region}`);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    let lastError: Error | null = null;
    for (const cred of pool.slice(0, 12)) {
      try {
        console.log(`[API] Using random credential from ${this.region}: ${cred.uid}`);
        return await this._loginWithRegion(cred.uid, cred.password, this.region || 'SG', obVersion);
      } catch (error) {
        if (!(error instanceof BannedAccountError)) throw error;
        console.log(`[API] Credential ${cred.uid} banned (${error.reason}), trying another`);
        lastError = error;
      }
    }
    throw lastError || new Error('Login failed: no usable credential found');
  }

  /**
   * Authenticates with a specific UID and password.
   * @param uid - Garena account UID.
   * @param password - Account password.
   * @param obVersion - Optional OB override for this login only (e.g. 'OB55').
   * @returns A valid session containing token, server URL, and account details.
   */
  async login(uid: string, password: string, obVersion?: ObVersionParam): Promise<Session> {
    return this._loginWithRegion(uid, password, this.region || 'SG', obVersion);
  }

  private async _loginWithRegion(uid: string, password: string, region: string, obVersion?: ObVersionParam): Promise<Session> {
    if (!uid || !password) throw new Error('Missing credentials. Please provide UID and PASSWORD to login(uid, password).');

    const { accessToken, openId } = await getGarenaAccessToken(uid, password);
    const loginData = await performMajorLogin({
      accessToken,
      openId,
      region,
      obVersionOverride: parseObArg(obVersion) || this.obVersion,
    });

    this.session.token = loginData.token;
    this.session.serverUrl = loginData.serverUrl;
    this.session.openId = openId;
    this.session.accountId = loginData.accountId;

    return this.session;
  }

  /**
   * Searches for players by nickname across Free Fire servers.
   * @param keyword - Player nickname to search (minimum 3 characters).
   * @param obVersion - Optional OB override for this request only (e.g. 'OB55').
   * @returns Array of matching player results.
   */
  async searchAccount(keyword: string, obVersion?: ObVersionParam): Promise<SearchResult[]> {
    if (!keyword || keyword.length < 3) throw new Error('Search keyword must be at least 3 characters long.');
    if (!this.session.token) await this.loginWithRandomCredential(obVersion);

    const payload = { keyword: String(keyword) };
    const encryptedBody = await protoHandler.encode('SearchAccountByName.proto', 'SearchAccountByName.request', payload, true);
    const url = URLS.SEARCH(this.session.serverUrl!);

    try {
      const response = await axios.post(url, encryptedBody, {
        headers: {
          ...this._headers(obVersion),
          Authorization: `Bearer ${this.session.token}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        responseType: 'arraybuffer',
        timeout: 30000
      });
      const data = await protoHandler.decode('SearchAccountByName.proto', 'SearchAccountByName.response', response.data) as { infos?: SearchResult[] };
      return data.infos || [];
    } catch (error) {
      throw new Error(`Search Failed: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Retrieves detailed profile information for a player.
   * @param uid - Target player UID.
   * @param obVersion - Optional OB override for this request only (e.g. 'OB55').
   * @returns Structured player profile including basic info, clan, and pet data.
   */
  async getPlayerProfile(uid: number | string, obVersion?: ObVersionParam): Promise<PlayerProfile> {
    return this._requestProfile(uid, false, obVersion);
  }

  private async _requestProfile(uid: number | string, isRetry: boolean, obVersion?: ObVersionParam): Promise<PlayerProfile> {
    await this._checkSession(obVersion);

    const payload = { accountId: Number(uid), callSignSrc: 7, needGalleryInfo: true };
    const encryptedBody = await protoHandler.encode('PlayerPersonalShow.proto', 'request', payload, true);
    const url = URLS.PERSONAL_SHOW(this.session.serverUrl!);

    try {
      const response = await axios.post(url, encryptedBody, {
        headers: { ...this._headers(obVersion), Authorization: `Bearer ${this.session.token}` },
        responseType: 'arraybuffer',
        timeout: 30000
      });
      const decoded = await protoHandler.decode('PlayerPersonalShow.proto', 'response', response.data);
      return decoded as PlayerProfile;
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : 0;
      if (!isRetry && (status === 400 || status === 401)) {
        this.session.token = null;
        await this._checkSession(obVersion);
        return this._requestProfile(uid, true, obVersion);
      }
      throw new Error(`Get Profile Failed: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Fetches and processes a player's equipped items (outfit, weapons, skills, pet).
   * @param uid - Target player UID.
   * @param obVersion - Optional OB override for this request only.
   * @returns Normalized item details mapped from the internal items database.
   */
  async getPlayerItems(uid: number | string, obVersion?: ObVersionParam): Promise<ProcessedPlayerItems | null> {
    const profile = await this.getPlayerProfile(uid, obVersion);
    if (!profile) return null;
    return processPlayerItems(profile);
  }

  /**
   * Retrieves match statistics for a player.
   * @param uid - Target player UID.
   * @param mode - Game mode: 'br' (Battle Royale) or 'cs' (Clash Squad).
   * @param matchType - Match type: 'career', 'ranked', or 'normal'.
   * @param obVersion - Optional OB override for this request only (e.g. 'OB55').
   * @returns Structured stats object for solo, duo, and squad matches.
   */
  async getPlayerStats(uid: number | string, mode: 'br' | 'cs' = 'br', matchType: 'career' | 'ranked' | 'normal' = 'career', obVersion?: ObVersionParam): Promise<PlayerStats> {
    if (!this.session.token) await this.loginWithRandomCredential(obVersion);

    const modeLower = mode.toLowerCase();
    const typeUpper = matchType.toUpperCase();

    let matchMode = 0;
    let url = '';
    let protoFile = '';
    const payload: Record<string, number> = { accountid: Number(uid) };

    if (modeLower === 'br') {
      const types: Record<string, number> = { CAREER: 0, NORMAL: 1, RANKED: 2 };
      matchMode = types[typeUpper] !== undefined ? types[typeUpper] : 0;
      url = URLS.PLAYER_STATS(this.session.serverUrl!);
      protoFile = 'PlayerStats.proto';
      payload.matchmode = matchMode;
    } else {
      const types: Record<string, number> = { CAREER: 0, NORMAL: 1, RANKED: 6 };
      matchMode = types[typeUpper] !== undefined ? types[typeUpper] : 0;
      url = URLS.PLAYER_CS_STATS(this.session.serverUrl!);
      protoFile = 'PlayerCSStats.proto';
      payload.gamemode = 15;
      payload.matchmode = matchMode;
    }

    const encryptedBody = await protoHandler.encode(protoFile, 'request', payload, true);

    try {
      const response = await axios.post(url, encryptedBody, {
        headers: { ...this._headers(obVersion), Authorization: `Bearer ${this.session.token}` },
        responseType: 'arraybuffer',
        timeout: 30000
      });
      const decoded = await protoHandler.decode(protoFile, 'response', response.data);
      return decoded as PlayerStats;
    } catch (error) {
      throw new Error(`Get Stats Failed: ${getErrorMessage(error)}`);
    }
  }

  private async _checkSession(obVersion?: ObVersionParam): Promise<void> {
    if (!this.session.token || !this.session.serverUrl) {
      await this.loginWithRandomCredentialFromAll(obVersion);
    }
  }

  /**
   * Registers a new guest account in the specified region.
   * @param region - Target region code (e.g., 'IND').
   * @param nickname - Optional nickname; a random one is generated if omitted.
   * @param obVersion - Optional OB override for this request only (e.g. 'OB55').
   * @returns Registration result containing UID, password, and region.
   */
  async register(region: string, nickname: string | null = null, obVersion?: ObVersionParam): Promise<RegisterResult> {
    const password = this._generateRandomPassword();
    const passwordHash = crypto.createHash('sha256').update(password).digest('hex').toUpperCase();

    const uid = await this._guestRegister(passwordHash);
    if (!uid) throw new Error('Guest registration failed');

    const garenaData = await this._getGarenaTokenForRegister(uid, passwordHash);
    if (!garenaData?.access_token) throw new Error('Token grant failed after registration');

    const autoNickname = nickname || `senos${Math.floor(Math.random() * 9999) + 1}`;
    const registerData = await this._majorRegister(autoNickname, garenaData.access_token, garenaData.open_id, region, obVersion);

    if (!registerData.success) throw new Error(`Major registration failed: ${registerData.error || 'Unknown error'}`);

    return { uid, password, passwordHash, region, nickname: autoNickname };
  }

  private _generateRandomPassword(): string {
    return String(Math.floor(Math.random() * 9000000000) + 1000000000);
  }

  private async _guestRegister(passwordHash: string): Promise<string | undefined> {
    // OB56: guest registration moved to the v2 JSON endpoint with an
    // HMAC signature over the JSON body (old form endpoint returns 404).
    const body = JSON.stringify({
      client_id: Number(GARENA_CLIENT.CLIENT_ID),
      client_type: 2,
      source: 2,
      app_id: Number(GARENA_CLIENT.CLIENT_ID),
      password: passwordHash,
    });
    const signature = crypto.createHmac('sha256', GARENA_CLIENT.CLIENT_SECRET).update(body).digest('hex');

    try {
      const response = await axios.post<{ code: number; data?: GarenaGuestRegisterResponse }>(URLS.GUEST_REGISTER, body, {
        headers: {
          ...HEADERS.GARENA_AUTH,
          Authorization: `Signature ${signature}`,
          'Content-Type': 'application/json'
        },
        timeout: 30000
      });
      const uid = response.data?.data?.uid;
      return uid !== undefined ? String(uid) : undefined;
    } catch (error) {
      throw new Error(`Guest Register Failed: ${getErrorMessage(error)}`);
    }
  }

  private async _getGarenaTokenForRegister(uid: string, passwordHash: string): Promise<GarenaTokenResponse> {
    const params = new URLSearchParams();
    params.append('uid', uid);
    params.append('password', passwordHash);
    params.append('response_type', 'token');
    params.append('client_type', '2');
    params.append('client_secret', GARENA_CLIENT.CLIENT_SECRET);
    params.append('client_id', GARENA_CLIENT.CLIENT_ID);

    try {
      const response = await axios.post(URLS.GARENA_TOKEN, params, { headers: HEADERS.GARENA_AUTH, timeout: 30000 });
      return response.data;
    } catch (error) {
      throw new Error(`Token Grant Failed: ${getErrorMessage(error)}`);
    }
  }

  private _xorEncryptOpenId(openId: string): Buffer {
    const k = [0, 0, 0, 2, 0, 1, 7, 0, 0, 0, 0, 0, 2, 0, 1, 7, 0, 0, 0, 0, 0, 2, 0, 1, 7, 0, 0, 0, 0, 0, 2, 0];
    const bytes = Buffer.from(openId, 'utf8');
    const result = Buffer.alloc(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      result[i] = bytes[i] ^ k[i % k.length] ^ 48;
    }
    return result;
  }

  private _encodeVarint(n: number): Buffer {
    const result: number[] = [];
    while (n > 0x7f) {
      result.push((n & 0x7f) | 0x80);
      n >>= 7;
    }
    result.push(n);
    return Buffer.from(result);
  }

  private _encodeField(fieldNum: number, value: number | string | Buffer): Buffer {
    if (typeof value === 'number' && Number.isInteger(value)) {
      const tag = (fieldNum << 3) | 0;
      const varint = this._encodeVarint(value);
      return Buffer.concat([this._encodeVarint(tag), varint]);
    }
    if (typeof value === 'string') {
      const bytes = Buffer.from(value, 'utf8');
      const tag = (fieldNum << 3) | 2;
      return Buffer.concat([this._encodeVarint(tag), this._encodeVarint(bytes.length), bytes]);
    }
    if (Buffer.isBuffer(value)) {
      const tag = (fieldNum << 3) | 2;
      return Buffer.concat([this._encodeVarint(tag), this._encodeVarint(value.length), value]);
    }
    throw new Error('Unsupported protobuf field type');
  }

  private _manualProtobufEncode(data: Record<number, number | string | Buffer>): Buffer {
    const parts: Buffer[] = [];
    const entries = Object.entries(data).sort((a, b) => Number(a[0]) - Number(b[0]));
    for (const [fieldNum, value] of entries) {
      parts.push(this._encodeField(Number(fieldNum), value));
    }
    return Buffer.concat(parts);
  }

  private async _majorRegister(nickname: string, accessToken: string, openId: string, region: string, obVersion?: ObVersionParam): Promise<{ success: boolean; error?: string }> {
    const encryptedOpenId = this._xorEncryptOpenId(openId);
    const version = await fetchVersionInfo(parseObArg(obVersion) || this.obVersion);
    // Field 15 is a language code, not the region: the account region is
    // assigned by the server. Fields 20-22 (client version, flag, client
    // detail blob) are required since OB56; without them the endpoint
    // answers 400 BR_AUTH_REGISTER_DATA_INVALID.
    const langByRegion: Record<string, string> = {
      IND: 'hi', SG: 'en', US: 'en', NA: 'en', BR: 'pt', RU: 'ru', CIS: 'ru',
      TH: 'th', VN: 'vi', TW: 'zh', ME: 'ar', BD: 'bn', ID: 'id', PK: 'ur',
    };
    const payload: Record<number, number | string | Buffer> = {
      1: nickname,
      2: accessToken,
      3: openId,
      5: 102000007,
      6: 4,
      7: 1,
      13: 1,
      14: encryptedOpenId,
      15: langByRegion[region.toUpperCase()] || 'en',
      16: 2,
      20: version.clientVersion,
      21: 1,
      22: crypto.randomBytes(673)
    };

    const protoBytes = this._manualProtobufEncode(payload);
    const { encrypt } = await import('./crypto');
    const encryptedBody = encrypt(protoBytes);
    const registerUrl = version.majorLoginUrl.replace(/\/MajorLogin$/, '/MajorRegister');
    const headers = getCommonHeaders(version.releaseVersion);

    try {
      const response = await axios.post(registerUrl, encryptedBody, {
        headers: {
          ...headers,
          Authorization: 'Bearer',
          Accept: '*/*',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        responseType: 'arraybuffer',
        validateStatus: () => true,
        timeout: 30000
      });

      if (response.status === 200) return { success: true };

      let errorDetail = `HTTP ${response.status}`;
      try {
        if (Buffer.isBuffer(response.data)) {
          const text = response.data.toString('utf8').replace(/[^\x20-\x7e]/g, '').trim();
          if (text) errorDetail += ` | ${text.substring(0, 100)}`;
        }
      } catch {
        // ignore
      }
      return { success: false, error: errorDetail };
    } catch (error) {
      return { success: false, error: `Request failed: ${getErrorMessage(error)}` };
    }
  }

  private _manualProtobufDecode(buffer: Buffer): Record<number, number | string> {
    const result: Record<number, number | string> = {};
    let offset = 0;

    while (offset < buffer.length) {
      let tag = 0;
      let shift = 0;
      while (true) {
        const byte = buffer[offset++];
        tag |= (byte & 0x7f) << shift;
        shift += 7;
        if ((byte & 0x80) === 0) break;
      }

      const fieldNum = tag >> 3;
      const wireType = tag & 0x07;

      if (wireType === 0) {
        let value = 0;
        shift = 0;
        while (true) {
          const byte = buffer[offset++];
          value |= (byte & 0x7f) << shift;
          shift += 7;
          if ((byte & 0x80) === 0) break;
        }
        result[fieldNum] = value;
      } else if (wireType === 2) {
        let length = 0;
        shift = 0;
        while (true) {
          const byte = buffer[offset++];
          length |= (byte & 0x7f) << shift;
          shift += 7;
          if ((byte & 0x80) === 0) break;
        }
        result[fieldNum] = buffer.slice(offset, offset + length).toString('utf8');
        offset += length;
      }
    }

    return result;
  }
}

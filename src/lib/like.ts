import axios from 'axios';

import { getCommonHeaders, normalizeObVersion } from './constants';
import { performMajorLogin, getGarenaAccessToken, BannedAccountError } from './major-login';
import { CredentialManager } from './credential-manager';
import type { LikeResult, LikeAPIOptions } from '@/types';
import { getErrorMessage } from '@/types';

type ObVersionParam = string | number | { obVersion?: string | number | null } | null | undefined;

function parseObArg(arg: ObVersionParam): string | null {
  if (arg === undefined || arg === null) return null;
  if (typeof arg === 'object') return normalizeObVersion((arg as { obVersion?: string | number | null }).obVersion);
  return normalizeObVersion(arg as string | number);
}

/**
 * API client for sending profile likes to a target Free Fire player.
 * Manages guest credential pools per region and rotates through them.
 */
export class LikeAPI {
  private credentialManagers: Record<string, CredentialManager> = {};
  public obVersion: string | null = null;

  /**
   * @param options - Optional instance OB override. Example: `new LikeAPI({ obVersion: 'OB55' })` or `new LikeAPI('OB55')`.
   */
  constructor(options?: LikeAPIOptions | string | null) {
    if (typeof options === 'string') {
      this.obVersion = normalizeObVersion(options);
    } else if (options && typeof options === 'object') {
      this.obVersion = normalizeObVersion(options.obVersion);
    }
  }

  /**
   * Set instance-level OB override (e.g. `like.setObVersion('OB55')`).
   * Pass `null` to clear and fall back to settings.yaml / env.
   */
  setObVersion(version: string | number | null): void {
    this.obVersion = normalizeObVersion(version);
  }

  /** Get effective OB version (instance override > env > settings.yaml default). */
  getObVersion(): string {
    return getCommonHeaders(null, this.obVersion)['ReleaseVersion'];
  }

  private _headers(requestOb?: ObVersionParam): Record<string, string> {
    return getCommonHeaders(parseObArg(requestOb), this.obVersion);
  }

  private _getCredentialManager(region: string): CredentialManager {
    if (!this.credentialManagers[region]) {
      this.credentialManagers[region] = new CredentialManager(region);
    }
    return this.credentialManagers[region];
  }

  private _getBaseUrl(region: string): string {
    const regionUpper = region.toUpperCase();
    if (regionUpper === 'IND') return 'https://client.ind.freefiremobile.com';
    if (['BR', 'US', 'SAC', 'NA'].includes(regionUpper)) return 'https://client.us.freefiremobile.com';
    return 'https://clientbp.ggblueshark.com';
  }

  private async _login(uid: string, password: string, region: string, obVersion?: ObVersionParam): Promise<{ jwt: string; serverUrl: string; accountId: string } | null> {
    try {
      const { accessToken, openId } = await getGarenaAccessToken(uid, password);
      const loginData = await performMajorLogin({
        accessToken,
        openId,
        region,
        obVersionOverride: parseObArg(obVersion) || this.obVersion,
      });
      return { jwt: loginData.token, serverUrl: loginData.serverUrl, accountId: loginData.accountId };
    } catch (error) {
      if (error instanceof BannedAccountError) {
        console.log(`[LikeAPI] Guest ${uid} banned (${error.reason})`);
      } else {
        console.log(`[LikeAPI] Login error: ${getErrorMessage(error)}`);
      }
      return null;
    }
  }

  private _createLikePayload(targetUid: string, region: string): Buffer {
    const fields: Buffer[] = [];

    const targetBytes = Buffer.from(targetUid, 'utf8');
    fields.push(Buffer.concat([Buffer.from([0x0a, targetBytes.length]), targetBytes]));

    const regionBytes = Buffer.from(region, 'utf8');
    fields.push(Buffer.concat([Buffer.from([0x12, regionBytes.length]), regionBytes]));

    const payload = Buffer.concat(fields);
    const { encrypt } = require('./crypto');
    return encrypt(payload);
  }

  private async _sendLikeWithGuest(guest: { uid: string; password: string }, targetUid: string, region: string, obVersion?: ObVersionParam): Promise<{ success: boolean; error?: string }> {
    try {
      const auth = await this._login(guest.uid, guest.password, region, obVersion);
      if (!auth) return { success: false, error: 'Login failed' };

      const serverUrl = auth.serverUrl || this._getBaseUrl(region);
      const payload = this._createLikePayload(targetUid, region);
      const base = this._headers(obVersion);
      const headers = {
        'User-Agent': base['User-Agent'],
        Connection: base['Connection'],
        'Accept-Encoding': base['Accept-Encoding'],
        'Content-Type': 'application/octet-stream',
        Expect: base['Expect'],
        Authorization: `Bearer ${auth.jwt}`,
        'X-Unity-Version': base['X-Unity-Version'],
        'X-GA': base['X-GA'],
        ReleaseVersion: base['ReleaseVersion'],
        'X-GA-SV': base['X-GA-SV']
      };

      const response = await axios.post(`${serverUrl}/LikeProfile`, payload, {
        headers,
        timeout: 30000,
        responseType: 'arraybuffer'
      });

      if (response.status === 200) return { success: true };
      return { success: false, error: `HTTP ${response.status}` };
    } catch (error) {
      return { success: false, error: getErrorMessage(error) };
    }
  }

  /**
   * Sends likes to a target player using available guest accounts.
   * @param targetUid - UID of the player to receive likes.
   * @param region - Region code (e.g., 'IND', 'BR').
   * @param likeCount - Number of likes to send (default 100, max 100 per day). May also be an options object `{ likeCount, obVersion }`.
   * @param obVersion - Optional OB override for this request only (e.g. 'OB55'). When `likeCount` is an object, use its `obVersion` instead.
   * @returns Summary of the like operation including success and failure counts.
   */
  async sendLikes(targetUid: string, region: string, likeCount: number | { likeCount?: number; obVersion?: string | number | null } = 100, obVersion?: ObVersionParam): Promise<LikeResult> {
    let count = 100;
    let effectiveOb: ObVersionParam = obVersion;
    if (typeof likeCount === 'object' && likeCount !== null) {
      count = likeCount.likeCount ?? 100;
      if (likeCount.obVersion !== undefined) effectiveOb = likeCount.obVersion;
    } else if (typeof likeCount === 'number') {
      count = likeCount;
    }
    const cm = this._getCredentialManager(region);
    const availableCount = cm.getAvailableCount(targetUid);
    console.log(`[LikeAPI] Available guests for ${targetUid}: ${availableCount}/${cm.getPoolSize()}`);

    const maxDaily = 100;
    const requestedLikes = Math.min(count, maxDaily);
    const plannedLikes = Math.min(requestedLikes, availableCount);

    if (plannedLikes === 0) {
      return {
        success: false,
        message: 'No available guests left for this target. All guests have been used.',
        successCount: 0,
        failedCount: 0,
        remainingGuests: 0
      };
    }

    console.log(`[LikeAPI] Planning to send ${plannedLikes} likes to ${targetUid} using ${region} guests`);
    // Many pooled guests are banned, so walk the whole available pool
    // until the requested number of likes actually lands.
    const guests = cm.getAvailableForTarget(targetUid);

    let successCount = 0;
    let failedCount = 0;

    for (let i = 0; i < guests.length && successCount < plannedLikes; i++) {
      const guest = guests[i];
      process.stdout.write(`[LikeAPI] Progress: ${i + 1}/${guests.length} (${successCount}✓ ${failedCount}✗)\r`);

      const result = await this._sendLikeWithGuest(guest, targetUid, region, effectiveOb);
      if (result.success) {
        successCount++;
        cm.markUsed(targetUid, guest.uid);
      } else {
        failedCount++;
        console.log(`\n[LikeAPI] Guest ${guest.uid} failed: ${result.error}`);
      }

      if (successCount < plannedLikes && i < guests.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }

    console.log(`\n[LikeAPI] Completed: ${successCount}/${guests.length} likes sent successfully`);

    return {
      success: successCount > 0,
      successCount,
      failedCount,
      remainingGuests: cm.getAvailableCount(targetUid),
      message: `Sent ${successCount} likes to ${targetUid}. ${cm.getAvailableCount(targetUid)} guests remaining.`
    };
  }
}

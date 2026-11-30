// -----------------------------------------------------------------------------
// Local client of the TerraMaster TOS 6/7 web API (`http://<nas>:8181/v2/...`).
//
// Session-cookie client, same protocol as the TOS web interface (see
// ./crypto.js): read endpoints are plain GETs, the login and the hardware
// settings are encrypted POSTs. The NAS answers on the home network only: no
// cloud, no TerraMaster account.
//
// `fetch` is injectable so the tests never touch the network.
// -----------------------------------------------------------------------------

import { deriveKey, encryptBody, rsaEncrypt, securityCode } from './crypto.js';

export const DEFAULT_PORT = 8181;
const DEFAULT_TIMEOUT_MS = 20_000;

// code_num values meaning "your session is gone". Once a CSRF token is sent,
// TOS answers HTTP 200 with one of these instead of a 403.
const REAUTH_CODES = new Set([14, 27, 28, 41, 97, 117]);

// The account is valid but lacks the rights (a non-administrator changing the
// fan mode): logging in again as the same user cannot fix it.
const PERMISSION_DENIED = 90;

export class TosError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TosError';
  }
}

/** Credentials refused, or the session could not be re-established. */
export class TosAuthError extends TosError {
  constructor(message) {
    super(message);
    this.name = 'TosAuthError';
  }
}

/** The account is valid but not allowed to do this (not an administrator). */
export class TosPermissionError extends TosError {
  constructor(message) {
    super(message);
    this.name = 'TosPermissionError';
  }
}

export class TosClient {
  /**
   * @param {object} options
   * @param {string} options.host - IP address or host name of the NAS.
   * @param {number} [options.port] - Port of the TOS web interface (8181).
   * @param {string} options.username - TOS account.
   * @param {string} options.password - Its password (never logged).
   * @param {Function} [options.fetch] - fetch implementation (tests).
   * @param {number} [options.timeoutMs] - Per-request timeout.
   */
  constructor({ host, port = DEFAULT_PORT, username, password, fetch, timeoutMs }) {
    this.host = host;
    this.port = port;
    this.username = username;
    this.password = password;
    this.fetch = fetch ?? globalThis.fetch;
    this.timeoutMs = timeoutMs ?? DEFAULT_TIMEOUT_MS;
    // Rolling crypto material, refreshed from every response.
    this.pem = null;
    this.serverDate = null;
    this.cookies = new Map();
    // POSTs are serialized: the envelope depends on the last Date seen.
    this.postQueue = Promise.resolve();
    this.loginPromise = null;
  }

  get baseUrl() {
    // Bracket a bare IPv6 address so it can carry a port.
    const host =
      this.host.includes(':') && !this.host.startsWith('[') ? `[${this.host}]` : this.host;
    return `http://${host}:${this.port}`;
  }

  // Harvest the PEM, the Date and the cookies (CSRF token, session) every
  // response carries.
  absorb(response) {
    const token = response.headers.get('x-rsa-token');
    if (token) {
      this.pem = Buffer.from(token, 'base64').toString('utf8');
    }
    const date = response.headers.get('date');
    if (date) {
      this.serverDate = date;
    }
    const setCookies =
      typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    for (const line of setCookies) {
      const [pair] = line.split(';');
      const separator = pair.indexOf('=');
      if (separator > 0) {
        this.cookies.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
      }
    }
  }

  async request(method, path, { body, headers = {} } = {}) {
    const url = `${this.baseUrl}${path.startsWith('/v2') ? path : `/v2${path}`}`;
    const allHeaders = { Referer: `${this.baseUrl}/tos/`, ...headers };
    // The frontend sends the CSRF token on EVERY request, GETs included:
    // without it TOS answers 403 even with a valid session cookie.
    const csrf = this.cookies.get('X-Csrf-Token');
    if (csrf) {
      allHeaders['X-Csrf-Token'] = csrf;
    }
    if (this.cookies.size > 0) {
      allHeaders.Cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    }
    let response;
    try {
      response = await this.fetch(url, {
        method,
        headers: allHeaders,
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new TosError(`${path}: NAS unreachable (${err.cause?.code ?? err.message})`);
    }
    this.absorb(response);
    const text = await response.text();
    if (!text) {
      return { status: response.status, data: {} };
    }
    try {
      return { status: response.status, data: JSON.parse(text) };
    } catch {
      throw new TosError(`${path}: unexpected answer (HTTP ${response.status}), is this TOS 6/7?`);
    }
  }

  static needsReauth(status, data) {
    return status === 403 || REAUTH_CODES.has(data?.code_num);
  }

  // TOS reports most failures as HTTP 200 with `code: false`.
  static raiseForEnvelope(path, data) {
    if (data === null || typeof data !== 'object' || data.code !== false) {
      return;
    }
    const message = data.code_msg || data.msg || 'unknown error';
    if (data.code_num === PERMISSION_DENIED) {
      throw new TosPermissionError(`${path}: ${message}`);
    }
    throw new TosError(`${path}: ${message} (code_num=${data.code_num})`);
  }

  /** Prime the PEM / CSRF / Date triple: any endpoint hands them out. */
  async bootstrap() {
    await this.request('GET', '/v2/login/state');
    if (!this.pem || !this.serverDate) {
      throw new TosError('The NAS did not answer like TOS 6/7 (no X-Rsa-Token header)');
    }
  }

  /** Open a session. Concurrent callers share the same login. */
  login() {
    this.loginPromise ??= this.doLogin().finally(() => {
      this.loginPromise = null;
    });
    return this.loginPromise;
  }

  async doLogin() {
    this.cookies.clear();
    await this.bootstrap();
    const payload = { username: this.username, password: rsaEncrypt(this.pem, this.password) };
    const data = await this.encryptedPost('/v2/login', payload);
    if (data.code !== true) {
      throw new TosAuthError(`Login refused by the NAS (code_num=${data.code_num})`);
    }
    return data;
  }

  async encryptedPost(path, payload) {
    if (!this.pem || !this.serverDate) {
      await this.bootstrap();
    }
    // The salt and X-Security-Code MUST derive from the same Date string, or
    // the NAS cannot rebuild the key.
    const date = this.serverDate;
    const body = JSON.stringify({
      enc: encryptBody(JSON.stringify(payload), deriveKey(this.pem, date)),
    });
    const { status, data } = await this.request('POST', path, {
      body,
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        'X-Security-Code': securityCode(date),
      },
    });
    if (path !== '/v2/login' && TosClient.needsReauth(status, data)) {
      throw new TosAuthError(`${path}: not authenticated`);
    }
    return data;
  }

  /** GET a read endpoint, logging in again once if the session lapsed. */
  async get(path, retry = true) {
    const { status, data } = await this.request('GET', path);
    if (TosClient.needsReauth(status, data)) {
      if (!retry) {
        throw new TosAuthError(`${path}: not authenticated`);
      }
      await this.login();
      return this.get(path, false);
    }
    TosClient.raiseForEnvelope(path, data);
    return data;
  }

  /** Encrypted POST, serialized, logging in again once if the session lapsed. */
  post(path, payload) {
    const run = async () => {
      try {
        const data = await this.encryptedPost(path, payload);
        TosClient.raiseForEnvelope(path, data);
        return data;
      } catch (err) {
        if (!(err instanceof TosAuthError)) {
          throw err;
        }
        await this.login();
        const data = await this.encryptedPost(path, payload);
        TosClient.raiseForEnvelope(path, data);
        return data;
      }
    };
    const result = this.postQueue.then(run, run);
    this.postQueue = result.catch(() => {});
    return result;
  }

  // ---- endpoints -----------------------------------------------------------

  hardware() {
    return this.get('/hardware/');
  }

  /** Read-modify-write: TOS expects the WHOLE hardware object back. */
  setHardware(hardware) {
    return this.post('/hardware/set', hardware);
  }

  temperature() {
    return this.get('/resource/temperature');
  }

  diskStatus() {
    return this.get('/disk/GetDiskStatus');
  }

  diskList() {
    return this.get('/disk/GetDiskListData');
  }

  overview() {
    return this.get('/disk/GetOverview');
  }

  volumes() {
    return this.get('/storage/list/volume');
  }

  processor() {
    return this.get('/systemStatus/NasProcessorInfo');
  }

  cpu() {
    return this.get('/systemStatus/CPUMonitor');
  }

  memory() {
    return this.get('/systemStatus/MemoryMonitor');
  }

  network() {
    return this.get('/networkSet/GetInterfaceList');
  }

  system() {
    return this.get('/system/board/system');
  }
}

// -----------------------------------------------------------------------------
// Request-envelope crypto of the TerraMaster TOS 6/7 web API.
//
// TOS has no public API: this mirrors what its own web frontend does, as
// reverse-engineered by the Home Assistant "TerraMaster NAS" integration
// (docs/TOS_API.md of r0-prod/terramaster-hass). There is no key exchange:
// every TOS response, even an unauthenticated 403, carries what the client
// needs to derive the key itself:
//
//   X-Rsa-Token   base64 of the RSA public key PEM (PKCS#1, 2048-bit)
//   X-Csrf-Token  a cookie, echoed back as a header on every request
//   Date          drives both the AES key salt and X-Security-Code
//
// Only the requests carrying a body are encrypted; GETs go out in the clear and
// every response is plaintext JSON.
// -----------------------------------------------------------------------------

import { createCipheriv, createDecipheriv, createHash, createPublicKey } from 'node:crypto';
import { constants, publicEncrypt, randomBytes } from 'node:crypto';

const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/**
 * Reproduce the frontend salt: the UTC hour of the server `Date` is spliced
 * into the PEM text at index `hour`, then the 10-minute bucket into the RESULT
 * at index `bucket`.
 * @param {string} pem - RSA public key PEM, as decoded from X-Rsa-Token.
 * @param {string} serverDate - The raw HTTP `Date` header of the server.
 */
export function salt(pem, serverDate) {
  const when = new Date(serverDate);
  if (Number.isNaN(when.getTime())) {
    throw new Error(`Invalid server date: ${serverDate}`);
  }
  const hour = when.getUTCHours();
  const bucket = 10 * Math.floor(when.getUTCMinutes() / 10);
  const once = pem.slice(0, hour) + String(hour) + pem.slice(hour);
  return once.slice(0, bucket) + String(bucket) + once.slice(bucket);
}

/**
 * AES-256 key: the lowercase hex MD5 of the salt, taken as its 32 ASCII bytes.
 * The frontend hashes with js-md5 (a hex string) and hands that string to the
 * cipher, which is why a 32-character digest makes a valid 256-bit key.
 */
export function deriveKey(pem, serverDate) {
  return Buffer.from(createHash('md5').update(salt(pem, serverDate)).digest('hex'), 'utf8');
}

/** AES-256-GCM, serialized as the hex of `iv || ciphertext || tag`. */
export function encryptBody(plaintext, key, iv = randomBytes(IV_LENGTH)) {
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const sealed = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, sealed, cipher.getAuthTag()]).toString('hex');
}

/** Inverse of encryptBody (used by the tests, never by the client). */
export function decryptBody(payload, key) {
  const raw = Buffer.from(payload, 'hex');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV_LENGTH));
  decipher.setAuthTag(raw.subarray(raw.length - TAG_LENGTH));
  return Buffer.concat([
    decipher.update(raw.subarray(IV_LENGTH, raw.length - TAG_LENGTH)),
    decipher.final(),
  ]).toString('utf8');
}

/** `X-Security-Code`: base64 of the raw `Date` header string. */
export function securityCode(serverDate) {
  return Buffer.from(serverDate, 'utf8').toString('base64');
}

/**
 * RSA-encrypt the login password the way JSEncrypt.encryptLong does for a
 * short input: one PKCS#1 v1.5 block, base64 on the wire.
 */
export function rsaEncrypt(pem, text) {
  const key = createPublicKey(pem);
  const blockBytes = key.asymmetricKeyDetails.modulusLength / 8 - 11;
  const data = Buffer.from(text, 'utf8');
  if (data.length > blockBytes) {
    throw new Error(`The password is longer than ${blockBytes} bytes`);
  }
  return publicEncrypt({ key, padding: constants.RSA_PKCS1_PADDING }, data).toString('base64');
}

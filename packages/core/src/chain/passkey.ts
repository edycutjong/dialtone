/** Passkeys, in the browser: made and used by the device, never seen by this code. */
import type { Passkey } from "./keys.ts";
import * as sc from "./scval.ts";

const TIMEOUT_MS = 60_000;
/** What comes before the point in a P-256 public key as the browser gives it. */
const SPKI_PREFIX_LENGTH = 26;
const ES256 = -7;
const RS256 = -257;

/** A passkey the guardian made before. Only the public half is known here. */
export class DevicePasskey implements Passkey {
  readonly keyData: Uint8Array;
  constructor(keyData: Uint8Array) {
    this.keyData = keyData;
  }

  async sign(digest: Uint8Array): Promise<Uint8Array> {
    const credential = (await navigator.credentials.get({
      publicKey: {
        challenge: Uint8Array.from(digest),
        allowCredentials: [{ type: "public-key", id: Uint8Array.from(this.keyData.subarray(65)) }],
        userVerification: "required",
        timeout: TIMEOUT_MS,
      },
    })) as PublicKeyCredential | null;
    if (!credential) throw new Error("The device returned no passkey");
    const { authenticatorData, clientDataJSON, signature } = credential.response as AuthenticatorAssertionResponse;
    return encodeAssertion({
      authenticatorData: new Uint8Array(authenticatorData),
      clientData: new Uint8Array(clientDataJSON),
      signature: new Uint8Array(signature),
    });
  }
}

/** Asks the device for a new passkey, tied to this website. */
export async function createPasskey(name: string): Promise<DevicePasskey> {
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "Dialtone" },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name, displayName: name },
      // Stellar checks P-256. The second is what Windows Hello may insist on, and is turned down below.
      pubKeyCredParams: [ES256, RS256].map((alg) => ({ type: "public-key", alg })),
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
      timeout: TIMEOUT_MS,
    },
  })) as PublicKeyCredential | null;
  const spki = (credential?.response as AuthenticatorAttestationResponse | undefined)?.getPublicKey();
  if (!credential || !spki) throw new Error("The device did not make a passkey");
  const point = new Uint8Array(spki).subarray(SPKI_PREFIX_LENGTH);
  if (point.length !== 65 || point[0] !== 4) throw new Error("The device made a different kind of key");
  return new DevicePasskey(Uint8Array.from([...point, ...new Uint8Array(credential.rawId)]));
}

/** A passkey's answer, in the form OpenZeppelin's WebAuthn verifier reads. */
export function encodeAssertion(answer: {
  authenticatorData: Uint8Array;
  clientData: Uint8Array;
  /** As the browser gives it: DER. */
  signature: Uint8Array;
}): Uint8Array {
  return sc
    .struct({
      authenticator_data: sc.bytes(answer.authenticatorData),
      client_data: sc.bytes(answer.clientData),
      signature: sc.bytes(compactSignature(answer.signature)),
    })
    .toXdr();
}

const ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

/** Turns a DER signature into 64 bytes, with the lower of the two valid `s`, which is the one Stellar takes. */
export function compactSignature(der: Uint8Array): Uint8Array {
  const integerAt = (at: number): { value: bigint; end: number } => {
    const end = at + 2 + (der[at + 1] ?? 0);
    if (der[at] !== 0x02 || end > der.length) throw new Error("Not an ECDSA signature");
    return { value: der.subarray(at + 2, end).reduce((sum, byte) => (sum << 8n) | BigInt(byte), 0n), end };
  };
  if (der[0] !== 0x30) throw new Error("Not an ECDSA signature");
  const r = integerAt(2);
  const s = integerAt(r.end);
  const low = s.value > ORDER / 2n ? ORDER - s.value : s.value;
  const hex = [r.value, low].map((value) => value.toString(16).padStart(64, "0")).join("");
  return Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));
}

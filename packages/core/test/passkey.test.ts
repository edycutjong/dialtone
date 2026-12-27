import assert from "node:assert/strict";
import { createSign, generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";
import { Keypair, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  type AccountKey,
  type Chain,
  compactSignature,
  encodeAssertion,
  Line,
  nameOfKey,
  OPENZEPPELIN,
  sc,
  signerOf,
} from "../src/chain/index.ts";

const ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const message = Buffer.from("pay Mama");
const sign = () => createSign("sha256").update(message).sign(privateKey);

test("a passkey signature keeps its meaning and gets the lower s", () => {
  let turned = 0;
  // About half of all signatures have the higher s, and a few have a short r or s.
  for (let i = 0; i < 300; i++) {
    const der = sign();
    const compact = compactSignature(der);
    assert.equal(compact.length, 64);
    assert.ok(verify("sha256", message, { key: publicKey, dsaEncoding: "ieee-p1363" }, compact));
    const s = BigInt(`0x${Buffer.from(compact.subarray(32)).toString("hex")}`);
    assert.ok(s <= ORDER / 2n);
    if (!der.includes(Buffer.from(compact.subarray(33)))) turned++;
  }
  assert.ok(turned > 0, "at least one had to be turned");
});

test("anything else is not a signature", () => {
  for (const bytes of [[], [0x30, 0], [0x31, 6, 2, 1, 1, 2, 1, 1], [0x30, 6, 2, 9, 1, 2, 1, 1]]) {
    assert.throws(() => compactSignature(Uint8Array.from(bytes)), /Not an ECDSA signature/);
  }
});

test("an assertion is packed the way the verifier contract reads it", () => {
  const authenticatorData = Uint8Array.of(1, 2);
  const clientData = Uint8Array.of(3);
  const packed = encodeAssertion({ authenticatorData, clientData, signature: sign() });
  const read = scValToNative(xdr.ScVal.fromXdr(packed)) as Record<string, Uint8Array>;
  assert.deepEqual(Object.keys(read), ["authenticator_data", "client_data", "signature"]);
  assert.deepEqual([...read.authenticator_data!, ...read.client_data!], [1, 2, 3]);
  assert.equal(read.signature!.length, 64);
});

test("the account knows a passkey by its public key and credential, under the WebAuthn verifier", () => {
  const keyData = Uint8Array.from([4, ...new Uint8Array(64).fill(7), 9, 9]);
  const [kind, verifier, stored] = scValToNative(signerOf({ keyData, sign: async () => keyData }));
  assert.deepEqual([kind, verifier], ["External", OPENZEPPELIN.webauthnVerifier]);
  assert.deepEqual([...stored], [...keyData]);
  assert.equal(nameOfKey(keyData), `04${"07".repeat(64)}`, "the credential id is not part of the name");
});

test("a device that only has the address learns from the account which passkey to ask for", async () => {
  const passkey = { keyData: Uint8Array.from([4, ...new Uint8Array(64).fill(7), 9, 9]), sign: async () => new Uint8Array() };
  const { ed25519Verifier: any } = OPENZEPPELIN;
  const askedOf = (...owners: AccountKey[]) => {
    const chain = { read: async () => sc.struct({ signers: sc.vec(...owners.map(signerOf)) }) } as unknown as Chain;
    return new Line(chain, { registry: any, cooloff: any, token: any }, any).guardianPasskey();
  };
  assert.deepEqual([...(await askedOf(passkey))!], [...passkey.keyData]);
  assert.equal(await askedOf(Keypair.random()), undefined, "a key in a browser is not a passkey");
  assert.equal(await askedOf(Keypair.random(), passkey), undefined, "half way through the switch, both have to sign");

  const old = Keypair.random();
  const chain = (...owners: AccountKey[]) => ({ read: async () => sc.struct({ signers: sc.vec(...owners.map(signerOf)) }) }) as unknown as Chain;
  const among = (...owners: AccountKey[]) => new Line(chain(...owners), { registry: any, cooloff: any, token: any }, any).ownersAmong([old, passkey]);
  assert.deepEqual(await among(old), [old], "the passkey never got there");
  assert.deepEqual(await among(old, passkey), [old, passkey], "both are on the account");
  assert.deepEqual(await among(passkey), [passkey], "the old key is gone");
});

test("a line without keys can look, and cannot sign for the phone", () => {
  const { ed25519Verifier: any } = OPENZEPPELIN;
  const line = new Line({} as Chain, { registry: any, cooloff: any, token: any }, any);
  assert.throws(() => line.asPhone("pay"), /not here/);
  assert.deepEqual(line.asOwner.keys, []);
});

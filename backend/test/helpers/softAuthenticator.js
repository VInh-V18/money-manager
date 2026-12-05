/**
 * Authenticator WebAuthn bang phan mem (khoa P-256, attestation "none") de test luong
 * passkey that su - chu ky, challenge, origin, counter - ma khong can trinh duyet.
 */
import crypto from "node:crypto";

/** Ma hoa dau muc CBOR (loai + do dai) - du dung cho attestation "none" */
const head = (major, n) => {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  const b = Buffer.alloc(3);
  b[0] = (major << 5) | 25;
  b.writeUInt16BE(n, 1);
  return b;
};

/** CBOR toi thieu: so nguyen, byte, chuoi, Map */
export const cbor = (value) => {
  if (Number.isInteger(value)) return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), Buffer.from(value)]);
  if (typeof value === "string") {
    const b = Buffer.from(value, "utf8");
    return Buffer.concat([head(3, b.length), b]);
  }
  if (value instanceof Map) {
    const parts = [head(5, value.size)];
    for (const [k, v] of value) parts.push(cbor(k), cbor(v));
    return Buffer.concat(parts);
  }
  throw new Error(`CBOR không hỗ trợ: ${typeof value}`);
};

/** Buffer -> base64url (dinh dang WebAuthn dung) */
const b64url = (buf) => Buffer.from(buf).toString("base64url");

/** Tao 1 "thiet bi" passkey ao: dang ky (tao khoa) va dang nhap (ky challenge) giong trinh duyet that */
export const createSoftAuthenticator = ({ rpId = "localhost", origin = "http://localhost:5173" } = {}) => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const credentialId = crypto.randomBytes(32);
  const rpIdHash = crypto.createHash("sha256").update(rpId).digest();
  let signCount = 0;

  // clientDataJSON trinh duyet gui kem: loai thao tac, challenge, origin
  const clientData = (type, challenge, originOverride) =>
    Buffer.from(JSON.stringify({ type, challenge, origin: originOverride || origin, crossOrigin: false }));

  return {
    credentialId: b64url(credentialId),
    register(options, { userVerified = true, originOverride } = {}) {
      const coseKey = new Map([
        [1, 2], // kty: EC2
        [3, -7], // alg: ES256
        [-1, 1], // crv: P-256
        [-2, Buffer.from(jwk.x, "base64url")],
        [-3, Buffer.from(jwk.y, "base64url")],
      ]);
      const flags = 0x01 | (userVerified ? 0x04 : 0) | 0x40; // UP | UV | AT
      const credLen = Buffer.alloc(2);
      credLen.writeUInt16BE(credentialId.length);
      const authData = Buffer.concat([rpIdHash, Buffer.from([flags]), Buffer.alloc(4), Buffer.alloc(16), credLen, credentialId, cbor(coseKey)]);
      const attestationObject = cbor(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
      return {
        id: b64url(credentialId),
        rawId: b64url(credentialId),
        type: "public-key",
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64url(clientData("webauthn.create", options.challenge, originOverride)),
          attestationObject: b64url(attestationObject),
          transports: ["internal"],
        },
      };
    },
    authenticate(options, { userVerified = true, originOverride, counter } = {}) {
      signCount = counter ?? signCount + 1;
      const flags = 0x01 | (userVerified ? 0x04 : 0);
      const count = Buffer.alloc(4);
      count.writeUInt32BE(signCount);
      const authData = Buffer.concat([rpIdHash, Buffer.from([flags]), count]);
      const cd = clientData("webauthn.get", options.challenge, originOverride);
      const signature = crypto.sign("sha256", Buffer.concat([authData, crypto.createHash("sha256").update(cd).digest()]), privateKey);
      return {
        id: b64url(credentialId),
        rawId: b64url(credentialId),
        type: "public-key",
        clientExtensionResults: {},
        response: { clientDataJSON: b64url(cd), authenticatorData: b64url(authData), signature: b64url(signature) },
      };
    },
  };
};

/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): Passkey trong app Android (WebView).
 */

import { describe, it, expect, afterEach } from "vitest";
import env from "../../src/config/env.js";
import { androidOriginFromFingerprint, relyingParty } from "../../src/services/passkeyService.js";

const saved = { WEBAUTHN_ORIGINS: env.WEBAUTHN_ORIGINS, WEBAUTHN_RP_ID: env.WEBAUTHN_RP_ID, ANDROID_CERT_SHA256: env.ANDROID_CERT_SHA256 };
afterEach(() => Object.assign(env, saved));

const FP = "14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5";

describe("Passkey trong app Android (WebView)", () => {
  it("vân tay SHA-256 -> origin android:apk-key-hash (base64url, không padding)", () => {
    expect(androidOriginFromFingerprint(FP)).toBe(`android:apk-key-hash:${Buffer.from(FP.replace(/:/g, ""), "hex").toString("base64url")}`);
    expect(androidOriginFromFingerprint(FP)).not.toMatch(/[=+/]/);
    expect(androidOriginFromFingerprint("AB:CD")).toBeNull();
  });

  it("thêm origin của app vào danh sách được phép; RP ID vẫn lấy từ origin web", () => {
    env.WEBAUTHN_RP_ID = "";
    env.WEBAUTHN_ORIGINS = "https://money.example.vn, https://localhost";
    env.ANDROID_CERT_SHA256 = `${FP},sai`;
    const rp = relyingParty();
    expect(rp.rpID).toBe("money.example.vn");
    expect(rp.origins).toEqual(["https://money.example.vn", "https://localhost", androidOriginFromFingerprint(FP)]);
  });
});

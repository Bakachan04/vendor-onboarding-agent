// npm run ai:smoke — one real call through the AI client, to prove the key and model work (SPEC.md §13: run
// with and without the AI key). No fixture *needs* the AI rung, so fixtures:test alone never calls it.
//   1. F2's cheque photo (a committed fixture: its SHA-256 is in fixtures/manifest.json) → the AI reads the
//      bank fields; the answer must pass the strict schema and our validators.
//   2. The same photo with one byte changed → refused by the hash gate before any network call.
// Reads GEMINI_API_KEY / GEMINI_MODEL from the environment or .env.local. Sends nothing but the fixture image.
import { readFileSync } from "node:fs";
import path from "node:path";
import { aiConfigured, extractWithVision } from "../src/lib/ai/client";
import { sha256Hex } from "../src/lib/crypto";

async function main() {
  if (!aiConfigured()) {
    console.log("AI not configured (GEMINI_API_KEY and GEMINI_MODEL unset): the rung reports 'not configured' and a person takes over. Nothing to test.");
    return;
  }
  const bytes = readFileSync(path.join(process.cwd(), "fixtures", "F2", "cheque-photo.jpg"));
  const fields = ["account_number", "ifsc", "account_holder"];

  const started = Date.now();
  const r = await extractWithVision({ sha256: sha256Hex(bytes), bytes, mime: "image/jpeg", docLabel: "cancelled cheque", fields });
  console.log(`1. Fixture photo → outcome: ${r.outcome}${r.detail ? ` (${r.detail})` : ""}, calls: ${r.calls}, provider: ${r.provider ?? "-"}, ${Date.now() - started} ms`);
  console.log("   values:", r.value);
  const expected = { account_number: "30418257716", ifsc: "SBIN0001110", account_holder: "RAKESH SHARMA" };
  const v = (r.value ?? {}) as Record<string, string | null>;
  const ok = r.outcome === "ok" && v.account_number?.replace(/\s/g, "") === expected.account_number && v.ifsc?.replace(/\s/g, "").toUpperCase() === expected.ifsc;
  console.log(`   ${ok ? "PASS" : "FAIL"}: account number and IFSC ${ok ? "match" : "don't match"} the cheque`);

  const tampered = Buffer.from(bytes);
  tampered[tampered.length - 10] ^= 1;
  const g = await extractWithVision({ sha256: sha256Hex(tampered), bytes: tampered, mime: "image/jpeg", docLabel: "cancelled cheque", fields });
  const gateOk = g.outcome === "refused_hash_gate" && g.calls === 0;
  console.log(`2. Same photo, one byte changed → outcome: ${g.outcome}, calls: ${g.calls}. ${gateOk ? "PASS" : "FAIL"}: the hash gate refused it before any call`);
  process.exit(ok && gateOk ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

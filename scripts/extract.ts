// npx tsx scripts/extract.ts <file> [slot] — prints what the extraction ladder reads from one document.
// A debugging aid for fixtures and local corpus files; nothing is stored or sent anywhere.
import { readFileSync } from "node:fs";
import { readDocument } from "../src/lib/extract/read";

const [file, slot = "auto"] = process.argv.slice(2);
if (!file) {
  console.error("usage: tsx scripts/extract.ts <file> [slot]");
  process.exit(1);
}
readDocument(readFileSync(file), { slot })
  .then((r) => {
    console.log(`method: ${r.method}  classified: ${r.classification.type ?? "unrecognised"}  (${JSON.stringify(r.classification.scores)})`);
    if (r.ocr) console.log(`ocr: ${r.ocr.words} words, mean confidence ${r.ocr.meanConfidence}, ${r.ocr.ms} ms`);
    console.log("--- lines");
    for (const l of r.layout.lines) console.log(`p${l.page} y=${Math.round(l.y)} x=${Math.round(l.x0)}  ${l.text}`);
    console.log("--- fields");
    for (const [k, v] of Object.entries(r.fields)) console.log(`${k.padEnd(26)} ${v.found ? v.value : "(not found)"}  [${v.method}${v.note ? `; ${v.note}` : ""}]`);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });

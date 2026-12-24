import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const [staged, installed] = process.argv.slice(2);
const expected = readFileSync(staged);
const offset = expected.indexOf("__TAURI_BUNDLE_TYPE_VAR_UNK");
assert.notEqual(offset, -1, "Tauri bundle marker missing");
expected.write("__TAURI_BUNDLE_TYPE_VAR_NSS", offset, "ascii");
assert.ok(expected.equals(readFileSync(installed)), "Unexpected binary changes");

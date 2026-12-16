import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { https } from "node:https";
import { inflateRawSync } from "node:zlib";

const VERSION = "2.1.0";
const SHA256 = "ba674e109ff5dd8bedc4dc2ee8a5ecdf4b600b1178a541d77888ec58310b6124";
const RELEASE_URL = "https://github.com/kaspanet/rusty-kaspa/releases/download/v2.1.0/kaspa-wasm32-sdk-v2.1.0.zip";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "public", "vendor", "kaspa");
const marker = join(output, ".sdk-version");
const required = [
  "kaspa-wasm32-sdk/web/kaspa/kaspa.js",
  "kaspa-wasm32-sdk/web/kaspa/kaspa_bg.wasm",
  "kaspa-wasm32-sdk/web/kaspa/kaspa.d.ts",
];

if (existsSync(marker) && readFileSync(marker, "utf8").trim() === SHA256 &&
    required.slice(0, 2).every((name) => existsSync(join(output, name.split("/").pop())))) {
  process.exit(0);
}

function download(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error("Too many redirects downloading the Kaspa SDK"));
    https.get(url, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode ?? 0) && response.headers.location) {
        response.resume();
        return resolve(download(response.headers.location, redirects + 1));
      }
      if (response.statusCode !== 200) {
        response.resume();
        return reject(new Error(`Kaspa SDK download failed: HTTP ${response.statusCode}`));
      }
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve(Buffer.concat(chunks)));
      response.on("error", reject);
    }).on("error", reject);
  });
}

function extractSelectedFiles(zipBuffer) {
  let eocd = -1;
  for (let offset = zipBuffer.length - 22; offset >= Math.max(0, zipBuffer.length - 65557); offset--) {
    if (zipBuffer.readUInt32LE(offset) === 0x06054b50) { eocd = offset; break; }
  }
  if (eocd < 0) throw new Error("Invalid Kaspa SDK ZIP: end-of-central-directory not found");
  const entries = zipBuffer.readUInt16LE(eocd + 10);
  let cursor = zipBuffer.readUInt32LE(eocd + 16);
  const wanted = new Set(required);
  const extracted = new Map();

  for (let index = 0; index < entries; index++) {
    if (zipBuffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error("Invalid Kaspa SDK ZIP central directory");
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const fileNameLength = zipBuffer.readUInt16LE(cursor + 28);
    const extraLength = zipBuffer.readUInt16LE(cursor + 30);
    const commentLength = zipBuffer.readUInt16LE(cursor + 32);
    const localOffset = zipBuffer.readUInt32LE(cursor + 42);
    const fileName = zipBuffer.toString("utf8", cursor + 46, cursor + 46 + fileNameLength);
    cursor += 46 + fileNameLength + extraLength + commentLength;

    if (!wanted.has(fileName)) continue;
    if (zipBuffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error("Invalid Kaspa SDK ZIP local header");
    const localNameLength = zipBuffer.readUInt16LE(localOffset + 26);
    const localExtraLength = zipBuffer.readUInt16LE(localOffset + 28);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = zipBuffer.subarray(dataOffset, dataOffset + compressedSize);
    const data = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed) : null;
    if (!data) throw new Error(`Unsupported ZIP compression method ${method}`);
    extracted.set(fileName, data);
  }

  if (extracted.size !== required.length) {
    throw new Error("Kaspa SDK archive is missing one or more required browser SDK files");
  }
  return extracted;
}

const archive = await download(RELEASE_URL);
const digest = createHash("sha256").update(archive).digest("hex");
if (digest !== SHA256) throw new Error(`Kaspa SDK checksum mismatch: ${digest}`);

mkdirSync(output, { recursive: true });
for (const [archivePath, data] of extractSelectedFiles(archive)) {
  const destination = join(output, archivePath.split("/").pop());
  writeFileSync(destination, data);
}
writeFileSync(marker, SHA256 + "\n");
console.log(`Verified and prepared official Rusty Kaspa WASM SDK v${VERSION}`);

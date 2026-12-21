import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const runtime = path.join(root, "..", "sneakerstore-t16-runtime");
const project = "sneakerstore-t16-test";
const pg = `${project}-postgres-1`;
const gateway = `${project}-gateway-1`;
const docker = (...args) => execFileSync("docker.exe", ["--context", "desktop-linux", ...args], { encoding: "utf8", timeout: 15000 }).trim();
const identityFormat = '{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}';
assert.equal(docker("inspect", "--format", identityFormat, pg), `${project}|postgres`);
assert.equal(docker("inspect", "--format", identityFormat, gateway), `${project}|gateway`);
assert.equal(docker("inspect", "--format", '{{range .Mounts}}{{if eq .Destination "/srv/uploads"}}{{.Name}}:{{.RW}}{{end}}{{end}}', gateway),
  `${project}_uploads:false`);
const sql = (command) => docker("exec", pg, "psql", "-X", "-Atq", "-v", "ON_ERROR_STOP=1", "-U", "t16_fixture", "-d", "sneakerstore_t16", "-c", command);
assert.equal(sql("SELECT current_database(), current_user"), "sneakerstore_t16|t16_fixture");

const rows = JSON.parse(sql(`
  BEGIN READ ONLY;
  SELECT COALESCE(json_agg(t),'[]'::json)
  FROM (
    SELECT 'product' AS kind, i.url AS url FROM product_images i JOIN products p ON p.id=i."productId" WHERE p."deletedAt" IS NULL AND p."isActive"
    UNION ALL SELECT 'hidden_or_deleted_product', i.url FROM product_images i JOIN products p ON p.id=i."productId" WHERE p."deletedAt" IS NOT NULL OR NOT p."isActive"
    UNION ALL SELECT 'order_snapshot', "productImage" FROM order_items WHERE "productImage" IS NOT NULL
    UNION ALL SELECT 'banner', "imageUrl" FROM banners
    UNION ALL SELECT 'category', "imageUrl" FROM categories WHERE "imageUrl" IS NOT NULL
    UNION ALL SELECT 'brand', "logoUrl" FROM brands WHERE "logoUrl" IS NOT NULL
    UNION ALL SELECT 'avatar', "avatarUrl" FROM users WHERE "avatarUrl" IS NOT NULL
  ) t;
  ROLLBACK;
`));
const counts = { references: rows.length, uploadReferences: 0, staticReferences: 0, staticMissing: 0, externalUnverified: 0, invalid: 0 };
const byKind = {};
const uploadRefs = new Set();
for (const { kind, url } of rows) {
  byKind[kind] = (byKind[kind] ?? 0) + 1;
  if (typeof url !== "string") { counts.invalid++; continue; }
  if (/^\/uploads\/[a-z0-9._-]+$/i.test(url) && !/\/(?:\.|\.\.)$/.test(url)) {
    counts.uploadReferences++;
    uploadRefs.add(url.slice("/uploads/".length));
  } else if (/^\/(?:images\/)?[a-z0-9_\/-]+\.[a-z0-9]+$/i.test(url)) {
    counts.staticReferences++;
    if (!existsSync(path.join(root, "frontend", "public", url.slice(1)))) counts.staticMissing++;
  } else {
    try {
      const parsed = new URL(url);
      if (["http:", "https:"].includes(parsed.protocol) && !parsed.username && !parsed.password) counts.externalUnverified++;
      else counts.invalid++;
    } catch {
      counts.invalid++;
    }
  }
}
const appFiles = readdirSync(path.join(runtime, "uploads"), { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);
const volumeFiles = docker("exec", gateway, "find", "/srv/uploads", "-maxdepth", "1", "-type", "f").split("\n").filter(Boolean).map((file) => file.slice("/srv/uploads/".length));
const compare = (files) => ({
  files: files.length,
  missingReferenced: [...uploadRefs].filter((file) => !files.includes(file)).length,
  unreferenced: files.filter((file) => !uploadRefs.has(file)).length,
});
console.log("VERIFIED desktop-linux fixture; read-only SQL and upload directory listing.");
console.log(JSON.stringify({ counts, byKind, windowsAppUploads: compare(appFiles), dockerPracticeVolume: compare(volumeFiles) }, null, 2));

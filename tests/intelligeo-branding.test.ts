import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { INTELLIGEO_APP_NAME } from "../scripts/intelligeo-branding.mjs";

const indexHtml = readFileSync(
  fileURLToPath(new URL("../apps/geolibre-desktop/index.html", import.meta.url)),
  "utf8",
);

describe("IntelliGeo web branding", () => {
  it("uses the deployment app name", () => {
    assert.equal(INTELLIGEO_APP_NAME, "IntelliGeoLibre");
  });

  it("brands browser metadata and startup messages", () => {
    assert.match(indexHtml, /<title>IntelliGeoLibre<\/title>/);
    assert.match(indexHtml, /apple-mobile-web-app-title" content="IntelliGeoLibre"/);
    assert.match(indexHtml, /Loading IntelliGeoLibre/);
    assert.match(indexHtml, /use IntelliGeoLibre\./);
    assert.doesNotMatch(indexHtml, /\bGeoLibre\b/);
  });
});

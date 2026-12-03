import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ticinoCogProxyUrl } from "../packages/plugins/src/plugins/ticino-cog-proxy";

describe("Ticino COG proxy URL", () => {
  it("routes cantonal COGs through the application origin", () => {
    assert.equal(
      ticinoCogProxyUrl(
        "https://data.geo.ti.ch/cog/ch_041_6_v1_1/ti_swissaltiregio_10m.tif?version=1",
        "https://example.onrender.com",
      ),
      "https://example.onrender.com/ticino-cog/ch_041_6_v1_1/ti_swissaltiregio_10m.tif?version=1",
    );
  });

  it("leaves unrelated and invalid URLs unchanged", () => {
    for (const source of [
      "https://data.geo.ti.ch/other/file.tif",
      "https://data.geo.ti.ch.example.com/cog/file.tif",
      "https://user:password@data.geo.ti.ch/cog/file.tif",
      "not a URL",
    ]) {
      assert.equal(ticinoCogProxyUrl(source, "https://example.onrender.com"), source);
    }
  });
});
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { INTELLIGEO_APP_NAME } from "./intelligeo-branding.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(process.execPath, [
  "--import",
  "tsx",
  "--test",
  "tests/service-library.test.ts",
  "tests/component-browser-wms-catalog.test.ts",
  "tests/file-io-dialogs.test.ts",
  "tests/ticino-cog-proxy.test.ts",
  "tests/component-wms-source.test.ts",
  "tests/add-data-helpers.test.ts",
  "tests/startup-project-settings.test.ts",
  "tests/cesium-swiss-background.test.ts",
  "tests/cesium-basemap-picker.test.ts",
  "tests/cesium-engine.test.ts",
  "tests/component-imported-document-startup.test.ts",
  "tests/ticino-geoservices.test.ts",
]);
run(npm, ["run", "build", "-w", "@geolibre/embed"]);
run(process.execPath, ["scripts/lite-build.mjs"], {
  ...process.env,
  npm_config_ignore_scripts: "true",
});

const services = JSON.parse(readFileSync(resolve(root, "deployment/swiss-services.json"), "utf8"));
const deployment = {
  VITE_GEOLIBRE_APP_NAME: INTELLIGEO_APP_NAME,
  VITE_GEOLIBRE_SERVICES: JSON.stringify(services),
  VITE_INTELLIGEO_TICINO_COG_PROXY: "1",
  VITE_INTELLIGEO_SWISS_GLOBE: "1",
  VITE_INTELLIGEO_WMS_PROXY_ROUTES: JSON.stringify({
    "wms.geo.ti.ch": "/__geolibre_wms_ti",
    "wms.geo.admin.ch": "/__geolibre_wms_admin",
  }),
};
writeFileSync(
  resolve(root, "apps/geolibre-desktop/dist/geolibre-runtime-config.js"),
  `window.__GEOLIBRE_DEPLOYMENT_ENV__ = ${JSON.stringify(deployment)};\n`,
);
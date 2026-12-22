# Terre di Pedemonte Demo

The demo is based on the GeoLibre fork, opens over Terre di Pedemonte, and
includes federal and Ticino WMS connections in the service library. The WMS
form can filter layers after retrieving a catalog. The initial project includes
flood hazards, public transport stops, the Tegna plans and cadastral layers; the
data layers are initially hidden.

The catalog configuration is in `deployment/swiss-services.json`. The build
includes it in the site's public configuration; it contains only public URLs and
must not contain credentials. The Ticino WFS service is not preconfigured: its
metadata indicates that formal access must be requested. Check the access and
reuse conditions for each dataset before publishing. The canton requires source
attribution.

## Render

The root `render.yaml` Blueprint defines a public static site that
automatically deploys each commit to the connected GitHub branch.

1. Publish the application files to the root of the `intelligeo/intelligeo-app`
   GitHub repository.
2. In the Render dashboard, choose **New > Blueprint**, connect GitHub, and
   select `intelligeo/intelligeo-app` and the published branch. Render will use
   the default Blueprint path `render.yaml`.
3. Confirm the Blueprint and follow the first deployment in the Render logs.
   The build installs dependencies, runs focused tests, and builds the frontend.
4. Check the deployed site and the workflows listed below.

The static site does not require an application server, but it consumes build
minutes and bandwidth under the Render plan. Projects are saved in the browser
or exported by the user, not stored on a persistent server managed here.

The build does not include the sidecar or JupyterLite, so features that require
them are unavailable. GeoLibre's existing AI features are retained and may
require a provider and user credentials. Do not put keys in code or public
configuration.

The default Cesium globe background combines SWISSIMAGE with swissBUILDINGS3D,
with the existing world imagery underneath outside the Swiss coverage. Choose
another background in the globe picker to switch it off, or select
`SWISSIMAGE / swissBUILDINGS3D` to restore it. The background visibility and
opacity controls apply to both imagery and buildings. When Terrain is enabled,
the globe uses swisstopo's quantized-mesh Terrain Service by default; explicitly
selected COG or Cesium ion terrain takes precedence. The terrain toggle is shared
with the 2D map and is enabled in the Swiss deployment's default workspace.
The Swiss services need no API key.
They require network access and display the swisstopo attribution.

The bundled Swiss Terrain plugin adds a separate switch on the Cesium globe.
It can temporarily select the swisstopo service regardless of the deployment's
default terrain; turning it off restores the previous provider. Its switch is
independent of the built-in Terrain setting and is not saved with the project.
If the built-in terrain is already Swiss, switching the plugin off restores that
same Swiss terrain; turn off the built-in Terrain setting to remove it.
See [Swiss Terrain](../apps/geolibre-desktop/public/plugins/swiss-terrain/README.md)
for installation and usage.

Ticino COG URLs under `https://data.geo.ti.ch/cog/` are routed through the
site's `/ticino-cog/` rewrite. Saved raster layers can therefore reference this
site's URL.

The two bundled Swiss WMS hosts (`wms.geo.ti.ch` and `wms.geo.admin.ch`) are
routed through same-origin Render rewrites. The app rewrites tiles, legends,
GetCapabilities requests, and GetFeatureInfo URLs only for hosts configured in
`VITE_INTELLIGEO_WMS_PROXY_ROUTES`; arbitrary external hosts remain unchanged and
must send permissive CORS headers. Other hosts are unchanged and must allow
cross-origin access. Range rewrites must preserve HTTP range requests; verify the
Render deployment after changes.

## Post-Deployment Checks

- Open the demo in a new session and check the language, initial view, and
  preconfigured layers.
- Switch to the Cesium globe, check SWISSIMAGE and 3D buildings over Tegna and
  world imagery outside Switzerland, then enable Terrain and check relief.
  Verify that changing and restoring the globe background works.
- Select each WMS in the Browser, retrieve its catalog in the WMS form, search
   for a layer, and add it to the map; check attribution and the legend.
- Request a Ticino COG through `/ticino-cog/` with a `Range` header and verify
   a `206 Partial Content` response with `Content-Range`, then add the original
   Ticino URL as a raster and confirm that it renders.
- Confirm that a saved and reopened project retains its view and layers.
- Check the Render logs, HTTPS access, and desktop and mobile layouts.
- Check each layer's terms of use and limitations before using the demo for
  decisions or publications.
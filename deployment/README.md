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

## Ticino Geoservices plugin

The built-in **Ticino Geoservices** plugin (`geolibre-ticino-geoservices`) is
active by default and opens from the landmark button in the Layers panel header
(also listed under Plugins → Web services). It covers the cantonal **WMS only**
(`https://wms.geo.ti.ch/service`); WMTS, WFS and COG are out of scope.

- The catalog is read live from the WMS 1.3.0 GetCapabilities each session; there
  is no bundled fallback. If the service cannot be reached, times out, answers an
  HTTP error or a service exception, the panel says which and offers **Retry**.
- The layer tree mirrors the capabilities. WMS inheritance is applied (CRS codes
  add up, extent and `queryable` come from the nearest ancestor that sets them).
  Named layers that also group sublayers can be added themselves, drawing the
  whole group; unnamed groups are only folders. Search matches titles, layer
  codes and abstracts, ignoring accents.
- Any number of layers can be added as overlays. One layer can be chosen as the
  **Ticino basemap**: it is inserted beneath every project layer and replaces the
  previous Ticino basemap. It sits above the project's style basemap from the
  Basemaps catalog, which is unaffected.
- Tiles and GetFeatureInfo use WMS 1.3.0 in EPSG:3857, which every renderer draws
  (MapLibre, Mapbox, ArcGIS and the Cesium globe) and whose BBOX keeps
  easting/northing order. The capabilities also list EPSG:4326 (latitude first in
  1.3.0), EPSG:2056 and EPSG:21781; a layer that does not offer EPSG:3857 is shown
  but cannot be added. On the globe, WMS layers are requested in EPSG:3857 too:
  the service rejects Cesium's default `CRS:84`.
- The added layers are ordinary WMS layers saved in the `.geolibre.json` project
  (`metadata.sourceKind: "ticino-wms"`, with the layer name and its role), so they
  reopen without the plugin and the panel shows them as active.
- Identify sends GetFeatureInfo (JSON first) to queryable layers on the 2D map and
  the globe; layers marked `queryable="0"` are not queried. Values are rendered as
  text, never as HTML.
- Access: as of the last check the service answers GetCapabilities, GetMap and
  GetFeatureInfo with `Access-Control-Allow-Origin: *`, so the web build can call
  it directly (the Render rewrite for `wms.geo.ti.ch` stays in use for tiles and
  GetFeatureInfo). The desktop app uses its native HTTP client. Re-check CORS if
  the service changes.
- The capabilities declare `AccessConstraints: "Richeista formale a ccgeo@ti.ch"`
  (formal request), while the canton's
  [terms of use](https://www4.ti.ch/dt/sg/sai/ugeo/temi/geoportale-ticino/geoportale/condizioni-utilizzo)
  allow free use of access-level A geodata with the mandatory reference
  "Fonte: Amministrazione cantonale - Canton Ticino", give levels B and C their own
  conditions, and allow excessive use to be limited. The panel shows the declared
  constraint, a summary and both links before the catalog; the layers carry the
  attribution. Clarify with the Ufficio della geomatica (ccgeo@ti.ch) whether the
  declared constraint applies to this use before publishing.

## Post-Deployment Checks

- Open the demo in a new session and check the language, initial view, and
  preconfigured layers.
- Switch to the Cesium globe, check SWISSIMAGE and 3D buildings over Tegna and
  world imagery outside Switzerland, then enable Terrain and check relief.
  Verify that changing and restoring the globe background works.
- Select each WMS in the Browser, retrieve its catalog in the WMS form, search
   for a layer, and add it to the map; check attribution and the legend.
- Open Ticino Geoservices from the Layers panel, search a layer, add two overlays
  and a basemap, Identify a queryable layer in 2D and on the globe, then save,
  reload and reopen the project.
- Request a Ticino COG through `/ticino-cog/` with a `Range` header and verify
   a `206 Partial Content` response with `Content-Range`, then add the original
   Ticino URL as a raster and confirm that it renders.
- Confirm that a saved and reopened project retains its view and layers.
- Check the Render logs, HTTPS access, and desktop and mobile layouts.
- Check each layer's terms of use and limitations before using the demo for
  decisions or publications.
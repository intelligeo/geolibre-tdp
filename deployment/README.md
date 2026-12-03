# Terre di Pedemonte Demo

The demo is based on the GeoLibre fork, opens over Terre di Pedemonte, and
includes federal and Ticino WMS connections in the service library. The WMS
form can filter layers after retrieving a catalog. The initial project contains
three cantonal layers: municipal land use planning, flood hazards, and public
transportation stops. Only the first layer is visible initially.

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

- Open the demo in a new session and check the language, initial view, and three
  preconfigured layers.
- Select each WMS in the Browser, retrieve its catalog in the WMS form, search
   for a layer, and add it to the map; check attribution and the legend.
- Request a Ticino COG through `/ticino-cog/` with a `Range` header and verify
   a `206 Partial Content` response with `Content-Range`, then add the original
   Ticino URL as a raster and confirm that it renders.
- Confirm that a saved and reopened project retains its view and layers.
- Check the Render logs, HTTPS access, and desktop and mobile layouts.
- Check each layer's terms of use and limitations before using the demo for
  decisions or publications.
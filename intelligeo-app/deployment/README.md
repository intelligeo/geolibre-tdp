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

The `intelligeo-app/render.yaml` Blueprint defines a public static site that
automatically deploys each commit to the connected GitHub branch.

1. Publish the `intelligeo-app/` subdirectory to the `intelligeo/intelligeo-app`
   GitHub repository without including unrelated local deletions.
2. In the Render dashboard, choose **New > Blueprint**, connect GitHub, and
   select `intelligeo/intelligeo-app`, the published branch, and the Blueprint
   path `intelligeo-app/render.yaml`.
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

## Post-Deployment Checks

- Open the demo in a new session and check the language, initial view, and three
  preconfigured layers.
- Select each WMS in the service library, retrieve its catalog, search for a
  layer, and add it to the map; check attribution and the legend.
- Confirm that a saved and reopened project retains its view and layers.
- Check the Render logs, HTTPS access, and desktop and mobile layouts.
- Check each layer's terms of use and limitations before using the demo for
  decisions or publications.
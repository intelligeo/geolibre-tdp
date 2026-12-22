# Swiss Terrain

This bundled GeoLibre external plugin follows the template's `plugin.json` and
ES module contract. It is discovered when the web or desktop app is built and
is active by default for new projects. Restart the dev server after adding it.
It can also be installed separately as a zip containing this folder's
`plugin.json`, `index.mjs`, and `style.css` at the zip root; activate it from
the Plugins menu after installation.

On the Cesium globe, the Swiss Terrain switch loads swisstopo's public
quantized-mesh terrain service and displays its attribution. It requires
network access, but no API key. Switching it off or deactivating the plugin
restores the terrain provider that was active before it was enabled. If another
terrain control changes the provider, that selection takes precedence and the
switch turns off. The switch is independent of GeoLibre's built-in Terrain
setting and its state is not saved in projects. If the previous provider was
already Swiss terrain, switching this plugin off restores that same provider;
use the built-in Terrain setting to turn it off.

The service is not a MapLibre raster DEM, so the switch is available only on
the Cesium globe. Check swisstopo's current terms of use before publishing.

Run the focused tests with `node --test tests/swiss-terrain.test.mjs` from the
repository root. The frontend test suite runs the same tests.

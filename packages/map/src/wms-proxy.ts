/**
 * The dev-server WMS proxy shared by the MapLibre and Mapbox layer compilers.
 *
 * WMS tile templates carry a `{bbox-epsg-3857}` placeholder and often point at
 * federal/government endpoints without permissive CORS headers, so `npm run
 * dev` routes them through a same-origin proxy (`vite.config.ts`). Production
 * builds and the desktop app fetch the tiles directly.
 */

export const WMS_PROXY_PATH = "/__geolibre_wms_proxy";

/** Whether the app is served by the Vite dev server (the only host with the proxy). */
export function isViteDevServer(): boolean {
  return Boolean(
    (
      import.meta as ImportMeta & {
        env?: { DEV?: boolean };
      }
    ).env?.DEV,
  );
}

/** Rewrite one absolute WMS tile template to go through the dev proxy. */
export function proxyWmsTileUrl(tileUrl: string): string {
  // Keep MapLibre's bounding-box tokens literal so it can still fill them in:
  // `{bbox}` is the one a map in a custom CRS asks for (map-crs.ts).
  const encodedUrl = encodeURIComponent(tileUrl)
    .replaceAll("%7Bbbox-epsg-3857%7D", "{bbox-epsg-3857}")
    .replaceAll("%7Bbbox%7D", "{bbox}");
  return `${WMS_PROXY_PATH}?url=${encodedUrl}`;
}

export type HostedWmsProxyRoutes = Record<string, string>;

/** Resolve deployment-configured same-origin routes for external WMS hosts. */
export function proxyHostedWmsUrl(
  url: string,
  routes: HostedWmsProxyRoutes | null = null,
): string {
  const configured = routes ?? (() => {
    if (typeof window === "undefined") return null;
    const deployment = (
      window as unknown as {
        __GEOLIBRE_DEPLOYMENT_ENV__?: Record<string, unknown>;
      }
    ).__GEOLIBRE_DEPLOYMENT_ENV__;
    const value = deployment?.VITE_INTELLIGEO_WMS_PROXY_ROUTES;
    if (typeof value !== "string") return null;
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? parsed as HostedWmsProxyRoutes : null;
    } catch {
      return null;
    }
  })();
  if (!configured) return url;
  for (const [host, prefix] of Object.entries(configured)) {
    if (!/^https?:\/\//i.test(url) || !/^\//.test(prefix)) continue;
    const originPattern = new RegExp(`^https?://${host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=/|\\?|$)`, "i");
    if (originPattern.test(url)) return prefix + url.replace(originPattern, "");
  }
  return url;
}

/**
 * The tile templates a renderer should request for a raster layer: WMS tiles
 * are proxied while the dev server hosts the app, everything else is returned
 * untouched. `dev` is injectable so the rewrite is testable outside Vite.
 */
export function proxyWmsTiles(
  layerType: string,
  tiles: string[],
  dev: boolean = isViteDevServer(),
): string[] {
  if (layerType !== "wms") return tiles;
  if (dev) {
    return tiles.map((tile) => (/^https?:\/\//i.test(tile) ? proxyWmsTileUrl(tile) : tile));
  }
  return tiles.map((tile) => (/^https?:\/\//i.test(tile) ? proxyHostedWmsUrl(tile) : tile));
}

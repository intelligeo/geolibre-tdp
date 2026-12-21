import type { Cesium3DTileset, CesiumWidget, ImageryLayer } from "@cesium/engine";

type CesiumNs = typeof import("@cesium/engine");

export const SWISS_TERRAIN_URL = "https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/";
export const SWISS_BUILDINGS_URL =
  "https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json";
export const SWISS_VEGETATION_URL =
  "https://3d.geo.admin.ch/ch.swisstopo.vegetation.3d/v1/tileset.json";
export const SWISS_IMAGE_URL =
  "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg";
export const SWISS_CREDIT = "© swisstopo";

/** Whether the deployment selects Swiss terrain as the globe's default terrain. */
export function swissGlobeEnabled(): boolean {
  if (typeof window === "undefined") return false;
  const env: unknown = Reflect.get(window, "__GEOLIBRE_DEPLOYMENT_ENV__");
  return (
    typeof env === "object" &&
    env !== null &&
    Reflect.get(env, "VITE_INTELLIGEO_SWISS_GLOBE") === "1"
  );
}

/** Place SWISSIMAGE over the existing world imagery and below project layers. */
export function addSwissImage(
  Cesium: CesiumNs,
  viewer: CesiumWidget,
  index: number,
  onError: (message: string) => void,
): ImageryLayer {
  const provider = new Cesium.UrlTemplateImageryProvider({
    url: SWISS_IMAGE_URL,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    rectangle: Cesium.Rectangle.fromDegrees(5.140242, 45.398181, 11.47757, 48.230651),
    maximumLevel: 18,
    credit: SWISS_CREDIT,
  });
  provider.errorEvent.addEventListener((error) => onError(error.message));
  return viewer.imageryLayers.addImageryProvider(provider, index);
}

interface SwissTilesetBackground {
  setAppearance(visible: boolean, opacity: number): void;
  dispose(): void;
}

function createSwissTileset(
  Cesium: CesiumNs,
  viewer: CesiumWidget,
  url: string,
  onError: (message: string) => void,
  preserveNativeStyle = false,
): SwissTilesetBackground {
  let tileset: Cesium3DTileset | null = null;
  let cancelled = false;
  let visible = true;
  let opacity = 1;
  let removeTileError: (() => void) | undefined;

  function applyAppearance(): void {
    if (!tileset || viewer.isDestroyed()) return;
    tileset.show = visible && opacity > 0;
    tileset.style =
      preserveNativeStyle && opacity === 1
        ? undefined
        : new Cesium.Cesium3DTileStyle({ color: `color('white', ${opacity})` });
    viewer.scene.requestRender();
  }

  void Cesium.Cesium3DTileset.fromUrl(url)
    .then((loaded) => {
      if (cancelled || viewer.isDestroyed()) {
        loaded.destroy();
        return;
      }
      tileset = loaded;
      removeTileError = loaded.tileFailed.addEventListener((error) => onError(error.message));
      viewer.scene.primitives.add(loaded);
      applyAppearance();
    })
    .catch((error: unknown) => {
      if (!cancelled) onError(error instanceof Error ? error.message : String(error));
    });

  return {
    setAppearance(nextVisible, nextOpacity) {
      visible = nextVisible;
      opacity = Math.max(0, Math.min(1, nextOpacity));
      applyAppearance();
    },
    dispose() {
      cancelled = true;
      removeTileError?.();
      if (tileset && !viewer.isDestroyed()) viewer.scene.primitives.remove(tileset);
      tileset = null;
    },
  };
}

/** Load the swisstopo 3D buildings tileset. */
export function createSwissBuildings(
  Cesium: CesiumNs,
  viewer: CesiumWidget,
  onError: (message: string) => void,
): SwissTilesetBackground {
  return createSwissTileset(Cesium, viewer, SWISS_BUILDINGS_URL, onError);
}

/** Load the swisstopo 3D vegetation tileset. */
export function createSwissVegetation(
  Cesium: CesiumNs,
  viewer: CesiumWidget,
  onError: (message: string) => void,
): SwissTilesetBackground {
  return createSwissTileset(Cesium, viewer, SWISS_VEGETATION_URL, onError, true);
}

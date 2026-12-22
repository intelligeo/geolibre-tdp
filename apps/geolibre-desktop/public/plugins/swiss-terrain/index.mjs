const TERRAIN_URL = "https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/";
const CREDIT = "© swisstopo";
const PREFIX = "plugin.swiss-terrain.";
const translations = {
  de: {
    [`${PREFIX}label`]: "Schweizer Gelände",
    [`${PREFIX}loading`]: "Gelände wird geladen…",
    [`${PREFIX}error`]: "Schweizer Gelände konnte nicht geladen werden.",
  },
  fr: {
    [`${PREFIX}label`]: "Terrain suisse",
    [`${PREFIX}loading`]: "Chargement du terrain…",
    [`${PREFIX}error`]: "Impossible de charger le terrain suisse.",
  },
  it: {
    [`${PREFIX}label`]: "Terreno svizzero",
    [`${PREFIX}loading`]: "Caricamento del terreno…",
    [`${PREFIX}error`]: "Impossibile caricare il terreno svizzero.",
  },
};

class SwissTerrainControl {
  constructor(app, globe) {
    this.app = app;
    this.globe = globe;
    this.generation = 0;
    this.provider = null;
    this.previousProvider = null;
    this.loading = false;
    this.error = false;
  }

  text(key, fallback) {
    return this.app.translate?.(`${PREFIX}${key}`, fallback) ?? fallback;
  }

  onAdd() {
    const container = document.createElement("div");
    container.className = "maplibregl-ctrl swiss-terrain-control";
    const label = document.createElement("label");
    this.input = document.createElement("input");
    this.input.type = "checkbox";
    this.input.setAttribute("role", "switch");
    this.title = document.createElement("span");
    this.status = document.createElement("span");
    this.status.className = "swiss-terrain-status";
    this.status.setAttribute("role", "status");
    label.append(this.input, this.title);
    container.append(label, this.status);
    this.container = container;
    this.input.addEventListener("change", this.onChange);
    this.removeTerrainListener = this.globe.scene.terrainProviderChanged.addEventListener(
      this.onTerrainChanged,
    );
    this.removeLocaleListener = this.app.onLocaleChange?.(() => this.render());
    this.render();
    return container;
  }

  onChange = () => {
    if (this.input.checked) void this.enable();
    else this.disable();
  };

  onTerrainChanged = () => {
    const current = this.globe.viewer.terrainProvider;
    if (
      (this.loading && current !== this.previousProvider) ||
      (this.provider && current !== this.provider)
    ) {
      this.generation++;
      this.loading = false;
      this.error = false;
      this.provider = null;
      this.previousProvider = null;
      this.removeProviderErrorListener?.();
      this.removeProviderErrorListener = undefined;
      this.render();
    }
  };

  render() {
    if (!this.container) return;
    this.input.checked = this.loading || this.provider !== null;
    this.title.textContent = this.text("label", "Swiss Terrain");
    this.status.textContent = this.loading
      ? this.text("loading", "Loading terrain…")
      : this.error
        ? this.text("error", "Could not load Swiss terrain.")
        : "";
  }

  async enable() {
    const { viewer, Cesium } = this.globe;
    if (viewer.isDestroyed() || this.loading || this.provider) return;
    const request = ++this.generation;
    this.previousProvider = viewer.terrainProvider;
    this.loading = true;
    this.error = false;
    this.render();
    try {
      const provider = await Cesium.CesiumTerrainProvider.fromUrl(TERRAIN_URL, {
        credit: CREDIT,
        requestVertexNormals: true,
      });
      if (request !== this.generation || viewer.isDestroyed()) return;
      this.provider = provider;
      this.loading = false;
      this.removeProviderErrorListener = provider.errorEvent.addEventListener((error) => {
        console.error("[Swiss Terrain] Terrain tile failed:", error.message);
        this.error = true;
        this.render();
      });
      viewer.terrainProvider = provider;
      this.globe.requestRender();
      this.render();
    } catch (error) {
      if (request !== this.generation) return;
      console.error("[Swiss Terrain] Could not load terrain:", error);
      this.loading = false;
      this.provider = null;
      this.previousProvider = null;
      this.removeProviderErrorListener?.();
      this.removeProviderErrorListener = undefined;
      this.error = true;
      this.render();
    }
  }

  disable() {
    this.generation++;
    this.loading = false;
    this.error = false;
    this.removeProviderErrorListener?.();
    this.removeProviderErrorListener = undefined;
    const { viewer } = this.globe;
    if (!viewer.isDestroyed() && this.provider && viewer.terrainProvider === this.provider) {
      viewer.terrainProvider = this.previousProvider;
      this.globe.requestRender();
    }
    this.provider = null;
    this.previousProvider = null;
    this.render();
  }

  onRemove() {
    this.removeTerrainListener?.();
    this.removeLocaleListener?.();
    this.disable();
    this.input.removeEventListener("change", this.onChange);
    this.container.remove();
    this.container = null;
  }
}

let control = null;

export const plugin = {
  id: "swiss-terrain",
  name: "Swiss Terrain",
  version: "1.0.0",
  engines: ["cesium"],
  activate(app) {
    const globe = app.getCesiumScene?.();
    if (!globe) {
      console.error("[Swiss Terrain] The Cesium globe is not available.");
      return false;
    }
    app.registerTranslations?.(translations);
    const next = new SwissTerrainControl(app, globe);
    if (!app.addMapControl(next, "top-right")) {
      console.error("[Swiss Terrain] Could not add the terrain switch.");
      return false;
    }
    control = next;
  },
  deactivate(app) {
    if (control) app.removeMapControl(control);
    control = null;
  },
};

export default plugin;

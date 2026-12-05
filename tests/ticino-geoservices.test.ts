import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { DOMParser, parseHTML } from "linkedom";
import {
  createEmptyProject,
  parseProject,
  projectFromStore,
  serializeProject,
  useAppStore,
} from "@geolibre/core";
import { createAppAPI, type AppApiHost } from "../apps/geolibre-desktop/src/lib/app-api";
import { fetchWmsIdentifyProperties } from "../packages/map/src/identify-sources";
import {
  loadTicinoWmsCatalog,
  parseTicinoWmsCapabilities,
  searchTicinoWmsLayers,
  TICINO_WMS_ATTRIBUTION,
  TICINO_WMS_CAPABILITIES_URL,
  TicinoWmsCatalogError,
  ticinoWmsLayerOptions,
  ticinoWmsStoredLayers,
  ticinoWmsUnavailableReason,
  type TicinoWmsCatalog,
  type TicinoWmsLayerNode,
} from "../packages/plugins/src/plugins/ticino-wms-catalog";
import {
  __resetTicinoGeoservicesForTests,
  addTicinoWmsOverlay,
  removeTicinoWmsLayers,
  setTicinoWmsBasemap,
  ticinoCatalogErrorMessage,
  ticinoGeoservicesPlugin,
  TICINO_GEOSERVICES_PANEL_ID,
} from "../packages/plugins/src/plugins/geolibre-ticino-geoservices";
import { builtInPluginMetadata } from "../packages/plugins/src/builtin-plugin-metadata";
import type { GeoLibreAppAPI } from "../packages/plugins/src/types";

globalThis.DOMParser = DOMParser as unknown as typeof globalThis.DOMParser;

// Trimmed from the live https://wms.geo.ti.ch/service capabilities (1.3.0):
// an unnamed root holding the service-wide CRS list and queryable="1", named
// layers that also group sublayers, and inherited extents.
const CAPABILITIES = `<?xml version="1.0" ?>
<WMS_Capabilities xmlns="http://www.opengis.net/wms" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.3.0">
  <Service>
    <Name>WMS</Name>
    <Title>Geoservizi dei dati relativi al territorio del Canton Ticino</Title>
    <Abstract>Geoservizi (WMS/WFS).</Abstract>
    <Fees>None</Fees>
    <AccessConstraints>Richeista formale a ccgeo@ti.ch</AccessConstraints>
  </Service>
  <Capability>
    <Request>
      <GetMap>
        <Format>image/png</Format><Format>image/jpeg</Format>
        <DCPType><HTTP><Get><OnlineResource xlink:href="https://wms.geo.ti.ch/service?"/></Get></HTTP></DCPType>
      </GetMap>
      <GetFeatureInfo>
        <Format>text/plain</Format><Format>text/html</Format><Format>application/json</Format>
        <DCPType><HTTP><Get><OnlineResource xlink:href="https://wms.geo.ti.ch/service?"/></Get></HTTP></DCPType>
      </GetFeatureInfo>
    </Request>
    <Layer queryable="1">
      <Title>Geoservizi dei dati relativi al territorio del Canton Ticino</Title>
      <CRS>EPSG:4326</CRS><CRS>EPSG:3857</CRS><CRS>EPSG:21781</CRS><CRS>EPSG:2056</CRS>
      <EX_GeographicBoundingBox>
        <westBoundLongitude>7.9</westBoundLongitude><eastBoundLongitude>9.7</eastBoundLongitude>
        <southBoundLatitude>45.5</southBoundLatitude><northBoundLatitude>46.9</northBoundLatitude>
      </EX_GeographicBoundingBox>
      <Layer queryable="1">
        <Name>ch_038_1_v2_4_modello_topografico_paesaggio_swisstlm</Name>
        <Title>[CH-038.1] SwissTLM3D - Modello topografico del paesaggio</Title>
        <Abstract>Il modello topografico è dettagliato.</Abstract>
        <Layer>
          <Name>ch_038_1_trasporti_fune</Name>
          <Title>[CH-038.1] SwissTLM3D - Trasporti a fune</Title>
          <EX_GeographicBoundingBox>
            <westBoundLongitude>8.0</westBoundLongitude><eastBoundLongitude>9.5</eastBoundLongitude>
            <southBoundLatitude>45.6</southBoundLatitude><northBoundLatitude>46.8</northBoundLatitude>
          </EX_GeographicBoundingBox>
        </Layer>
        <Layer queryable="0">
          <Name>ch_038_1_ombreggiatura</Name>
          <Title>Ombreggiatura del rilievo</Title>
        </Layer>
      </Layer>
      <Layer>
        <Title>Gruppo senza nome</Title>
        <Layer>
          <Name>ti_034_pericoli_alluvionamento</Name>
          <Title>Pericolo di alluvionamento nella città</Title>
        </Layer>
      </Layer>
    </Layer>
  </Capability>
</WMS_Capabilities>`;

const encode = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

function find(catalog: TicinoWmsCatalog, name: string): TicinoWmsLayerNode {
  const visit = (nodes: TicinoWmsLayerNode[]): TicinoWmsLayerNode | undefined => {
    for (const node of nodes) {
      if (node.name === name) return node;
      const hit = visit(node.children);
      if (hit) return hit;
    }
    return undefined;
  };
  const node = visit(catalog.layers);
  assert.ok(node, `layer ${name}`);
  return node;
}

describe("Ticino WMS catalog", () => {
  const catalog = parseTicinoWmsCapabilities(CAPABILITIES);

  it("keeps the hierarchy under the unnamed root, including named containers", () => {
    assert.deepEqual(
      catalog.layers.map((node) => node.title),
      ["[CH-038.1] SwissTLM3D - Modello topografico del paesaggio", "Gruppo senza nome"],
    );
    const tlm = catalog.layers[0];
    assert.equal(tlm.name, "ch_038_1_v2_4_modello_topografico_paesaggio_swisstlm");
    assert.equal(tlm.children.length, 2);
    assert.equal(ticinoWmsUnavailableReason(tlm), null, "a named container is requestable");
    assert.equal(ticinoWmsUnavailableReason(catalog.layers[1]), "not-requestable");
    assert.deepEqual(tlm.children[0].path, [tlm.title]);
    assert.equal(catalog.namedLayerCount, 4);
  });

  it("applies WMS 1.3.0 inheritance for CRS, extent and queryable", () => {
    const fune = find(catalog, "ch_038_1_trasporti_fune");
    assert.deepEqual(fune.crs, ["EPSG:4326", "EPSG:3857", "EPSG:21781", "EPSG:2056"]);
    assert.deepEqual(fune.bounds, [8.0, 45.6, 9.5, 46.8], "its own extent replaces the parent's");
    assert.equal(fune.queryable, true, "inherited from the parent");
    const shade = find(catalog, "ch_038_1_ombreggiatura");
    assert.equal(shade.queryable, false, "its own queryable=0 wins");
    assert.deepEqual(shade.bounds, [7.9, 45.5, 9.7, 46.9], "inherited from the root");
  });

  it("reads the service metadata, including the access constraint", () => {
    assert.equal(catalog.version, "1.3.0");
    assert.equal(catalog.accessConstraints, "Richeista formale a ccgeo@ti.ch");
    assert.equal(catalog.fees, "", "'None' means no fees");
    assert.equal(catalog.endpoint, "https://wms.geo.ti.ch/service");
    assert.ok(catalog.featureInfoFormats.includes("application/json"));
  });

  it("does not let the capabilities redirect GetMap to another host", () => {
    const hostile = CAPABILITIES.replaceAll(
      'xlink:href="https://wms.geo.ti.ch/service?"',
      'xlink:href="https://evil.example/service?"',
    );
    assert.equal(parseTicinoWmsCapabilities(hostile).endpoint, "https://wms.geo.ti.ch/service");
  });

  it("does not offer a layer that lacks EPSG:3857", () => {
    const swissOnly = CAPABILITIES.replace("<CRS>EPSG:3857</CRS>", "");
    const fune = find(parseTicinoWmsCapabilities(swissOnly), "ch_038_1_trasporti_fune");
    assert.equal(ticinoWmsUnavailableReason(fune), "crs-unsupported");
    assert.throws(() => ticinoWmsLayerOptions(catalog, { ...fune }, "overlay"), /crs-unsupported/);
  });

  it("searches titles, codes and abstracts, accent-insensitively, keeping ancestors", () => {
    const byAccent = searchTicinoWmsLayers(catalog.layers, "citta alluvionamento");
    assert.equal(byAccent.matchCount, 1);
    assert.equal(byAccent.layers[0].title, "Gruppo senza nome");
    assert.deepEqual(byAccent.layers[0].children.map((node) => node.name), [
      "ti_034_pericoli_alluvionamento",
    ]);
    assert.ok(byAccent.expandedIds.has(byAccent.layers[0].id));

    const byCode = searchTicinoWmsLayers(catalog.layers, "OMBREGGIATURA");
    assert.deepEqual(byCode.layers[0].children.map((node) => node.name), [
      "ch_038_1_ombreggiatura",
    ]);
    assert.equal(searchTicinoWmsLayers(catalog.layers, "dettagliato").matchCount, 1);
    assert.equal(searchTicinoWmsLayers(catalog.layers, "nothing-like-this").layers.length, 0);
    assert.equal(searchTicinoWmsLayers(catalog.layers, "  ").layers, catalog.layers);
  });

  it("builds WMS 1.3.0 options in EPSG:3857 with attribution and queryable", () => {
    const options = ticinoWmsLayerOptions(catalog, find(catalog, "ch_038_1_ombreggiatura"), "basemap");
    assert.equal(options.url, "https://wms.geo.ti.ch/service");
    assert.equal(options.version, "1.3.0");
    // EPSG:3857 keeps easting/northing BBOX order in 1.3.0 (EPSG:4326 would not).
    assert.equal(options.crs, "EPSG:3857");
    assert.equal(options.styles, "");
    assert.equal(options.attribution, TICINO_WMS_ATTRIBUTION);
    assert.equal(options.queryable, false);
    assert.equal(options.metadata?.ticinoWmsRole, "basemap");
    assert.equal(options.metadata?.accessConstraints, "Richeista formale a ccgeo@ti.ch");
    const queryable = ticinoWmsLayerOptions(catalog, find(catalog, "ch_038_1_trasporti_fune"), "overlay");
    assert.equal("queryable" in queryable, false);
  });
});

describe("Ticino WMS catalog errors", () => {
  it("requests the documented GetCapabilities URL and decodes UTF-8", async () => {
    const urls: string[] = [];
    const catalog = await loadTicinoWmsCatalog(async (url) => {
      urls.push(url);
      return encode(CAPABILITIES);
    });
    assert.deepEqual(urls, [TICINO_WMS_CAPABILITIES_URL]);
    assert.equal(find(catalog, "ti_034_pericoli_alluvionamento").title, "Pericolo di alluvionamento nella città");
  });

  const failure = async (fetchBytes: () => Promise<ArrayBuffer>, timeoutMs?: number) => {
    try {
      await loadTicinoWmsCatalog(fetchBytes, { timeoutMs });
    } catch (error) {
      assert.ok(error instanceof TicinoWmsCatalogError, String(error));
      return error;
    }
    assert.fail("expected a rejection");
  };

  it("classifies unreachable, HTTP, timeout, exception and invalid answers", async () => {
    assert.equal((await failure(() => Promise.reject(new TypeError("Failed to fetch")))).kind, "network");
    const http = await failure(() =>
      Promise.reject(Object.assign(new Error("HTTP 503"), { status: 503 })),
    );
    assert.equal(http.kind, "http");
    assert.equal(http.status, 503);
    assert.equal((await failure(() => new Promise<ArrayBuffer>(() => {}), 5)).kind, "timeout");
    const exception = await failure(async () =>
      encode(
        '<?xml version="1.0"?><ServiceExceptionReport version="1.3.0" xmlns="http://www.opengis.net/ogc"><ServiceException>Layer not defined</ServiceException></ServiceExceptionReport>',
      ),
    );
    assert.equal(exception.kind, "exception");
    assert.match(exception.message, /Layer not defined/);
    assert.equal((await failure(async () => encode("<html><body>Proxy error</body></html>"))).kind, "invalid");
  });

  it("gives each failure a message, never a stale catalog", () => {
    const translate = (_key: string, fallback: string, params?: Record<string, string | number>) =>
      fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ""));
    assert.match(
      ticinoCatalogErrorMessage(new TicinoWmsCatalogError("http", "x", 502), translate),
      /502/,
    );
    assert.match(ticinoCatalogErrorMessage(new TypeError("Failed to fetch"), translate), /reached/);
  });

  it("rejects with the abort reason when the panel closes mid-request", async () => {
    const controller = new AbortController();
    const pending = loadTicinoWmsCatalog(() => new Promise<ArrayBuffer>(() => {}), {
      signal: controller.signal,
    });
    controller.abort(new DOMException("closed", "AbortError"));
    await assert.rejects(pending, { name: "AbortError" });
  });
});

describe("Ticino geoservices panel", () => {
  let restoreDom: (() => void) | undefined;
  let disposePanel: (() => void) | void = undefined;
  afterEach(() => {
    disposePanel?.();
    disposePanel = undefined;
    ticinoGeoservicesPlugin.deactivate(panelApp ?? ({} as never));
    restoreDom?.();
    restoreDom = undefined;
    __resetTicinoGeoservicesForTests();
  });
  let panelApp: GeoLibreAppAPI | undefined;

  async function mountPanel(fetchBytes: (url: string) => Promise<ArrayBuffer>) {
    const { window, document } = parseHTML("<html><body><div id=panel></div></body></html>");
    const saved = { window: globalThis.window, document: globalThis.document };
    Object.assign(globalThis, { window, document });
    restoreDom = () => Object.assign(globalThis, saved);
    useAppStore.getState().loadProject(createEmptyProject("Panel"), null);
    let render: ((container: HTMLElement) => void | (() => void)) | undefined;
    const opened: string[] = [];
    const app: GeoLibreAppAPI = {
      ...createAppAPI(undefined, {} as AppApiHost),
      fetchArrayBuffer: fetchBytes,
      registerRightPanel: (panel) => {
        render = panel.render;
        return () => undefined;
      },
      openRightPanel: (id) => {
        opened.push(id);
        return true;
      },
      closeRightPanel: () => undefined,
      translate: undefined,
      onLocaleChange: undefined,
    };
    panelApp = app;
    ticinoGeoservicesPlugin.activate(app);
    assert.deepEqual(opened, [TICINO_GEOSERVICES_PANEL_ID]);
    const container = document.getElementById("panel") as unknown as HTMLElement;
    disposePanel = render!(container);
    await new Promise((resolve) => setImmediate(resolve));
    return { container, document };
  }

  it("shows a clear error with a working Retry, then the live catalog", async () => {
    let calls = 0;
    const { container } = await mountPanel(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("Failed to fetch");
      return encode(CAPABILITIES);
    });
    const alert = container.querySelector('[role="alert"]') as HTMLElement;
    assert.equal(alert.hidden, false);
    assert.match(alert.textContent ?? "", /could not be loaded/);
    assert.equal(container.querySelectorAll("ul li").length, 0, "no offline catalog");

    (alert.querySelector("button") as HTMLButtonElement).click();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls, 2);
    assert.equal((container.querySelector('[role="alert"]') as HTMLElement).hidden, true);
    assert.match(container.textContent ?? "", /Richeista formale a ccgeo@ti\.ch/);
    assert.match(container.textContent ?? "", new RegExp(TICINO_WMS_ATTRIBUTION));
    assert.match(
      container.querySelector('[role="status"]')?.textContent ?? "",
      /Service available: 4 layers/,
    );
  });

  it("toggles an overlay with aria-pressed and filters by search", async () => {
    const { container } = await mountPanel(async () => encode(CAPABILITIES));
    const tlmAdd = container.querySelector('button[aria-pressed="false"]') as HTMLButtonElement;
    assert.match(tlmAdd.getAttribute("aria-label") ?? "", /SwissTLM3D - Modello/);
    tlmAdd.click();
    assert.equal(tlmAdd.getAttribute("aria-pressed"), "true");
    assert.deepEqual(
      ticinoWmsStoredLayers(useAppStore.getState().layers).map((layer) => layer.layerName),
      ["ch_038_1_v2_4_modello_topografico_paesaggio_swisstlm"],
    );
    // Removing it in the Layers panel updates the panel's button.
    useAppStore.getState().removeLayer(useAppStore.getState().layers[0].id);
    assert.equal(tlmAdd.getAttribute("aria-pressed"), "false");

    const search = container.querySelector('input[type="search"]') as HTMLInputElement;
    assert.equal(
      container.querySelector(`label[for="${search.id}"]`)?.textContent,
      "Search layers",
    );
    search.value = "alluvionamento";
    search.dispatchEvent(new window.Event("input"));
    await new Promise((resolve) => setTimeout(resolve, 250));
    const titles = [...container.querySelectorAll("ul li span")].map((node) => node.textContent);
    assert.ok(titles.includes("Pericolo di alluvionamento nella città"));
    assert.ok(!titles.some((title) => title?.includes("SwissTLM3D")));
    const disclosure = container.querySelector("button[aria-expanded]") as HTMLButtonElement;
    assert.equal(disclosure.getAttribute("aria-expanded"), "true");
  });
});

describe("Ticino WMS selection, persistence and identify", () => {
  const catalog = parseTicinoWmsCapabilities(CAPABILITIES);
  const api = () => createAppAPI(undefined, {} as AppApiHost);
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useAppStore.getState().loadProject(createEmptyProject("Ticino"), null);
    __resetTicinoGeoservicesForTests();
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("is a built-in active by default on every renderer", () => {
    const metadata = builtInPluginMetadata("geolibre-ticino-geoservices");
    assert.equal(metadata.activeByDefault, true);
    assert.deepEqual([...(metadata.engines ?? [])].sort(), ["arcgis", "cesium", "mapbox", "maplibre"]);
    assert.equal(ticinoGeoservicesPlugin.activeByDefault, true);
  });

  it("adds several overlays and keeps a single basemap beneath them", () => {
    const app = api();
    const data = useAppStore.getState().addGeoJsonLayer("Dati", {
      type: "FeatureCollection",
      features: [],
    });
    const fune = addTicinoWmsOverlay(app, catalog, find(catalog, "ch_038_1_trasporti_fune"));
    const flood = addTicinoWmsOverlay(app, catalog, find(catalog, "ti_034_pericoli_alluvionamento"));
    assert.equal(
      addTicinoWmsOverlay(app, catalog, find(catalog, "ch_038_1_trasporti_fune")),
      fune,
      "adding the same overlay twice does not duplicate it",
    );
    const first = setTicinoWmsBasemap(app, catalog, find(catalog, "ch_038_1_ombreggiatura"));
    const second = setTicinoWmsBasemap(
      app,
      catalog,
      find(catalog, "ch_038_1_v2_4_modello_topografico_paesaggio_swisstlm"),
    );
    const ids = useAppStore.getState().layers.map((layer) => layer.id);
    assert.equal(ids.includes(first), false, "the previous basemap was replaced");
    assert.deepEqual(ids, [second, data, fune, flood], "the basemap is drawn first, at the bottom");
    const roles = ticinoWmsStoredLayers(useAppStore.getState().layers).map((layer) => layer.role);
    assert.deepEqual(roles.filter((role) => role === "basemap"), ["basemap"]);

    const basemap = useAppStore.getState().layers[0];
    assert.equal(basemap.type, "wms");
    assert.equal(basemap.source.version, "1.3.0");
    assert.equal(basemap.source.crs, "EPSG:3857");
    assert.equal(basemap.source.attribution, TICINO_WMS_ATTRIBUTION);
    assert.match(String((basemap.source.tiles as string[])[0]), /CRS=EPSG%3A3857&BBOX=\{bbox-epsg-3857\}/);

    removeTicinoWmsLayers(app, { role: "overlay", layerName: "ch_038_1_trasporti_fune" });
    removeTicinoWmsLayers(app, { role: "basemap" });
    assert.deepEqual(
      useAppStore.getState().layers.map((layer) => layer.id),
      [data, flood],
    );
  });

  it("saves the chosen layers with the project and restores them on reopening", () => {
    const app = api();
    addTicinoWmsOverlay(app, catalog, find(catalog, "ch_038_1_trasporti_fune"));
    setTicinoWmsBasemap(app, catalog, find(catalog, "ch_038_1_ombreggiatura"));
    const saved = serializeProject(projectFromStore(useAppStore.getState()));

    useAppStore.getState().loadProject(createEmptyProject("Other"), null);
    assert.equal(ticinoWmsStoredLayers(useAppStore.getState().layers).length, 0);
    useAppStore.getState().loadProject(parseProject(saved), null);

    const restored = ticinoWmsStoredLayers(useAppStore.getState().layers);
    assert.deepEqual(
      restored.map(({ layerName, role }) => ({ layerName, role })),
      [
        { layerName: "ch_038_1_ombreggiatura", role: "basemap" },
        { layerName: "ch_038_1_trasporti_fune", role: "overlay" },
      ],
    );
    const basemap = useAppStore.getState().layers[0];
    assert.equal(basemap.source.layers, "ch_038_1_ombreggiatura");
    assert.equal(basemap.source.queryable, false);
    assert.equal(basemap.source.url, "https://wms.geo.ti.ch/service");
  });

  it("queries a queryable layer with GetFeatureInfo 1.3.0 and skips a non-queryable one", async () => {
    const app = api();
    const funeId = addTicinoWmsOverlay(app, catalog, find(catalog, "ch_038_1_trasporti_fune"));
    const shadeId = addTicinoWmsOverlay(app, catalog, find(catalog, "ch_038_1_ombreggiatura"));
    const layer = (id: string) => useAppStore.getState().layers.find((item) => item.id === id)!;
    const urls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(
        JSON.stringify({
          type: "FeatureCollection",
          features: [{ id: "f.1", geometry: null, properties: { Nome: "<img src=x onerror=alert(1)>" } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    const result = await fetchWmsIdentifyProperties(
      layer(funeId),
      [8.75, 46.19],
      14,
      new AbortController().signal,
    );
    assert.deepEqual(result, { featureId: "f.1", properties: { Nome: "<img src=x onerror=alert(1)>" } });
    const url = new URL(urls[0]);
    assert.equal(url.origin + url.pathname, "https://wms.geo.ti.ch/service");
    assert.equal(url.searchParams.get("REQUEST"), "GetFeatureInfo");
    assert.equal(url.searchParams.get("VERSION"), "1.3.0");
    assert.equal(url.searchParams.get("CRS"), "EPSG:3857");
    assert.equal(url.searchParams.get("QUERY_LAYERS"), "ch_038_1_trasporti_fune");
    assert.equal(url.searchParams.get("INFO_FORMAT"), "application/json");
    assert.ok(url.searchParams.get("I") && url.searchParams.get("J"));
    const [minX, minY, maxX, maxY] = url.searchParams.get("BBOX")!.split(",").map(Number);
    // Easting first: a Web Mercator x near 973 km, not a latitude.
    assert.ok(minX > 900_000 && maxX < 1_100_000 && minY > 5_700_000 && maxY < 5_900_000);

    urls.length = 0;
    assert.equal(
      await fetchWmsIdentifyProperties(layer(shadeId), [8.75, 46.19], 14, new AbortController().signal),
      null,
    );
    assert.deepEqual(urls, [], "no request for a queryable=0 layer");
  });
});

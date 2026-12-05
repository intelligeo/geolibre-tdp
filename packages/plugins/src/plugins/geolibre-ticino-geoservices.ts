import { TICINO_GEOSERVICES_PANEL_ID, TICINO_GEOSERVICES_PLUGIN_ID } from "../plugin-ids";
export { TICINO_GEOSERVICES_PANEL_ID, TICINO_GEOSERVICES_PLUGIN_ID } from "../plugin-ids";
import { useAppStore } from "@geolibre/core";
import { builtInPluginProperties } from "../builtin-plugin-metadata";
import { createPluginTranslator, pluginDisplayTitle, type PluginTranslate } from "../plugin-i18n";
import type { GeoLibreAppAPI, GeoLibrePlugin } from "../types";
import {
  fetchArrayBufferOrThrow,
  loadTicinoWmsCatalog,
  searchTicinoWmsLayers,
  TICINO_WMS_ATTRIBUTION,
  TICINO_WMS_DOCUMENTATION_URL,
  TICINO_WMS_TERMS_URL,
  TicinoWmsCatalogError,
  ticinoWmsLayerOptions,
  ticinoWmsStoredLayers,
  ticinoWmsUnavailableReason,
  type TicinoWmsCatalog,
  type TicinoWmsLayerNode,
} from "./ticino-wms-catalog";

type CatalogState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; catalog: TicinoWmsCatalog }
  | { status: "error"; error: unknown };

let appRef: GeoLibreAppAPI | null = null;
let unregisterPanel: (() => void) | null = null;
let unsubscribeLocale: (() => void) | null = null;
let catalogState: CatalogState = { status: "idle" };
let loadController: AbortController | null = null;
const catalogListeners = new Set<() => void>();
// Kept for the session so reopening the panel restores where the user was.
let searchQuery = "";
const expandedIds = new Set<string>();
let rebuildPanel: (() => void) | null = null;

const t: PluginTranslate = createPluginTranslator(() => appRef, TICINO_GEOSERVICES_PLUGIN_ID);

function setCatalogState(next: CatalogState): void {
  catalogState = next;
  for (const listener of catalogListeners) listener();
}

/**
 * Load the live capabilities once per session (a retry loads them again).
 * There is deliberately no bundled fallback catalog: what the panel lists is
 * what the service offers now.
 */
function loadCatalog(app: GeoLibreAppAPI, force = false): void {
  if (!force && (catalogState.status === "loading" || catalogState.status === "ready")) return;
  loadController?.abort();
  const controller = new AbortController();
  loadController = controller;
  setCatalogState({ status: "loading" });
  const fetchBytes = app.fetchArrayBuffer ?? fetchArrayBufferOrThrow;
  loadTicinoWmsCatalog(fetchBytes, { signal: controller.signal })
    .then((catalog) => {
      if (loadController === controller) setCatalogState({ status: "ready", catalog });
    })
    .catch((error: unknown) => {
      if (controller.signal.aborted || loadController !== controller) return;
      console.warn("[GeoLibre] Could not load the Ticino WMS catalog.", error);
      setCatalogState({ status: "error", error });
    })
    .finally(() => {
      if (loadController === controller) loadController = null;
    });
}

function storedLayers() {
  return ticinoWmsStoredLayers(useAppStore.getState().layers);
}

function addWmsLayer(app: GeoLibreAppAPI): NonNullable<GeoLibreAppAPI["addWmsLayer"]> {
  if (!app.addWmsLayer) throw new Error("This host cannot add WMS layers.");
  return (name, options) => app.addWmsLayer!(name, options);
}

/**
 * Add a catalog layer as an overlay on top of the project's layers. Adding a
 * layer that is already an overlay returns the existing one.
 *
 * @returns The layer id.
 */
export function addTicinoWmsOverlay(
  app: GeoLibreAppAPI,
  catalog: TicinoWmsCatalog,
  node: TicinoWmsLayerNode,
): string {
  const existing = storedLayers().find(
    (layer) => layer.role === "overlay" && layer.layerName === node.name,
  );
  if (existing) return existing.id;
  return addWmsLayer(app)(node.title, ticinoWmsLayerOptions(catalog, node, "overlay"));
}

/**
 * Make a catalog layer the Ticino basemap: it goes beneath every project layer
 * and replaces the previous Ticino basemap, so only one is ever active.
 *
 * @returns The layer id.
 */
export function setTicinoWmsBasemap(
  app: GeoLibreAppAPI,
  catalog: TicinoWmsCatalog,
  node: TicinoWmsLayerNode,
): string {
  const add = addWmsLayer(app);
  const options = ticinoWmsLayerOptions(catalog, node, "basemap");
  const current = storedLayers().filter((layer) => layer.role === "basemap");
  const kept = current.find((layer) => layer.layerName === node.name);
  for (const layer of current) {
    if (layer !== kept) app.removeLayer?.(layer.id);
  }
  if (kept) return kept.id;
  const bottomLayerId = useAppStore.getState().layers[0]?.id;
  return add(node.title, {
    ...options,
    ...(bottomLayerId ? { beforeLayerId: bottomLayerId } : {}),
  });
}

/** Remove the catalog's layers with this layer name and role. */
export function removeTicinoWmsLayers(
  app: GeoLibreAppAPI,
  filter: { role: "overlay" | "basemap"; layerName?: string },
): void {
  for (const layer of storedLayers()) {
    if (layer.role !== filter.role) continue;
    if (filter.layerName !== undefined && layer.layerName !== filter.layerName) continue;
    app.removeLayer?.(layer.id);
  }
}

/** The translated message for a failed catalog load. */
export function ticinoCatalogErrorMessage(error: unknown, translate: PluginTranslate = t): string {
  if (error instanceof TicinoWmsCatalogError) {
    switch (error.kind) {
      case "timeout":
        return translate(
          "errorTimeout",
          "The service did not answer within 30 seconds. It may be overloaded or unreachable from this network.",
        );
      case "http":
        return translate("errorHttp", "The service answered with HTTP status {{status}}.", {
          status: error.status ?? "",
        });
      case "exception":
        return translate("errorException", "The service reported an error: {{message}}", {
          message: error.message,
        });
      case "invalid":
        return translate(
          "errorInvalid",
          "The service did not return a valid WMS capabilities document.",
        );
      case "network":
        break;
    }
  }
  return translate(
    "errorNetwork",
    "The service could not be reached. Check the network connection and that wms.geo.ti.ch is not blocked by a firewall or proxy.",
  );
}

const styles = {
  panel:
    "display:flex;flex-direction:column;gap:8px;padding:8px;height:100%;box-sizing:border-box;" +
    "font-size:12px;color:hsl(var(--foreground));min-height:0;",
  muted: "font-size:11px;color:hsl(var(--muted-foreground));line-height:1.4;margin:0;",
  notice:
    "display:flex;flex-direction:column;gap:4px;padding:8px;border:1px solid hsl(var(--border));" +
    "border-radius:6px;background:hsl(var(--muted));line-height:1.4;",
  noticeTitle: "font-weight:600;margin:0;font-size:12px;",
  links: "display:flex;gap:10px;flex-wrap:wrap;",
  link: "color:hsl(var(--primary));text-decoration:underline;cursor:pointer;",
  row: "display:flex;gap:6px;align-items:center;flex-wrap:wrap;",
  input:
    "min-width:0;flex:1;padding:6px 8px;border:1px solid hsl(var(--border));border-radius:6px;" +
    "background:hsl(var(--background));color:hsl(var(--foreground));",
  label: "font-weight:600;",
  button:
    "padding:3px 8px;border:1px solid hsl(var(--border));border-radius:5px;cursor:pointer;" +
    "background:hsl(var(--background));color:hsl(var(--foreground));font-size:11px;",
  pressed:
    "padding:3px 8px;border:1px solid hsl(var(--primary));border-radius:5px;cursor:pointer;" +
    "background:hsl(var(--primary));color:hsl(var(--primary-foreground));font-size:11px;",
  error:
    "display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid hsl(var(--destructive));" +
    "border-radius:6px;color:hsl(var(--destructive));",
  tree: "list-style:none;margin:0;padding:0;overflow:auto;flex:1;min-height:0;",
  subtree: "list-style:none;margin:0;padding:0;padding-inline-start:14px;",
  item: "margin:0;padding:0;",
  node:
    "display:flex;gap:4px;align-items:flex-start;padding:4px 2px;" +
    "border-bottom:1px solid hsl(var(--border));",
  disclosure:
    "flex:0 0 20px;width:20px;height:20px;padding:0;border:0;background:transparent;" +
    "color:hsl(var(--foreground));cursor:pointer;line-height:20px;",
  spacer: "flex:0 0 20px;",
  body: "display:flex;flex-direction:column;gap:3px;min-width:0;flex:1;",
  title: "font-weight:600;line-height:1.3;overflow-wrap:anywhere;",
  meta: "font-size:10px;color:hsl(var(--muted-foreground));overflow-wrap:anywhere;",
  actions: "display:flex;gap:4px;flex-wrap:wrap;",
} as const;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  cssText?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cssText) node.style.cssText = cssText;
  return node;
}

function externalLink(app: GeoLibreAppAPI, url: string, text: string): HTMLAnchorElement {
  const link = element("a", text, styles.link);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.addEventListener("click", (event) => {
    // The desktop webview must hand external pages to the system browser.
    if (!app.openExternalUrl) return;
    event.preventDefault();
    app.openExternalUrl(url);
  });
  return link;
}

/**
 * Build the panel inside `container`. Returns its disposer.
 *
 * Plain DOM, as every built-in panel is: the plugin package has no React. Text
 * from the service (titles, abstracts, access constraints) only ever reaches
 * `textContent` or attributes, never markup.
 */
function buildPanel(app: GeoLibreAppAPI, container: HTMLElement): () => void {
  container.replaceChildren();
  const panel = element("div", undefined, styles.panel);
  const hint = element(
    "p",
    t(
      "hint",
      "Live catalog of the Canton Ticino WMS. Add any number of layers as overlays, or choose one as the Ticino basemap: it goes beneath every other layer, and only one is active at a time.",
    ),
    styles.muted,
  );

  const notice = element("section", undefined, styles.notice);
  notice.setAttribute("aria-labelledby", "ticino-geoservices-conditions-title");
  notice.hidden = true;

  const basemapRow = element("div", undefined, styles.row);
  basemapRow.hidden = true;

  const searchId = "ticino-geoservices-search";
  const searchLabel = element("label", t("searchLabel", "Search layers"), styles.label);
  searchLabel.setAttribute("for", searchId);
  const search = element("input", undefined, styles.input);
  search.id = searchId;
  search.type = "search";
  search.placeholder = t("searchPlaceholder", "Title, layer code or description");
  search.value = searchQuery;
  search.autocomplete = "off";
  const searchRow = element("div", undefined, styles.row);
  searchRow.append(searchLabel, search);

  const status = element("p", undefined, styles.muted);
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const errorBox = element("div", undefined, styles.error);
  errorBox.setAttribute("role", "alert");
  errorBox.hidden = true;

  const tree = element("ul", undefined, styles.tree);
  tree.setAttribute("aria-label", t("treeLabel", "Ticino WMS layers"));

  panel.append(hint, notice, basemapRow, searchRow, status, errorBox, tree);
  container.append(panel);

  // Every rendered row registers how to refresh its buttons, so a layer added
  // or removed elsewhere (the Layers panel, undo, a project load) updates them.
  const rowUpdaters = new Set<() => void>();
  let actionMessage = "";

  const announce = (message: string) => {
    actionMessage = message;
    status.textContent = message;
  };

  const runAction = (action: () => string) => {
    try {
      announce(action());
    } catch (error) {
      console.error("[GeoLibre] Ticino WMS action failed.", error);
      announce(
        t("actionError", "The layer could not be changed: {{message}}", {
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  };

  const renderNotice = (catalog: TicinoWmsCatalog) => {
    const title = element("h3", t("conditionsTitle", "Access conditions"), styles.noticeTitle);
    title.id = "ticino-geoservices-conditions-title";
    const lines: HTMLElement[] = [];
    if (catalog.accessConstraints) {
      lines.push(
        element(
          "p",
          t("accessConstraints", "The service declares the access constraint: “{{text}}”.", {
            text: catalog.accessConstraints,
          }),
          "margin:0;",
        ),
      );
    }
    if (catalog.fees) {
      lines.push(
        element("p", t("fees", "Fees: {{text}}", { text: catalog.fees }), "margin:0;"),
      );
    }
    lines.push(
      element(
        "p",
        t(
          "termsSummary",
          "The canton's terms of use make publicly accessible geodata (access level A) free to use and require citing the source; datasets with restricted access (levels B and C) have their own conditions, and excessive use may be limited. Check the conditions before publishing or reusing the data.",
        ),
        "margin:0;",
      ),
      element(
        "p",
        t("attribution", "Required source reference: {{text}}", { text: TICINO_WMS_ATTRIBUTION }),
        "margin:0;",
      ),
    );
    const links = element("div", undefined, styles.links);
    links.append(
      externalLink(app, TICINO_WMS_TERMS_URL, t("termsLink", "Terms of use")),
      externalLink(
        app,
        TICINO_WMS_DOCUMENTATION_URL,
        t("documentationLink", "Service documentation"),
      ),
    );
    notice.replaceChildren(title, ...lines, links);
    notice.hidden = false;
  };

  const renderBasemapRow = () => {
    const basemaps = storedLayers().filter((layer) => layer.role === "basemap");
    const layers = useAppStore.getState().layers;
    if (basemaps.length === 0) {
      basemapRow.replaceChildren(
        element("span", t("noBasemap", "No Ticino basemap selected."), styles.muted),
      );
    } else {
      const names = basemaps
        .map((stored) => layers.find((layer) => layer.id === stored.id)?.name ?? stored.layerName)
        .join(", ");
      const remove = element("button", t("removeBasemap", "Remove basemap"), styles.button);
      remove.type = "button";
      remove.addEventListener("click", () =>
        runAction(() => {
          removeTicinoWmsLayers(app, { role: "basemap" });
          return t("basemapRemoved", "The Ticino basemap was removed.");
        }),
      );
      basemapRow.replaceChildren(
        element("span", t("currentBasemap", "Ticino basemap: {{title}}", { title: names })),
        remove,
      );
    }
    basemapRow.hidden = catalogState.status !== "ready" && basemaps.length === 0;
  };

  const renderRow = (
    catalog: TicinoWmsCatalog,
    node: TicinoWmsLayerNode,
    level: number,
    expanded: Set<string>,
  ): HTMLLIElement => {
    const item = element("li", undefined, styles.item);
    const row = element("div", undefined, styles.node);
    const childListId = `ticino-geoservices-children-${node.id}`;
    let childList: HTMLUListElement | null = null;

    if (node.children.length > 0) {
      const disclosure = element("button", undefined, styles.disclosure);
      disclosure.type = "button";
      disclosure.setAttribute("aria-controls", childListId);
      const sync = () => {
        const open = expanded.has(node.id);
        disclosure.textContent = open ? "▾" : "▸";
        disclosure.setAttribute("aria-expanded", String(open));
        disclosure.setAttribute(
          "aria-label",
          open
            ? t("collapse", "Hide the sublayers of {{title}}", { title: node.title })
            : t("expand", "Show the sublayers of {{title}}", { title: node.title }),
        );
        if (open && !childList) {
          childList = element("ul", undefined, styles.subtree);
          childList.id = childListId;
          for (const child of node.children) {
            childList.append(renderRow(catalog, child, level + 1, expanded));
          }
          item.append(childList);
        } else if (!open && childList) {
          childList.remove();
          childList = null;
        }
      };
      disclosure.addEventListener("click", () => {
        if (expanded.has(node.id)) expanded.delete(node.id);
        else expanded.add(node.id);
        sync();
      });
      row.append(disclosure);
      // The row is prepended below, so the child list ends up after it.
      sync();
    } else {
      row.append(element("span", undefined, styles.spacer));
    }

    const body = element("div", undefined, styles.body);
    const title = element("span", node.title, styles.title);
    if (node.abstract) title.title = node.abstract;
    const meta: string[] = [];
    if (node.name) meta.push(node.name);
    if (node.children.length > 0) {
      meta.push(
        t("groupMeta", "group of {{count}} sublayers", { count: node.children.length }),
      );
    }
    if (node.name) {
      meta.push(
        node.queryable
          ? t("queryable", "queryable")
          : t("notQueryable", "not queryable"),
      );
    }
    body.append(title, element("span", meta.join(" · "), styles.meta));

    const reason = ticinoWmsUnavailableReason(node);
    if (reason === "crs-unsupported") {
      body.append(
        element(
          "span",
          t("crsUnsupported", "Not offered in EPSG:3857, so it cannot be drawn on this map."),
          styles.meta,
        ),
      );
    } else if (!reason) {
      const actions = element("div", undefined, styles.actions);
      const overlay = element("button");
      overlay.type = "button";
      const basemap = element("button");
      basemap.type = "button";
      const update = () => {
        const stored = storedLayers().filter((layer) => layer.layerName === node.name);
        const isOverlay = stored.some((layer) => layer.role === "overlay");
        const isBasemap = stored.some((layer) => layer.role === "basemap");
        overlay.textContent = isOverlay ? t("overlayOn", "Overlay ✓") : t("overlayOff", "Add");
        overlay.style.cssText = isOverlay ? styles.pressed : styles.button;
        overlay.setAttribute("aria-pressed", String(isOverlay));
        overlay.setAttribute(
          "aria-label",
          t("overlayAria", "Show {{title}} as an overlay", { title: node.title }),
        );
        basemap.textContent = isBasemap
          ? t("basemapOn", "Basemap ✓")
          : t("basemapOff", "Use as basemap");
        basemap.style.cssText = isBasemap ? styles.pressed : styles.button;
        basemap.setAttribute("aria-pressed", String(isBasemap));
        basemap.setAttribute(
          "aria-label",
          t("basemapAria", "Use {{title}} as the Ticino basemap", { title: node.title }),
        );
      };
      overlay.addEventListener("click", () =>
        runAction(() => {
          const isOverlay = storedLayers().some(
            (layer) => layer.role === "overlay" && layer.layerName === node.name,
          );
          if (isOverlay) {
            removeTicinoWmsLayers(app, { role: "overlay", layerName: node.name ?? "" });
            return t("overlayRemoved", "Removed {{title}}.", { title: node.title });
          }
          addTicinoWmsOverlay(app, catalog, node);
          return t("overlayAdded", "Added {{title}} as an overlay.", { title: node.title });
        }),
      );
      basemap.addEventListener("click", () =>
        runAction(() => {
          const isBasemap = storedLayers().some(
            (layer) => layer.role === "basemap" && layer.layerName === node.name,
          );
          if (isBasemap) {
            removeTicinoWmsLayers(app, { role: "basemap" });
            return t("basemapRemoved", "The Ticino basemap was removed.");
          }
          setTicinoWmsBasemap(app, catalog, node);
          return t("basemapSet", "{{title}} is now the Ticino basemap.", { title: node.title });
        }),
      );
      update();
      rowUpdaters.add(update);
      actions.append(overlay, basemap);
      body.append(actions);
    }
    row.append(body);
    item.prepend(row);
    return item;
  };

  const renderTree = () => {
    rowUpdaters.clear();
    tree.replaceChildren();
    if (catalogState.status !== "ready") return;
    const { catalog } = catalogState;
    const query = searchQuery.trim();
    const result = searchTicinoWmsLayers(catalog.layers, query);
    // A search opens the groups that lead to its matches without touching
    // the groups the user opened while browsing.
    const expanded = query ? new Set([...result.expandedIds]) : expandedIds;
    for (const node of result.layers) tree.append(renderRow(catalog, node, 1, expanded));
    if (actionMessage) return;
    status.textContent = query
      ? result.matchCount === 0
        ? t("noResults", "No layers match “{{query}}”.", { query })
        : t("results", "{{count}} matching layers.", { count: result.matchCount })
      : t("loaded", "Service available: {{count}} layers.", { count: catalog.namedLayerCount });
  };

  const render = () => {
    errorBox.hidden = true;
    errorBox.replaceChildren();
    if (catalogState.status === "loading" || catalogState.status === "idle") {
      notice.hidden = true;
      search.disabled = true;
      actionMessage = "";
      status.textContent = t("loading", "Loading the catalog from wms.geo.ti.ch…");
      tree.replaceChildren();
      rowUpdaters.clear();
    } else if (catalogState.status === "error") {
      notice.hidden = true;
      search.disabled = true;
      actionMessage = "";
      status.textContent = "";
      tree.replaceChildren();
      rowUpdaters.clear();
      const retry = element("button", t("retry", "Retry"), styles.button);
      retry.type = "button";
      retry.style.alignSelf = "flex-start";
      retry.addEventListener("click", () => loadCatalog(app, true));
      errorBox.append(
        element(
          "p",
          t("errorTitle", "The Ticino WMS catalog could not be loaded."),
          "margin:0;font-weight:600;",
        ),
        element("p", ticinoCatalogErrorMessage(catalogState.error), "margin:0;"),
        retry,
      );
      errorBox.hidden = false;
    } else {
      search.disabled = false;
      renderNotice(catalogState.catalog);
      renderTree();
    }
    renderBasemapRow();
  };

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  const onSearch = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchQuery = search.value;
      actionMessage = "";
      renderTree();
    }, 200);
  };
  search.addEventListener("input", onSearch);

  const unsubscribeStore = useAppStore.subscribe((state, previous) => {
    if (state.layers === previous.layers) return;
    for (const update of rowUpdaters) update();
    renderBasemapRow();
  });
  catalogListeners.add(render);
  render();
  loadCatalog(app);
  if (catalogState.status === "ready") search.focus();

  return () => {
    clearTimeout(searchTimer);
    search.removeEventListener("input", onSearch);
    unsubscribeStore();
    catalogListeners.delete(render);
    rowUpdaters.clear();
    container.replaceChildren();
  };
}

export const ticinoGeoservicesPlugin: GeoLibrePlugin = {
  ...builtInPluginProperties("geolibre-ticino-geoservices"),

  // The host collapses panels opened during project restoration; interactive
  // activation opens it so enabling the plugin never appears to do nothing.
  activate: (app: GeoLibreAppAPI) => {
    if (!app.registerRightPanel || !app.openRightPanel) return false;
    appRef = app;
    let dispose: (() => void) | null = null;
    unregisterPanel = app.registerRightPanel({
      id: TICINO_GEOSERVICES_PANEL_ID,
      title: pluginDisplayTitle(app, TICINO_GEOSERVICES_PLUGIN_ID, "Ticino Geoservices"),
      dock: "replace-style",
      defaultWidth: 360,
      render: (container) => {
        const build = () => {
          dispose?.();
          dispose = buildPanel(app, container);
        };
        rebuildPanel = build;
        build();
        return () => {
          dispose?.();
          dispose = null;
          if (rebuildPanel === build) rebuildPanel = null;
        };
      },
    });
    if (!app.openRightPanel(TICINO_GEOSERVICES_PANEL_ID)) {
      unregisterPanel();
      unregisterPanel = null;
      appRef = null;
      return false;
    }
    unsubscribeLocale = app.onLocaleChange?.(() => rebuildPanel?.()) ?? null;
  },
  deactivate: (app: GeoLibreAppAPI) => {
    loadController?.abort();
    loadController = null;
    if (catalogState.status === "loading") catalogState = { status: "idle" };
    unsubscribeLocale?.();
    unsubscribeLocale = null;
    app.closeRightPanel?.(TICINO_GEOSERVICES_PANEL_ID);
    unregisterPanel?.();
    unregisterPanel = null;
    rebuildPanel = null;
    appRef = null;
  },
};

/** Test-only: forget the session's catalog, search and expanded groups. */
export function __resetTicinoGeoservicesForTests(): void {
  loadController?.abort();
  loadController = null;
  catalogState = { status: "idle" };
  catalogListeners.clear();
  searchQuery = "";
  expandedIds.clear();
}

export default ticinoGeoservicesPlugin;

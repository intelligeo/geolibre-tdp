/**
 * The Canton Ticino WMS catalog (https://wms.geo.ti.ch/service), read live
 * from its GetCapabilities document. Pure functions only: the plugin panel
 * (`geolibre-ticino-geoservices.ts`) supplies the bytes and the DOM.
 *
 * The catalog keeps the service's layer hierarchy and applies the WMS 1.3.0
 * inheritance rules (OGC 06-042, table 7): CRS codes add up from the
 * ancestors, `EX_GeographicBoundingBox` and the `queryable` attribute are
 * replaced by the nearest layer that declares them, and `queryable` defaults
 * to false. A `<Layer>` with a `<Name>` is requestable even when it also
 * groups child layers; requesting it draws its whole group.
 */
import type { GeoLibreWmsLayerOptions } from "../types";

export const TICINO_WMS_ENDPOINT = "https://wms.geo.ti.ch/service";
export const TICINO_WMS_VERSION = "1.3.0";
export const TICINO_WMS_CAPABILITIES_URL = `${TICINO_WMS_ENDPOINT}?service=WMS&version=${TICINO_WMS_VERSION}&REQUEST=GetCapabilities`;
export const TICINO_WMS_DOCUMENTATION_URL = "https://www4.ti.ch/index.php?id=112581";
export const TICINO_WMS_TERMS_URL =
  "https://www4.ti.ch/dt/sg/sai/ugeo/temi/geoportale-ticino/geoportale/condizioni-utilizzo";
/** The source reference the canton's terms of use make mandatory. */
export const TICINO_WMS_ATTRIBUTION = "Fonte: Amministrazione cantonale - Canton Ticino";
/** `metadata.sourceKind` of the layers this catalog adds. */
export const TICINO_WMS_SOURCE_KIND = "ticino-wms";
/** The CRS the tiles are requested in: the one every 2D and 3D renderer can draw. */
export const TICINO_WMS_TILE_CRS = "EPSG:3857";
/** How long a capabilities request may take before it is reported as timed out. */
export const TICINO_WMS_TIMEOUT_MS = 30_000;

export type TicinoWmsRole = "overlay" | "basemap";

export interface TicinoWmsLayerNode {
  /** Position in the tree (`"3.0.2"`), unique within one catalog. */
  id: string;
  /** The `LAYERS` value, or null for a pure grouping layer. */
  name: string | null;
  title: string;
  abstract: string;
  /** Effective `queryable`, inherited from the nearest ancestor that sets it. */
  queryable: boolean;
  /** Effective CRS codes (own plus inherited), upper-cased. */
  crs: string[];
  /** Effective extent as `[west, south, east, north]` in WGS84 degrees. */
  bounds: [number, number, number, number] | null;
  /** Titles of the ancestors below the root layer, outermost first. */
  path: string[];
  children: TicinoWmsLayerNode[];
}

export interface TicinoWmsCatalog {
  version: string;
  title: string;
  abstract: string;
  /** `<Fees>` as published, empty when absent. */
  fees: string;
  /** `<AccessConstraints>` as published, empty when absent or "none". */
  accessConstraints: string;
  /** GetMap/GetFeatureInfo endpoint, without operation parameters. */
  endpoint: string;
  getMapFormats: string[];
  featureInfoFormats: string[];
  /** Top-level layers: the root layer's children, or the root itself when named. */
  layers: TicinoWmsLayerNode[];
  /** How many requestable layers the catalog holds. */
  namedLayerCount: number;
}

export type TicinoWmsErrorKind = "network" | "timeout" | "http" | "invalid" | "exception";

/** A capabilities request that failed, classified for the panel's message. */
export class TicinoWmsCatalogError extends Error {
  readonly kind: TicinoWmsErrorKind;
  readonly status?: number;

  constructor(kind: TicinoWmsErrorKind, message: string, status?: number) {
    super(message);
    this.name = "TicinoWmsCatalogError";
    this.kind = kind;
    if (status !== undefined) this.status = status;
  }
}

function childElements(element: Element, localName: string): Element[] {
  return Array.from(element.children).filter((child) => child.localName === localName);
}

function childText(element: Element | null | undefined, localName: string): string {
  if (!element) return "";
  const child = childElements(element, localName)[0];
  return (child?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function href(element: Element | undefined): string {
  if (!element) return "";
  return (
    element.getAttributeNS("http://www.w3.org/1999/xlink", "href") ??
    element.getAttribute("xlink:href") ??
    ""
  ).trim();
}

function ownCrs(layer: Element): string[] {
  const codes: string[] = [];
  for (const child of Array.from(layer.children)) {
    // 1.3.0 names it CRS; a 1.1.1 answer uses SRS, possibly space-separated.
    if (child.localName !== "CRS" && child.localName !== "SRS") continue;
    for (const code of (child.textContent ?? "").trim().split(/\s+/)) {
      if (code) codes.push(code.toUpperCase());
    }
  }
  return codes;
}

function ownQueryable(layer: Element): boolean | undefined {
  const value = layer.getAttribute("queryable")?.trim().toLowerCase();
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return undefined;
}

function ownBounds(layer: Element): [number, number, number, number] | null {
  const box = childElements(layer, "EX_GeographicBoundingBox")[0];
  if (box) {
    const values = [
      "westBoundLongitude",
      "southBoundLatitude",
      "eastBoundLongitude",
      "northBoundLatitude",
    ].map((name) => Number(childText(box, name)));
    return validBounds(values);
  }
  // WMS 1.1.1 spelling of the same extent.
  const legacy = childElements(layer, "LatLonBoundingBox")[0];
  if (legacy) {
    return validBounds(
      ["minx", "miny", "maxx", "maxy"].map((name) => Number(legacy.getAttribute(name))),
    );
  }
  return null;
}

function validBounds(values: number[]): [number, number, number, number] | null {
  const [west, south, east, north] = values;
  if (!values.every(Number.isFinite)) return null;
  if (west < -180 || east > 180 || south < -90 || north > 90) return null;
  if (west >= east || south >= north) return null;
  return [west, south, east, north];
}

/**
 * The service's own operation URL when it stays on the expected host, so a
 * capabilities document cannot point GetMap somewhere else; the documented
 * endpoint otherwise.
 */
function operationEndpoint(operation: Element | undefined): string {
  const get = operation
    ? Array.from(operation.getElementsByTagNameNS("*", "Get"))[0]
    : undefined;
  const resource = get ? childElements(get, "OnlineResource")[0] : undefined;
  const advertised = href(resource);
  try {
    const url = new URL(advertised);
    const expected = new URL(TICINO_WMS_ENDPOINT);
    if (url.protocol !== "https:" || url.host !== expected.host) return TICINO_WMS_ENDPOINT;
    url.hash = "";
    return url.toString().replace(/[?&]+$/, "");
  } catch {
    return TICINO_WMS_ENDPOINT;
  }
}

function exceptionText(root: Element): string {
  return (root.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
}

/**
 * Parse a WMS GetCapabilities document into the hierarchical catalog.
 *
 * @param xmlText - The capabilities XML.
 * @returns The catalog.
 * @throws TicinoWmsCatalogError (`exception`) for a service exception report,
 *   (`invalid`) for anything that is not a WMS capabilities document.
 */
export function parseTicinoWmsCapabilities(xmlText: string): TicinoWmsCatalog {
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  const root = doc.documentElement;
  if (!root || doc.getElementsByTagName("parsererror").length > 0) {
    throw new TicinoWmsCatalogError("invalid", "The capabilities document is not valid XML.");
  }
  if (/^(ServiceExceptionReport|ServiceException|ExceptionReport)$/.test(root.localName)) {
    throw new TicinoWmsCatalogError("exception", exceptionText(root));
  }
  if (root.localName !== "WMS_Capabilities" && root.localName !== "WMT_MS_Capabilities") {
    throw new TicinoWmsCatalogError("invalid", "The response is not a WMS capabilities document.");
  }

  const service = childElements(root, "Service")[0];
  const capability = childElements(root, "Capability")[0];
  const request = capability ? childElements(capability, "Request")[0] : undefined;
  const getMap = request ? childElements(request, "GetMap")[0] : undefined;
  const getFeatureInfo = request ? childElements(request, "GetFeatureInfo")[0] : undefined;
  const formats = (operation: Element | undefined) =>
    operation
      ? childElements(operation, "Format")
          .map((format) => (format.textContent ?? "").trim())
          .filter(Boolean)
      : [];

  const accessConstraints = childText(service, "AccessConstraints");
  const fees = childText(service, "Fees");
  let namedLayerCount = 0;

  const buildNode = (
    layer: Element,
    id: string,
    path: string[],
    inherited: {
      crs: string[];
      queryable: boolean | undefined;
      bounds: TicinoWmsLayerNode["bounds"];
    },
  ): TicinoWmsLayerNode => {
    const name = childText(layer, "Name") || null;
    if (name) namedLayerCount += 1;
    const title = childText(layer, "Title") || name || id;
    const crs = [...new Set([...inherited.crs, ...ownCrs(layer)])];
    const queryable = ownQueryable(layer) ?? inherited.queryable;
    const bounds = ownBounds(layer) ?? inherited.bounds;
    const childPath = [...path, title];
    return {
      id,
      name,
      title,
      abstract: childText(layer, "Abstract"),
      queryable: queryable ?? false,
      crs,
      bounds,
      path,
      children: childElements(layer, "Layer").map((child, index) =>
        buildNode(child, `${id}.${index}`, childPath, { crs, queryable, bounds }),
      ),
    };
  };

  const topLayers = capability ? childElements(capability, "Layer") : [];
  const layers: TicinoWmsLayerNode[] = [];
  topLayers.forEach((rootLayer, rootIndex) => {
    const rootNode = buildNode(rootLayer, String(rootIndex), [], {
      crs: [],
      queryable: undefined,
      bounds: null,
    });
    // An unnamed root only groups the service's layers; its title repeats
    // the service title, so its children are shown at the top level.
    if (rootNode.name) layers.push(rootNode);
    else layers.push(...rootNode.children.map(dropRootPath));
  });

  return {
    version: root.getAttribute("version")?.trim() || TICINO_WMS_VERSION,
    title: childText(service, "Title"),
    abstract: childText(service, "Abstract"),
    fees: /^none$/i.test(fees) ? "" : fees,
    accessConstraints: /^none$/i.test(accessConstraints) ? "" : accessConstraints,
    endpoint: operationEndpoint(getMap),
    getMapFormats: formats(getMap),
    featureInfoFormats: formats(getFeatureInfo),
    layers,
    namedLayerCount,
  };
}

/** Strip the unnamed root's title from the descendants' breadcrumb. */
function dropRootPath(node: TicinoWmsLayerNode): TicinoWmsLayerNode {
  return {
    ...node,
    path: node.path.slice(1),
    children: node.children.map(dropRootPath),
  };
}

/** Lower-cased text without diacritics, so "citta" finds "città". */
export function normalizeSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase();
}

export interface TicinoWmsSearchResult {
  /** The matching nodes and their ancestors, in catalog order. */
  layers: TicinoWmsLayerNode[];
  /** Ids of the ancestors to expand so every match is visible. */
  expandedIds: Set<string>;
  /** How many nodes matched the query themselves. */
  matchCount: number;
}

/**
 * Filter the tree by a text query, keeping the hierarchy: a node stays when
 * its title, layer name or abstract contains every word of the query, or when
 * one of its descendants does. A matching node keeps its whole subtree.
 *
 * @param layers - The catalog's top-level layers.
 * @param query - Free text; an empty query returns the tree unchanged.
 */
export function searchTicinoWmsLayers(
  layers: TicinoWmsLayerNode[],
  query: string,
): TicinoWmsSearchResult {
  const words = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  const expandedIds = new Set<string>();
  if (words.length === 0) return { layers, expandedIds, matchCount: 0 };
  let matchCount = 0;
  const visit = (node: TicinoWmsLayerNode): TicinoWmsLayerNode | null => {
    const haystack = normalizeSearchText(`${node.title} ${node.name ?? ""} ${node.abstract}`);
    if (words.every((word) => haystack.includes(word))) {
      matchCount += 1;
      return node;
    }
    const children = node.children
      .map(visit)
      .filter((child): child is TicinoWmsLayerNode => child !== null);
    if (children.length === 0) return null;
    expandedIds.add(node.id);
    return { ...node, children };
  };
  const filtered = layers
    .map(visit)
    .filter((node): node is TicinoWmsLayerNode => node !== null);
  return { layers: filtered, expandedIds, matchCount };
}

/** Why a node cannot be added, or null when it can. */
export type TicinoWmsUnavailableReason = "not-requestable" | "crs-unsupported";

export function ticinoWmsUnavailableReason(
  node: TicinoWmsLayerNode,
): TicinoWmsUnavailableReason | null {
  if (!node.name) return "not-requestable";
  // Every renderer draws WMS tiles from a Web Mercator BBOX; the desktop tile
  // protocol could reproject other CRSs, but the web build and the globe
  // cannot, so a layer without EPSG:3857 is not offered.
  if (!node.crs.includes(TICINO_WMS_TILE_CRS)) return "crs-unsupported";
  return null;
}

/**
 * The `addWmsLayer` options for one catalog layer.
 *
 * EPSG:3857 keeps easting/northing axis order in WMS 1.3.0, so the GetMap and
 * GetFeatureInfo BBOX templates are the same as in 1.1.1; a geographic CRS
 * (EPSG:4326) would need latitude first in 1.3.0.
 *
 * @throws Error when the node cannot be requested (see {@link ticinoWmsUnavailableReason}).
 */
export function ticinoWmsLayerOptions(
  catalog: Pick<TicinoWmsCatalog, "version" | "endpoint" | "getMapFormats" | "accessConstraints">,
  node: TicinoWmsLayerNode,
  role: TicinoWmsRole,
  beforeLayerId?: string,
): GeoLibreWmsLayerOptions {
  const reason = ticinoWmsUnavailableReason(node);
  if (reason || !node.name) throw new Error(`Layer "${node.title}" cannot be added: ${reason}.`);
  const format =
    catalog.getMapFormats.length === 0 || catalog.getMapFormats.includes("image/png")
      ? "image/png"
      : catalog.getMapFormats[0];
  return {
    url: catalog.endpoint,
    layers: node.name,
    styles: "",
    format,
    transparent: true,
    version: catalog.version.startsWith("1.3") ? "1.3.0" : "1.1.1",
    crs: TICINO_WMS_TILE_CRS,
    attribution: TICINO_WMS_ATTRIBUTION,
    ...(node.bounds ? { bounds: node.bounds } : {}),
    // Identify sends no GetFeatureInfo to a layer the service marks queryable="0".
    ...(node.queryable ? {} : { queryable: false }),
    ...(beforeLayerId ? { beforeLayerId } : {}),
    metadata: {
      sourceKind: TICINO_WMS_SOURCE_KIND,
      ticinoWmsLayerName: node.name,
      ticinoWmsRole: role,
      ticinoWmsTitle: node.title,
      ...(node.abstract ? { description: node.abstract } : {}),
      ...(catalog.accessConstraints ? { accessConstraints: catalog.accessConstraints } : {}),
      termsOfUse: TICINO_WMS_TERMS_URL,
      documentation: TICINO_WMS_DOCUMENTATION_URL,
    },
  };
}

/** A store layer this catalog added, as the panel needs it. */
export interface TicinoWmsStoredLayer {
  id: string;
  layerName: string;
  role: TicinoWmsRole;
}

/**
 * The catalog's layers among the project's, read from their metadata, so a
 * reopened project shows its saved choices as active.
 */
export function ticinoWmsStoredLayers(
  layers: ReadonlyArray<{ id: string; type: string; metadata?: Record<string, unknown> }>,
): TicinoWmsStoredLayer[] {
  const stored: TicinoWmsStoredLayer[] = [];
  for (const layer of layers) {
    const metadata = layer.metadata ?? {};
    if (layer.type !== "wms" || metadata.sourceKind !== TICINO_WMS_SOURCE_KIND) continue;
    const layerName = metadata.ticinoWmsLayerName;
    if (typeof layerName !== "string" || !layerName) continue;
    stored.push({
      id: layer.id,
      layerName,
      role: metadata.ticinoWmsRole === "basemap" ? "basemap" : "overlay",
    });
  }
  return stored;
}

function decodeXml(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  // The XML declaration names the encoding; without one XML is UTF-8.
  const head = new TextDecoder("latin1").decode(view.subarray(0, 200));
  const declared = /<\?xml[^>]*encoding=["']([^"']+)["']/i.exec(head)?.[1];
  try {
    return new TextDecoder(declared ?? "utf-8").decode(view);
  } catch {
    return new TextDecoder("utf-8").decode(view);
  }
}

function statusFromError(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === "number") return status;
  const match = /\b(?:HTTP|status)\D{0,3}([1-5]\d\d)\b/i.exec(String((error as Error)?.message));
  return match ? Number(match[1]) : undefined;
}

/**
 * Request and parse the live capabilities.
 *
 * @param fetchBytes - The host's fetch: native HTTP on the desktop, the
 *   webview's `fetch` on the web. Must reject on a non-2xx status.
 * @param options.signal - Aborts the request; the rejection is the abort reason.
 * @param options.timeoutMs - Reject as `timeout` after this long.
 * @throws TicinoWmsCatalogError for every failure but an abort.
 */
export async function loadTicinoWmsCatalog(
  fetchBytes: (url: string) => Promise<ArrayBuffer>,
  options: { signal?: AbortSignal; timeoutMs?: number; url?: string } = {},
): Promise<TicinoWmsCatalog> {
  const { signal, timeoutMs = TICINO_WMS_TIMEOUT_MS, url = TICINO_WMS_CAPABILITIES_URL } = options;
  signal?.throwIfAborted();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const request = fetchBytes(url);
  // A request that loses the race below is left unobserved.
  request.catch(() => undefined);
  let bytes: ArrayBuffer;
  try {
    bytes = await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new TicinoWmsCatalogError("timeout", "The request timed out.")),
          timeoutMs,
        );
        onAbort = () => reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
        signal?.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
  } catch (error) {
    if (error instanceof TicinoWmsCatalogError || signal?.aborted) throw error;
    const status = statusFromError(error);
    if (status !== undefined) {
      throw new TicinoWmsCatalogError("http", `The service answered HTTP ${status}.`, status);
    }
    throw new TicinoWmsCatalogError(
      "network",
      error instanceof Error && error.message ? error.message : "The service could not be reached.",
    );
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
  return parseTicinoWmsCapabilities(decodeXml(bytes));
}

/**
 * A `fetchBytes` over the global `fetch` for hosts without
 * `app.fetchArrayBuffer`: rejects with the status on a non-2xx answer.
 */
export async function fetchArrayBufferOrThrow(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  }
  return response.arrayBuffer();
}

import { fireEvent, render, screen } from "./helpers/dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MapEngine } from "@geolibre/map";
import { createElement, createRef } from "react";

const { BrowserPanel } = await import("../apps/geolibre-desktop/src/components/panels/BrowserPanel");
const { writeUserServices } =
  await import("../apps/geolibre-desktop/src/components/layout/add-data/service-library");
const { OPEN_ADD_DATA_EVENT } =
  await import("../apps/geolibre-desktop/src/components/layout/add-data/open-add-data");

describe("Browser WMS catalogs", () => {
  it("opens a catalog without a selected layer in the WMS form", () => {
    writeUserServices([
      {
        id: "swiss-catalog",
        name: "Swiss WMS catalog",
        category: "Switzerland",
        kind: "wms",
        fields: { endpoint: "https://wms.geo.ti.ch/service", layers: "" },
      },
    ]);
    let detail: { kind?: string; url?: string } | undefined;
    const listener = (event: Event) => {
      detail = (event as CustomEvent<{ kind?: string; url?: string }>).detail;
    };
    window.addEventListener(OPEN_ADD_DATA_EVENT, listener);
    try {
      render(
        createElement(BrowserPanel, {
          mapControllerRef: createRef<MapEngine>(),
          onOpenRecentProject: async () => null,
        }),
      );
      fireEvent.change(screen.getByLabelText("Search data sources"), {
        target: { value: "Swiss WMS catalog" },
      });
      fireEvent.click(screen.getByRole("treeitem", { name: "Swiss WMS catalog" }));
      assert.equal(detail?.kind, "wms");
      assert.equal(detail?.url, "https://wms.geo.ti.ch/service");
    } finally {
      window.removeEventListener(OPEN_ADD_DATA_EVENT, listener);
    }
  });
});
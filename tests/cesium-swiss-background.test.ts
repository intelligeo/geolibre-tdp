import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addSwissImage,
  createSwissBuildings,
  createSwissVegetation,
  SWISS_BUILDINGS_URL,
  SWISS_CREDIT,
  SWISS_IMAGE_URL,
  SWISS_VEGETATION_URL,
} from "../packages/map/src/cesium-swiss-background";

type Cesium = Parameters<typeof addSwissImage>[0];
type Viewer = Parameters<typeof addSwissImage>[1];

describe("Swiss globe background", () => {
  it("places credited Web Mercator imagery below project data", () => {
    let options: Record<string, unknown> = {};
    let index = -1;
    const cesium = {
      WebMercatorTilingScheme: class {},
      Rectangle: { fromDegrees: (...values: number[]) => values },
      UrlTemplateImageryProvider: class {
        errorEvent = { addEventListener: () => {} };
        constructor(value: Record<string, unknown>) {
          options = value;
        }
      },
    } as unknown as Cesium;
    const viewer = {
      imageryLayers: {
        addImageryProvider: (_provider: unknown, position: number) => {
          index = position;
          return {};
        },
      },
    } as unknown as Viewer;
    addSwissImage(cesium, viewer, 2, () => {});
    assert.equal(index, 2);
    assert.equal(options.url, SWISS_IMAGE_URL);
    assert.equal(options.credit, SWISS_CREDIT);
    assert.equal(options.maximumLevel, 18);
    assert.deepEqual(options.rectangle, [5.140242, 45.398181, 11.47757, 48.230651]);
  });

  it("applies background visibility and opacity and removes the buildings", async () => {
    let url = "";
    let removed = false;
    let listener: ((error: { message: string }) => void) | undefined;
    const tileset = {
      show: true,
      style: null as unknown,
      tileFailed: {
        addEventListener: (callback: (error: { message: string }) => void) => {
          listener = callback;
          return () => { listener = undefined; };
        },
      },
    };
    const cesium = {
      Cesium3DTileset: {
        fromUrl: async (value: string) => {
          url = value;
          return tileset;
        },
      },
      Cesium3DTileStyle: class {
        constructor(public options: { color: string }) {}
      },
    } as unknown as Cesium;
    const viewer = {
      isDestroyed: () => false,
      scene: {
        primitives: {
          add: () => {},
          remove: () => { removed = true; },
        },
        requestRender: () => {},
      },
    } as unknown as Viewer;
    const errors: string[] = [];
    const buildings = createSwissBuildings(cesium, viewer, (message) => errors.push(message));
    buildings.setAppearance(false, 0.4);
    await Promise.resolve();
    assert.equal(url, SWISS_BUILDINGS_URL);
    assert.equal(tileset.show, false);
    assert.deepEqual((tileset.style as { options: unknown }).options, {
      color: "color('white', 0.4)",
    });
    buildings.setAppearance(true, 0.7);
    assert.equal(tileset.show, true);
    listener?.({ message: "tile failed" });
    assert.deepEqual(errors, ["tile failed"]);
    buildings.dispose();
    assert.equal(removed, true);
    assert.equal(listener, undefined);
  });

  it("loads the swisstopo vegetation tileset", async () => {
    let url = "";
    const cesium = {
      Cesium3DTileset: {
        fromUrl: async (value: string) => {
          url = value;
          return {
            show: true,
            tileFailed: { addEventListener: () => () => {} },
          };
        },
      },
      Cesium3DTileStyle: class {
        constructor(_options: { color: string }) {}
      },
    } as unknown as Cesium;
    const viewer = {
      isDestroyed: () => false,
      scene: {
        primitives: { add: () => {}, remove: () => {} },
        requestRender: () => {},
      },
    } as unknown as Viewer;
    const vegetation = createSwissVegetation(cesium, viewer, assert.fail);
    await Promise.resolve();
    assert.equal(url, SWISS_VEGETATION_URL);
    vegetation.dispose();
  });

  it("destroys a tileset that finishes loading after disposal", async () => {
    let resolve!: (value: unknown) => void;
    let destroyed = false;
    const cesium = {
      Cesium3DTileset: {
        fromUrl: () => new Promise((done) => { resolve = done; }),
      },
    } as unknown as Cesium;
    const viewer = { isDestroyed: () => false } as unknown as Viewer;
    const buildings = createSwissBuildings(cesium, viewer, assert.fail);
    buildings.dispose();
    resolve({ destroy: () => { destroyed = true; } });
    await Promise.resolve();
    assert.equal(destroyed, true);
  });
});

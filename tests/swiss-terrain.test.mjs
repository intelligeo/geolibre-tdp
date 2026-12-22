import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import plugin from "../apps/geolibre-desktop/public/plugins/swiss-terrain/index.mjs";

class Event {
  listeners = new Set();
  addEventListener(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  raise(...args) {
    for (const listener of this.listeners) listener(...args);
  }
}

class Element {
  children = [];
  listeners = new Map();
  attributes = {};
  append(...children) { this.children.push(...children); }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, listener) { this.listeners.set(name, listener); }
  removeEventListener(name) { this.listeners.delete(name); }
  remove() { this.removed = true; }
  change(checked) {
    this.checked = checked;
    this.listeners.get("change")();
  }
}

function setup(load = async () => ({ errorEvent: new Event() })) {
  const changed = new Event();
  const original = { name: "original" };
  let current = original;
  const viewer = {
    isDestroyed: () => false,
    get terrainProvider() { return current; },
    set terrainProvider(value) { current = value; changed.raise(); },
  };
  const globe = {
    viewer,
    scene: { terrainProviderChanged: changed },
    Cesium: { CesiumTerrainProvider: { fromUrl: load } },
    requestRender() {},
  };
  let control;
  let container;
  const app = {
    getCesiumScene: () => globe,
    addMapControl(next) {
      control = next;
      container = control.onAdd();
      return true;
    },
    removeMapControl(next) { next.onRemove(); },
  };
  assert.notEqual(plugin.activate(app), false);
  const input = container.children[0].children[0];
  const status = container.children[1];
  return { app, viewer, changed, original, input, status, control };
}

describe("Swiss Terrain external plugin", () => {
  beforeEach(() => { globalThis.document = { createElement: () => new Element() }; });
  afterEach(() => { delete globalThis.document; });

  it("matches its bundle manifest", async () => {
    const manifest = JSON.parse(await readFile(
      new URL("../apps/geolibre-desktop/public/plugins/swiss-terrain/plugin.json", import.meta.url),
      "utf8",
    ));
    assert.equal(manifest.id, plugin.id);
    assert.equal(manifest.version, plugin.version);
    assert.deepEqual(manifest.engines, plugin.engines);
  });

  it("loads the credited service and restores the previous provider", async () => {
    const provider = { errorEvent: new Event() };
    let args;
    const context = setup(async (...received) => { args = received; return provider; });
    context.input.change(true);
    await Promise.resolve();
    assert.deepEqual(args, [
      "https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/",
      { credit: "© swisstopo", requestVertexNormals: true },
    ]);
    assert.equal(context.viewer.terrainProvider, provider);
    assert.equal(context.input.checked, true);
    context.input.change(false);
    assert.equal(context.viewer.terrainProvider, context.original);
    assert.equal(provider.errorEvent.listeners.size, 0);
    plugin.deactivate(context.app);
    assert.equal(context.changed.listeners.size, 0);
  });

  it("does not override a newer terrain choice", async () => {
    const context = setup();
    context.input.change(true);
    await Promise.resolve();
    const other = { name: "other" };
    context.viewer.terrainProvider = other;
    assert.equal(context.input.checked, false);
    plugin.deactivate(context.app);
    assert.equal(context.viewer.terrainProvider, other);
  });

  it("reports tile errors and clears them when another provider takes over", async () => {
    const provider = { errorEvent: new Event() };
    const context = setup(async () => provider);
    const log = console.error;
    console.error = () => {};
    try {
      context.input.change(true);
      await Promise.resolve();
      provider.errorEvent.raise({ message: "tile failed" });
      assert.match(context.status.textContent, /Could not load/);
      context.viewer.terrainProvider = { name: "other" };
      assert.equal(context.status.textContent, "");
      assert.equal(provider.errorEvent.listeners.size, 0);
      plugin.deactivate(context.app);
    } finally {
      console.error = log;
    }
  });

  it("does not apply a late response after cancellation or an external change", async () => {
    let resolve;
    const context = setup(() => new Promise((done) => { resolve = done; }));
    context.input.change(true);
    context.input.change(false);
    resolve({ errorEvent: new Event() });
    await Promise.resolve();
    assert.equal(context.viewer.terrainProvider, context.original);
    plugin.deactivate(context.app);

    let resolveAgain;
    const second = setup(() => new Promise((done) => { resolveAgain = done; }));
    second.input.change(true);
    const other = { name: "other" };
    second.viewer.terrainProvider = other;
    resolveAgain({ errorEvent: new Event() });
    await Promise.resolve();
    assert.equal(second.viewer.terrainProvider, other);
    assert.equal(second.input.checked, false);
    plugin.deactivate(second.app);
  });

  it("cancels a pending load when the control is removed", async () => {
    let resolve;
    const context = setup(() => new Promise((done) => { resolve = done; }));
    context.input.change(true);
    plugin.deactivate(context.app);
    resolve({ errorEvent: new Event() });
    await Promise.resolve();
    assert.equal(context.viewer.terrainProvider, context.original);
    assert.equal(context.changed.listeners.size, 0);
  });

  it("reports loading failures and permits a retry", async () => {
    let attempts = 0;
    const provider = { errorEvent: new Event() };
    const context = setup(async () => {
      if (++attempts === 1) throw new Error("offline");
      return provider;
    });
    const log = console.error;
    console.error = () => {};
    try {
      context.input.change(true);
      await Promise.resolve();
      assert.equal(context.input.checked, false);
      assert.match(context.status.textContent, /Could not load/);
      context.input.change(true);
      await Promise.resolve();
      assert.equal(context.viewer.terrainProvider, provider);
      plugin.deactivate(context.app);
      assert.equal(context.viewer.terrainProvider, context.original);
    } finally {
      console.error = log;
    }
  });
});

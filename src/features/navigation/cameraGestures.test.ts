// Camera ownership: only real user gestures leave follow/overview; the app's own camera moves never do,
// in any event order (the handoff defect: a deferred fit's zoom_changed was taken for a user zoom).
import { describe, expect, it, vi } from "vitest";
import { watchUserGestures } from "./cameraGestures";

function fakeMap() {
  const div = new EventTarget();
  const listeners = new Map<string, Set<() => void>>();
  const map = {
    getDiv: () => div,
    addListener: (name: string, fn: () => void) => {
      const set = listeners.get(name) ?? new Set(); set.add(fn); listeners.set(name, set);
      return { remove: () => set.delete(fn) };
    },
  };
  const fire = (name: string) => listeners.get(name)?.forEach((fn) => fn());
  const dom = (type: string, extra: object = {}) => div.dispatchEvent(Object.assign(new Event(type), extra));
  const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  return { map: map as unknown as google.maps.Map, fire, dom, count };
}

describe("watchUserGestures", () => {
  it("the app's own camera changes never count as the user, whatever the event order", () => {
    const f = fakeMap(); const user = vi.fn();
    watchUserGestures(f.map, user);
    for (const order of [["idle", "zoom_changed", "bounds_changed"], ["zoom_changed", "idle", "zoom_changed", "heading_changed", "tilt_changed"]]) order.forEach(f.fire);
    expect(user).not.toHaveBeenCalled();
  });
  it("drag, wheel, double-click, pinch and keyboard moves are the user", () => {
    const f = fakeMap(); const user = vi.fn();
    watchUserGestures(f.map, user);
    f.fire("dragstart"); f.dom("wheel"); f.dom("dblclick"); f.dom("touchstart", { touches: { length: 2 } }); f.dom("keydown", { key: "ArrowLeft" }); f.dom("keydown", { key: "+" });
    expect(user).toHaveBeenCalledTimes(6);
  });
  it("a one-finger tap or a non-moving key is not a camera gesture", () => {
    const f = fakeMap(); const user = vi.fn();
    watchUserGestures(f.map, user);
    f.dom("touchstart", { touches: { length: 1 } }); f.dom("keydown", { key: "Tab" }); f.dom("click");
    expect(user).not.toHaveBeenCalled();
  });
  it("cleanup detaches everything (remounts and Strict Mode never double-count)", () => {
    const f = fakeMap(); const user = vi.fn();
    watchUserGestures(f.map, user)();
    const stop = watchUserGestures(f.map, user);
    f.fire("dragstart"); f.dom("wheel");
    expect(user).toHaveBeenCalledTimes(2);
    stop();
    f.fire("dragstart"); f.dom("wheel");
    expect(user).toHaveBeenCalledTimes(2);
    expect(f.count()).toBe(0);
  });
});

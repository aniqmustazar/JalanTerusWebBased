// Keys Google Maps uses to pan/zoom from the keyboard.
const MOVE_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "+", "-", "=", "_", "PageUp", "PageDown", "Home", "End"]);

/**
 * Calls onUserMove only for real user gestures (drag, wheel, double-click, pinch, keyboard). Camera changes made by
 * the app itself never count, whatever order zoom/idle events arrive in (e.g. a fit deferred until the map is ready).
 */
export function watchUserGestures(map: google.maps.Map, onUserMove: () => void): () => void {
  const div = map.getDiv();
  const opts = { capture: true, passive: true } as const;
  const any = () => onUserMove();
  const touch = (e: Event) => { if ((e as TouchEvent).touches?.length > 1) onUserMove(); };
  const key = (e: Event) => { if (MOVE_KEYS.has((e as KeyboardEvent).key)) onUserMove(); };
  const drag = map.addListener("dragstart", any);
  div.addEventListener("wheel", any, opts);
  div.addEventListener("dblclick", any, opts);
  div.addEventListener("touchstart", touch, opts);
  div.addEventListener("keydown", key, opts);
  return () => {
    drag.remove();
    div.removeEventListener("wheel", any, opts);
    div.removeEventListener("dblclick", any, opts);
    div.removeEventListener("touchstart", touch, opts);
    div.removeEventListener("keydown", key, opts);
  };
}

"use client";
import { useMapsLibrary } from "@vis.gl/react-google-maps";
import { useEffect, useId, useRef, useState } from "react";
import type { Place } from "@shared/types";
import { Notice } from "@/components/ui";
import { publicEnv } from "@/lib/config/env";

interface Suggestion { id: string; text: string; prediction: google.maps.places.PlacePrediction }

/**
 * Places API (New) autocomplete through the Maps JavaScript API (browser key). Accessible combobox.
 * Typing is for setup/passengers; drivers should search only when safely stopped.
 */
type Props = { label: string; onSelect: (p: Place) => void; near?: { lat: number; lng: number } | null };

export function PlaceSearch(props: Props) {
  if (!publicEnv.mapsApiKey) return <Notice tone="wait" title="Place search needs NEXT_PUBLIC_GOOGLE_MAPS_API_KEY">See the Google Maps setup guide.</Notice>;
  return <PlaceSearchInner {...props} />;
}

function PlaceSearchInner({ label, onSelect, near }: Props) {
  // Rounded so small GPS jitter does not restart searches.
  const nearLat = near ? Math.round(near.lat * 100) / 100 : null;
  const nearLng = near ? Math.round(near.lng * 100) / 100 : null;
  const places = useMapsLibrary("places");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const token = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const id = useId();

  useEffect(() => {
    if (!places || query.trim().length < 3) { setItems([]); return; }
    token.current ??= new places.AutocompleteSessionToken();
    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        const res = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query, sessionToken: token.current!, includedRegionCodes: ["my"],
          ...(nearLat !== null && nearLng !== null ? { origin: { lat: nearLat, lng: nearLng }, locationBias: { center: { lat: nearLat, lng: nearLng }, radius: 30_000 } } : {}),
        });
        if (cancelled) return;
        setError(null);
        setItems(res.suggestions.flatMap((s) => (s.placePrediction ? [{ id: s.placePrediction.placeId, text: s.placePrediction.text.toString(), prediction: s.placePrediction }] : [])));
        setActive(-1);
      } catch {
        if (!cancelled) setError("Place search failed. Check the Maps key restrictions, Places API (New) enablement and billing.");
      }
    }, 300);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [query, places, nearLat, nearLng]);

  async function choose(s: Suggestion) {
    try {
      const place = s.prediction.toPlace();
      await place.fetchFields({ fields: ["id", "displayName", "location"] });
      token.current = null; // session ends with a details request
      if (!place.location) throw new Error("no location");
      onSelect({ placeId: place.id, name: place.displayName ?? s.text, lat: place.location.lat(), lng: place.location.lng() });
      setQuery(""); setItems([]);
    } catch {
      setError("Could not load that place. Try another result.");
    }
  }

  return (
    <div className="relative flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">{label}</label>
      <input
        id={id} role="combobox" aria-expanded={items.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
        value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a place in Malaysia"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          if (e.key === "Enter" && active >= 0) { e.preventDefault(); void choose(items[active]); }
          if (e.key === "Escape") setItems([]);
        }}
        className="min-h-12 rounded-small border border-secondary bg-surface px-3 text-base"
      />
      {!places ? <p className="text-sm text-secondary">Loading place search…</p> : null}
      {items.length > 0 ? (
        <ul id={`${id}-list`} role="listbox" className="absolute top-full z-30 mt-1 max-h-72 w-full overflow-auto rounded-small border border-outline bg-surface shadow-lg">
          {items.map((s, i) => (
            <li key={s.id} id={`${id}-opt-${i}`} role="option" aria-selected={i === active}>
              <button type="button" onClick={() => void choose(s)} className={`block min-h-12 w-full px-3 py-2 text-left ${i === active ? "bg-pale-teal" : ""}`}>{s.text}</button>
            </li>
          ))}
          <li className="px-3 py-1 text-right text-xs text-secondary" aria-hidden>Results by Google</li>
        </ul>
      ) : null}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

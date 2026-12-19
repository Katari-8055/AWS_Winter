/**
 * Where you are: tap the map to drop the pin, or use the device's location.
 *
 * The pin is what the task board measures distance from (a volunteer) and what
 * goes on the network map (a centre or shelter), so it is required at sign-up.
 * Tiles need the network; the coordinates below the map are always shown, so
 * the choice is readable even if the tiles never load.
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, MapPin } from 'lucide-react';
import { Button } from './Button.jsx';

export interface LatLng {
  lat: number;
  lng: number;
}

/** Central Delhi: where the network is, so the first view is useful. */
const START: LatLng = { lat: 28.6139, lng: 77.209 };

const PIN = L.divIcon({
  className: '',
  html: `<span style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#F5A524;color:#0B1F33;box-shadow:0 1px 4px rgba(11,31,51,.45);border:2px solid #fff;font:700 14px/1 sans-serif">●</span>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});

function ClickToPlace({ onPick }: { onPick: (p: LatLng) => void }) {
  useMapEvents({
    click(e) {
      onPick({ lat: round(e.latlng.lat), lng: round(e.latlng.lng) });
    },
  });
  return null;
}

/** Follows the pin when it is set from outside the map (the location button). */
function FollowPin({ value }: { value: LatLng | null }) {
  const map = useMap();
  useEffect(() => {
    if (value) map.setView([value.lat, value.lng], Math.max(map.getZoom(), 14));
  }, [map, value]);
  return null;
}

/** Five decimals is about a metre: plenty, and no false precision. */
function round(n: number): number {
  return Math.round(n * 1e5) / 1e5;
}

export function LocationPicker({
  value,
  onChange,
  error,
}: {
  value: LatLng | null;
  onChange: (next: LatLng) => void;
  error?: string;
}) {
  const { t } = useTranslation();
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const useMyLocation = () => {
    if (!('geolocation' in navigator)) {
      setGeoError(t('signup.location.unavailable'));
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onChange({ lat: round(pos.coords.latitude), lng: round(pos.coords.longitude) });
      },
      () => {
        setLocating(false);
        setGeoError(t('signup.location.denied'));
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  return (
    <div>
      <div className="overflow-hidden rounded-card border border-line">
        <MapContainer
          center={[value?.lat ?? START.lat, value?.lng ?? START.lng]}
          zoom={value ? 14 : 11}
          scrollWheelZoom={false}
          className="h-64 w-full bg-app-from"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <ClickToPlace onPick={onChange} />
          <FollowPin value={value} />
          {value ? <Marker position={[value.lat, value.lng]} icon={PIN} /> : null}
        </MapContainer>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-sm text-ink-soft" aria-live="polite">
          <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
          {value
            ? t('signup.location.picked', { lat: value.lat.toFixed(5), lng: value.lng.toFixed(5) })
            : t('signup.location.tapMap')}
        </p>
        <Button
          type="button"
          variant="secondary"
          onClick={useMyLocation}
          busy={locating}
          busyLabel={t('signup.location.locating')}
        >
          <Crosshair className="h-4 w-4" aria-hidden="true" />
          {t('signup.location.useMine')}
        </Button>
      </div>
      {geoError ? <p className="mt-1 text-sm text-ink-soft">{geoError}</p> : null}
      {error ? (
        <p role="alert" className="mt-1 text-sm font-semibold text-accent-red">
          {error}
        </p>
      ) : null}
    </div>
  );
}

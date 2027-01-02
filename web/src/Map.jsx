import { useEffect, useRef } from 'react';
import L from 'leaflet';

const CENTRE = [12.972, 77.606];
const icon = (kind, letter) => L.divIcon({ className: `pin pin-${kind}`, html: `<span>${letter}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] });
const ICONS = { pickup: icon('pickup', 'A'), destination: icon('destination', 'B'), car: icon('car', '') };
const NAMES = { pickup: 'Pickup', destination: 'Destination', car: 'Driver' };

export default function Map({ pickup, destination, car, me, path, approachPath, onPick, fitKey }) {
  const box = useRef(null);
  const map = useRef(null);
  const layers = useRef({});
  const pick = useRef(onPick);
  useEffect(() => { pick.current = onPick; }, [onPick]);

  useEffect(() => {
    const view = L.map(box.current, { zoomControl: false }).setView(CENTRE, 13);
    L.control.zoom({ position: 'bottomright' }).addTo(view);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, routes by <a href="https://project-osrm.org">OSRM</a>',
    }).addTo(view);
    view.on('click', ({ latlng }) => {
      const spot = latlng.wrap();
      pick.current?.({ lat: spot.lat, lng: spot.lng });
    });
    const resized = new ResizeObserver(() => view.invalidateSize());
    resized.observe(box.current);
    map.current = view;
    return () => { resized.disconnect(); view.remove(); map.current = null; layers.current = {}; };
  }, []);

  useEffect(() => {
    for (const [name, point] of Object.entries({ pickup, destination, car })) {
      const marker = layers.current[name];
      if (!point) {
        marker?.remove();
        delete layers.current[name];
      } else if (marker) {
        marker.setLatLng(point);
      } else {
        layers.current[name] = L.marker(point, { icon: ICONS[name], alt: NAMES[name], title: NAMES[name], keyboard: false, zIndexOffset: name === 'car' ? 1000 : 0 }).addTo(map.current);
      }
    }
  }, [pickup, destination, car]);

  useEffect(() => {
    const lines = [
      path && L.polyline(path, { color: '#14201a', weight: 5, opacity: approachPath ? 0.35 : 0.9 }),
      approachPath && L.polyline(approachPath, { color: '#0b7a4b', weight: 5, dashArray: '2 9' }),
    ].filter(Boolean);
    lines.forEach((line) => line.addTo(map.current));
    return () => lines.forEach((line) => line.remove());
  }, [path, approachPath]);

  // The rider's own dot, with a circle for how sure the phone is.
  useEffect(() => {
    if (!me) return undefined;
    const dot = L.layerGroup([
      L.circle([me.lat, me.lng], { radius: Math.min(me.accuracy, 2000), stroke: false, fillColor: '#1767c2', fillOpacity: 0.14, interactive: false }),
      L.circleMarker([me.lat, me.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1767c2', fillOpacity: 1, interactive: false }),
    ]).addTo(map.current);
    return () => dot.remove();
  }, [me]);

  // Move the view when the stage changes, not on every step of the car.
  const shown = useRef(null);
  useEffect(() => { shown.current = [...(approachPath ?? path ?? []), ...(approachPath ? [pickup] : [pickup, destination, !path && car]).filter(Boolean).map((p) => [p.lat, p.lng])]; });
  useEffect(() => {
    const points = shown.current;
    if (points.length > 1) map.current.fitBounds(points, { padding: [40, 40], maxZoom: 16 });
    else if (points.length === 1) map.current.panTo(points[0]);
  }, [fitKey]);

  // Not through className: React would wipe the classes Leaflet adds to this element.
  useEffect(() => { box.current.toggleAttribute('data-picking', Boolean(onPick)); }, [onPick]);

  return <div ref={box} className="map" role="region" aria-label="Map" />;
}

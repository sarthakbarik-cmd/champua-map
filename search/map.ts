// Satellite / street map with 4K GEO plot outlines. The chosen village's sheet is drawn on top and can be tapped.
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ORSAC, layersInView, plotAt, tahasilBox, type PlotFeature } from './lib/orsac';

export const PLOT_ZOOM = 15;
export type MapStatus = 'finding' | 'none' | 'error' | 'zoom' | 'nolocation' | 'locating' | '';

export function createMap(box: HTMLElement, onPick: (f: PlotFeature | null) => void, onStatus: (s: MapStatus) => void) {
  const m = L.map(box, { maxZoom: 21, preferCanvas: true });
  // Rural Odisha imagery stops around zoom 17; stretch that rather than show 'no data' tiles.
  const satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 17, maxZoom: 21, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' }).addTo(m);
  const street = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 21, attribution: '© OpenStreetMap contributors' });
  const plots = L.tileLayer.wms(`${ORSAC}wms`, { layers: '', format: 'image/png', transparent: true, version: '1.1.1', minZoom: PLOT_ZOOM - 1, maxZoom: 21, attribution: 'Plots © ORSAC 4K GEO, Govt. of Odisha' });
  let sheet: L.GeoJSON | null = null, mark: L.GeoJSON | null = null, you: L.CircleMarker | null = null, onStreet = false;

  const refresh = () => {
    const b = m.getBounds(), names = layersInView([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]).map(l => 'revenue:' + l.layer).join(',');
    if (!names) { plots.remove(); return; }
    if (plots.wmsParams.layers !== names) plots.setParams({ layers: names } as never);
    if (!m.hasLayer(plots)) plots.addTo(m);
  };
  const identify = async (lat: number, lng: number) => {
    onStatus('finding');
    try { const f = await plotAt(lat, lng); onPick(f); onStatus(f ? '' : 'none'); } catch { onStatus('error'); }
  };
  m.on('moveend', refresh);
  m.on('click', (e: L.LeafletMouseEvent) => { if (m.getZoom() < PLOT_ZOOM) onStatus('zoom'); else void identify(e.latlng.lat, e.latlng.lng); });
  m.setView([20.5, 84.4], 7);

  return {
    resize: () => m.invalidateSize(),
    showTahasil(d: string, t: string) { const b = tahasilBox(d, t); if (b) m.fitBounds([[b[1], b[0]], [b[3], b[2]]]); },
    setSheet(features: PlotFeature[]) {
      sheet?.remove(); sheet = null; plots.setOpacity(features.length ? .45 : 1);
      if (!features.length) return;
      sheet = L.geoJSON(features as never, {
        style: { color: '#fde047', weight: 1.2, fillOpacity: .04, fillColor: '#fde047' },
        onEachFeature: (f, layer) => layer.on('click', e => { L.DomEvent.stopPropagation(e as never); onPick(f as unknown as PlotFeature); }),
      }).addTo(m);
      if (!mark) m.fitBounds(sheet.getBounds(), { padding: [20, 20] });
    },
    highlight(features: PlotFeature[]) {
      mark?.remove(); mark = null; if (!features.length) return;
      mark = L.geoJSON(features as never, { interactive: false, style: { color: '#f97316', weight: 4, fillColor: '#f97316', fillOpacity: .2 } }).addTo(m);
      m.fitBounds(mark.getBounds(), { maxZoom: 18, padding: [40, 40] });
    },
    toggleBase() { onStreet = !onStreet; (onStreet ? satellite : street).remove(); (onStreet ? street : satellite).addTo(m).bringToBack(); return onStreet; },
    locate() {
      if (!navigator.geolocation) { onStatus('nolocation'); return; }
      onStatus('locating');
      navigator.geolocation.getCurrentPosition(({ coords: { latitude, longitude } }) => {
        you?.remove(); you = L.circleMarker([latitude, longitude], { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }).addTo(m);
        m.setView([latitude, longitude], 18); void identify(latitude, longitude);
      }, () => onStatus('nolocation'), { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
    },
  };
}

import { useEffect, useRef, useState } from 'react';
import { Route } from 'lucide-react';

import 'mapbox-gl/dist/mapbox-gl.css';
import '../../styles/tracking.css';
import '../../styles/tracking-live.css';
import '../../styles/tracking-upgrade.css';
const type = (r) =>
  r?.source === 'MAPBOX_DRIVING'
    ? 'Saved road route'
    : r?.source === 'WAYPOINT_ESTIMATE'
      ? 'City-stop estimate'
      : 'Direct geographic estimate';
const coords = (r) => r?.coordinates || [];
const position = (route, latest) => (latest ? [latest.longitude, latest.latitude] : route.start);
function Plot({ route, latest, names }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      const points = coords(route),
        pos = position(route, latest),
        all = [...points, pos];
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (const [x, y] of all) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      const cos = Math.cos(((minY + maxY) * Math.PI) / 360),
        scale = Math.min(
          Math.max(50, w - 150) / Math.max(0.001, (maxX - minX) * cos),
          Math.max(50, h - 125) / Math.max(0.001, maxY - minY),
        );
      const project = ([x, y]) => [
        w / 2 + (x - (minX + maxX) / 2) * scale * cos,
        h / 2 - (y - (minY + maxY) / 2) * scale,
      ];
      ctx.fillStyle = '#e8eff3';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#d5e1e9';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 42) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 42) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.beginPath();
      points.forEach((p, i) => {
        const [x, y] = project(p);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.strokeStyle = '#3979ed';
      ctx.lineWidth = 4;
      ctx.setLineDash(route.source === 'MAPBOX_DRIVING' ? [] : [8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const [p, label, color] of [
        [route.start, names[0], '#15916c'],
        [route.end, names[1], '#7c55c7'],
      ]) {
        const [x, y] = project(p);
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        ctx.font = '600 12px system-ui,sans-serif';
        ctx.textBaseline = 'middle';
        const t = String(label || '').slice(0, 26),
          tw = ctx.measureText(t).width + 16;
        const bx = Math.max(4, Math.min(w - tw - 4, x - tw / 2)),
          by = Math.max(3, Math.min(h - 24, y + (label === names[0] ? 15 : -34)));
        ctx.fillStyle = '#fff';
        ctx.fillRect(bx, by, tw, 23);
        ctx.fillStyle = '#253b50';
        ctx.fillText(t, bx + 8, by + 11.5);
      }
      const [x, y] = project(pos);
      ctx.beginPath();
      ctx.arc(x, y, 15, 0, Math.PI * 2);
      ctx.fillStyle = '#3979ed';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '700 12px system-ui,sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('GPS', x, y);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#53687d';
      ctx.font = '600 11px system-ui,sans-serif';
      ctx.fillText('N ↑', 14, 19);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [route, latest, names]);
  return (
    <canvas
      className="fm-tracking-plot"
      ref={ref}
      role="img"
      aria-label={'Geographic route plot, simulated position from ' + names[0] + ' to ' + names[1]}
    />
  );
}
export default function TrackingMap({ route, latest, names }) {
  const [mode, setMode] = useState('MAP');
  if (!route)
    return <div className="tracking-empty">No supported route geometry for this shipment.</div>;
  // Remount only for a new geometry or view mode, never for a GPS update.
  const geometry = JSON.stringify([
    route.source,
    route.planId,
    route.coordinates,
    route.start,
    route.end,
  ]);
  return (
    <MapView
      key={geometry + mode}
      geometry={geometry}
      route={route}
      latest={latest}
      names={names}
      mode={mode}
      M={setMode}
    />
  );
}
function MapView({ geometry, route, latest, names, mode, M }) {
  const host = useRef(null),
    marker = useRef(null),
    map = useRef(null),
    [failed, F] = useState(false),
    [ready, R] = useState(false);
  const posRef = useRef(null);
  useEffect(() => {
    posRef.current = position(route, latest);
    marker.current?.setLngLat(posRef.current);
  }, [route, latest]);
  const token = import.meta.env.VITE_MAPBOX_TOKEN,
    hasToken = typeof token === 'string' && token.startsWith('pk.');
  const online = hasToken && mode === 'MAP' && !failed;
  useEffect(() => {
    if (!online || !host.current) return;
    const [source, , coordinates, start, end] = JSON.parse(geometry);
    const route = { source, coordinates, start, end };
    let alive = true,
      m,
      timer;
    const fail = () => {
      if (alive) {
        clearTimeout(timer);
        F(true);
      }
    };
    import('mapbox-gl')
      .then(({ default: mapboxgl }) => {
        if (!alive) return;
        m = new mapboxgl.Map({
          container: host.current,
          accessToken: token,
          style: 'mapbox://styles/mapbox/streets-v12',
          center: route.start,
          zoom: 7,
        });
        map.current = m;
        m.addControl(new mapboxgl.NavigationControl());
        timer = setTimeout(fail, 14000);
        m.on('error', () => {
          if (alive && !m.isStyleLoaded()) fail();
        });
        m.on('load', () => {
          if (!alive) return;
          try {
            clearTimeout(timer);
            const points = coords(route),
              bounds = new mapboxgl.LngLatBounds();
            points.forEach((p) => bounds.extend(p));
            if (posRef.current) bounds.extend(posRef.current);
            m.addSource('fleetmind-route', {
              type: 'geojson',
              data: {
                type: 'Feature',
                geometry: { type: 'LineString', coordinates: points },
                properties: {},
              },
            });
            m.addLayer({
              id: 'fleetmind-route-casing',
              type: 'line',
              source: 'fleetmind-route',
              paint: { 'line-width': 8, 'line-color': '#fff', 'line-opacity': 0.85 },
            });
            m.addLayer({
              id: 'fleetmind-route-line',
              type: 'line',
              source: 'fleetmind-route',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-width': 4,
                'line-color': '#3979ed',
                ...(route.source === 'MAPBOX_DRIVING' ? {} : { 'line-dasharray': [2, 2] }),
              },
            });
            new mapboxgl.Marker({ color: '#15916c' }).setLngLat(route.start).addTo(m);
            new mapboxgl.Marker({ color: '#7c55c7' }).setLngLat(route.end).addTo(m);
            const el = document.createElement('div');
            el.className = 'fm-track-map-marker';
            el.textContent = 'GPS';
            el.setAttribute('aria-label', 'Simulated vehicle position');
            marker.current = new mapboxgl.Marker({ element: el })
              .setLngLat(posRef.current || route.start)
              .addTo(m);
            m.fitBounds(bounds, { padding: 65, maxZoom: 13, duration: 0 });
            R(true);
          } catch {
            fail();
          }
        });
      })
      .catch(fail);
    return () => {
      alive = false;
      clearTimeout(timer);
      marker.current?.remove();
      marker.current = null;
      m?.remove();
      map.current = null;
    };
  }, [online, geometry, token]);
  return (
    <>
      <div className="fm-track-map-toolbar">
        <span className="fm-track-source">
          <Route size={15} /> {type(route)}
        </span>
        <div>
          <button
            className="icon-button"
            type="button"
            aria-pressed={mode === 'MAP'}
            disabled={!hasToken}
            onClick={() => {
              F(false);
              M('MAP');
            }}
          >
            Street map
          </button>
          <button
            className="icon-button"
            type="button"
            aria-pressed={mode === 'PLOT'}
            onClick={() => M('PLOT')}
          >
            Geographic plot
          </button>
          {hasToken && failed && (
            <button
              className="icon-button"
              type="button"
              onClick={() => {
                R(false);
                F(false);
              }}
            >
              Retry map
            </button>
          )}
        </div>
      </div>
      <div className="fm-track-map">
        {online ? (
          <>
            <div ref={host} className="fm-track-mapbox" />
            {!ready && <span className="fm-track-map-loading">Loading map…</span>}
          </>
        ) : (
          <Plot route={route} latest={latest} names={names} />
        )}
      </div>
      <div className="fm-track-legend">
        <span>
          <i style={{ background: '#15916c' }} /> Origin
        </span>
        <span>
          <i style={{ background: '#7c55c7' }} /> Destination
        </span>
        <span>
          <i style={{ background: '#3979ed' }} /> Simulated position / path
        </span>
      </div>
      <p className="vehicle-live-note">
        {online
          ? 'Mapbox basemap · '
          : !hasToken
            ? 'Mapbox public token not configured. Geographic plot · '
            : failed
              ? 'Street map unavailable. Geographic plot · '
              : 'Geographic plot · '}
        {route.source === 'MAPBOX_DRIVING'
          ? 'Saved driving geometry, not live GPS or truck navigation.'
          : 'Dashed line is an estimate, not actual roads.'}
      </p>
    </>
  );
}

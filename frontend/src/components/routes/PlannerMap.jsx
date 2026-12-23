import { useEffect, useMemo, useRef, useState } from 'react';
import { Focus, Route } from 'lucide-react';
import Map, { Layer, Marker, NavigationControl, Source } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import '../../styles/tracking-upgrade.css';
import RoutePlot from './RoutePlot.jsx';
import { routeColors, routeMapModel } from './routeMapModel.js';

const token = import.meta.env.VITE_MAPBOX_TOKEN;
const hasToken = token?.startsWith('pk.');
const empty = [];
const fitOptions = { padding: 56, maxZoom: 13, duration: 0 };
const layout = { 'line-join': 'round', 'line-cap': 'round' };

function StreetMap({ model, onFailure }) {
  const map = useRef(null);
  const [ready, setReady] = useState(false);
  const boundsKey = JSON.stringify(model.bounds);

  useEffect(() => {
    if (ready) return;
    const timeout = setTimeout(() => onFailure(true), 14000);
    return () => clearTimeout(timeout);
  }, [ready, onFailure]);

  // Keep zoom and pan while switching alternatives with the same overall extent.
  useEffect(() => {
    if (!ready) return;
    const bounds = JSON.parse(boundsKey);
    const instance = map.current;
    const resize = new ResizeObserver(() => {
      instance.resize();
      instance.fitBounds(bounds, fitOptions);
    });
    resize.observe(instance.getContainer());
    return () => resize.disconnect();
  }, [ready, boundsKey]);

  const data = useMemo(
    () => ({
      type: 'FeatureCollection',
      features: model.lines.map(({ coordinates, color, active }) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates },
        properties: { color, active },
      })),
    }),
    [model],
  );
  // A calculation provides either road geometry or a set of geographic estimates.
  const dash = model.lines[0]?.dashed ? { 'line-dasharray': [2, 2] } : {};

  return (
    <div className="fm-track-mapbox">
      <Map
        ref={map}
        mapboxAccessToken={token}
        mapStyle="mapbox://styles/mapbox/streets-v12"
        initialViewState={{ bounds: model.bounds, fitBoundsOptions: fitOptions }}
        onLoad={() => setReady(true)}
        onError={(event) => {
          if (!event.target || !event.target.isStyleLoaded()) onFailure(true);
        }}
      >
        <NavigationControl position="top-right" />
        <Source id="plan" type="geojson" data={data}>
          <Layer
            id="alternatives"
            type="line"
            filter={['==', 'active', false]}
            layout={layout}
            paint={{
              'line-color': ['get', 'color'],
              'line-width': 3,
              'line-opacity': 0.8,
              ...dash,
            }}
          />
          <Layer
            id="highlight-edge"
            type="line"
            filter={['==', 'active', true]}
            layout={layout}
            paint={{ 'line-color': '#fff', 'line-width': 8, 'line-opacity': 0.85 }}
          />
          <Layer
            id="highlight"
            type="line"
            filter={['==', 'active', true]}
            layout={layout}
            paint={{ 'line-color': ['get', 'color'], 'line-width': 4, ...dash }}
          />
        </Source>
        {model.markers.map(({ name, coordinates, color, role }) => (
          <Marker key={name} longitude={coordinates[0]} latitude={coordinates[1]} anchor="bottom">
            <span
              className="fm-route-pin"
              style={{ '--pin-color': color }}
              title={role + ' · ' + name}
              aria-label={role + ' ' + name}
              role="img"
            />
          </Marker>
        ))}
      </Map>
      {ready ? (
        <button
          type="button"
          className="fm-route-fit"
          title="Fit to map"
          aria-label="Fit to map"
          onClick={() => map.current.fitBounds(model.bounds, fitOptions)}
        >
          <Focus size={18} />
        </button>
      ) : (
        <span role="status" className="fm-track-map-loading">
          Loading map…
        </span>
      )}
    </div>
  );
}

export default function PlannerMap({ cities, shipment, options = empty, selectedId, onSelect, busy }) {
  const [mode, setMode] = useState(hasToken ? 'map' : 'plot');
  const [failed, setFailed] = useState(false);
  const online = mode === 'map' && !failed;
  const endpoints = shipment?.endpoints ?? empty;
  const model = useMemo(
    () => routeMapModel(cities, endpoints, options, selectedId),
    [cities, endpoints, options, selectedId],
  );
  const selected = options.findIndex((o) => o.id === selectedId);
  const road = options[selected]?.source === 'MAPBOX_DRIVING';
  const title =
    selected >= 0
      ? 'Route ' + String.fromCharCode(65 + selected) + (road ? ' · Driving' : ' · Estimate')
      : model.preview
        ? 'Shipment preview'
        : 'Supported cities';
  if (!model.bounds) return <p role="status">Map coordinates unavailable.</p>;
  return (
    <>
      <div className="fm-track-map-toolbar">
        <span className="fm-track-source">
          <Route size={15} /> {title}
        </span>
        <div>
          <button
            className="icon-button"
            type="button"
            disabled={!hasToken}
            aria-pressed={online}
            onClick={() => {
              setFailed(false);
              setMode('map');
            }}
          >
            {failed ? 'Retry street map' : 'Street map'}
          </button>
          <button
            className="icon-button"
            type="button"
            aria-pressed={!online}
            onClick={() => setMode('plot')}
          >
            Geographic plot
          </button>
        </div>
      </div>
      <div className="fm-track-map">
        {online ? <StreetMap model={model} onFailure={setFailed} /> : <RoutePlot model={model} />}
      </div>
      {model.lines.length > 0 && (
        <div className="fm-track-legend">
          {model.markers.map(({ role, color, name }) => (
            <span key={name}>
              <i style={{ background: color }} />
              {role} · {name}
            </span>
          ))}
        </div>
      )}
      {options.length > 1 && (
        <div className="fm-route-choices" role="group" aria-label="Compare routes on map">
          {options.map((option, i) => (
            <button
              type="button"
              disabled={busy}
              key={option.id}
              aria-pressed={option.id === selectedId}
              onClick={() => onSelect(option.id)}
            >
              <i className="fm-route-dot" style={{ background: routeColors[i % routeColors.length] }} />
              Route {String.fromCharCode(65 + i)}
            </button>
          ))}
        </div>
      )}
      <p className="vehicle-live-note fm-route-caption" role="status">
        {failed
          ? 'Street map unavailable. Showing the geographic plot. '
          : !hasToken
            ? 'Street map needs a Mapbox public token. '
            : ''}
        {model.preview
          ? 'The dashed line shows the direct distance between cities. Road routes may differ.'
          : selected >= 0
            ? road
              ? 'Mapbox driving routes.'
              : 'Dashed lines show geographic estimates.'
            : shipment
              ? 'This shipment needs two different supported cities to preview a route.'
              : 'Select a shipment to preview its origin and destination.'}
      </p>
    </>
  );
}

export const routeColors = ['#2563eb', '#d97706', '#07857a'];
const origin = '#15916c';
const destination = '#7c55c7';

export function routeMapModel(cities, endpoints, options, selectedId) {
  const selected = options.find((o) => o.id === selectedId);
  const stops = selected?.stops ?? endpoints;
  const preview = !selected && stops.length === 2;
  const lines = selected
    ? options.map((o, i) => ({
        id: o.id,
        coordinates: o.coordinates,
        color: routeColors[i % routeColors.length],
        active: o.id === selectedId,
        dashed: o.source !== 'MAPBOX_DRIVING',
      }))
    : preview
      ? [
          {
            id: 'preview',
            coordinates: stops.map((s) => s.coordinates),
            color: '#3979ed',
            active: true,
            dashed: true,
          },
        ]
      : [];
  // Draw the selection last so it stays visible on shared stretches of road.
  lines.sort((a, b) => Number(a.active) - Number(b.active));
  const markers = stops.length
    ? stops.map((s, i) => ({
        ...s,
        color: i === 0 ? origin : i === stops.length - 1 ? destination : lines.at(-1)?.color,
        role: i === 0 ? 'Origin' : i === stops.length - 1 ? 'Destination' : 'Via',
      }))
    : cities.map((s) => ({ ...s, color: '#3979ed', role: 'Supported city' }));

  const bounds = [
    [Infinity, Infinity],
    [-Infinity, -Infinity],
  ];
  const extend = ([x, y]) => {
    bounds[0][0] = Math.min(bounds[0][0], x);
    bounds[0][1] = Math.min(bounds[0][1], y);
    bounds[1][0] = Math.max(bounds[1][0], x);
    bounds[1][1] = Math.max(bounds[1][1], y);
  };
  markers.forEach((m) => extend(m.coordinates));
  lines.forEach((line) => line.coordinates.forEach(extend));
  return { lines, markers, bounds: markers.length || lines.length ? bounds : null, preview };
}

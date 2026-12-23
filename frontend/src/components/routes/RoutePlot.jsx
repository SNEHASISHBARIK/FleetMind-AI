import { useEffect, useRef } from 'react';

function drawPlot(canvas, { lines, markers, bounds }) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!bounds || !w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  const [[minX, minY], [maxX, maxY]] = bounds;
  const cos = Math.cos(((minY + maxY) * Math.PI) / 360);
  const scale = Math.min(
    Math.max(50, w - 124) / Math.max(0.001, (maxX - minX) * cos),
    Math.max(50, h - 108) / Math.max(0.001, maxY - minY),
  );
  const project = ([x, y]) => [
    w / 2 + (x - (minX + maxX) / 2) * scale * cos,
    h / 2 - (y - (minY + maxY) / 2) * scale,
  ];

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const line of lines) {
    ctx.beginPath();
    line.coordinates.forEach((p, i) => {
      const [x, y] = project(p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = line.active ? 8 : 5;
    ctx.stroke();
    ctx.strokeStyle = line.color;
    ctx.lineWidth = line.active ? 4 : 2.5;
    ctx.globalAlpha = line.active ? 1 : 0.75;
    ctx.setLineDash(line.dashed ? [8, 6] : []);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }

  const points = markers.map((m) => project(m.coordinates));
  const occupied = points.map(([x, y]) => [x - 9, y - 9, 18, 18]);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#53687d';
  ctx.fillText('N ↑', 14, 19);
  markers.forEach(({ name, color }, i) => {
    const [x, y] = points[i];
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();

    const width = ctx.measureText(name).width + 16;
    const candidates = [
      [x + 12, y - 12],
      [x - width - 12, y - 12],
      [x - width / 2, y - 38],
      [x - width / 2, y + 14],
    ];
    const [bx, by] = candidates.find(
      ([a, b]) =>
        a >= 3 &&
        b >= 3 &&
        a + width <= w - 3 &&
        b + 24 <= h - 3 &&
        !occupied.some(([u, v, s, t]) => a < u + s && a + width > u && b < v + t && b + 24 > v),
    ) || [Math.max(3, Math.min(w - width - 3, x - width / 2)), y + 14];
    occupied.push([bx - 2, by - 2, width + 4, 28]);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.roundRect(bx, by, width, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#253b50';
    ctx.fillText(name, bx + 8, by + 12);
  });
}

export default function RoutePlot({ model }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const draw = () => drawPlot(canvas, model);
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [model]);
  return (
    <canvas
      ref={ref}
      className="fm-tracking-plot fm-route-plot"
      role="img"
      aria-label={'Geographic plot. ' + model.markers.map((m) => m.role + ' ' + m.name).join(', ')}
    />
  );
}

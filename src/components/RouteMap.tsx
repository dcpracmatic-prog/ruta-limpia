type RouteMapProps = {
  origin: string;
  destination: string;
  progress: number;
  unit: string;
};

const START = { x: 80, y: 170 };
const CONTROL = { x: 300, y: 270 };
const END = { x: 520, y: 70 };
const routePath = `M${START.x} ${START.y} Q${CONTROL.x} ${CONTROL.y} ${END.x} ${END.y}`;

const pointAlongRoute = (t: number) => {
  const u = 1 - t;
  return {
    x: u * u * START.x + 2 * u * t * CONTROL.x + t * t * END.x,
    y: u * u * START.y + 2 * u * t * CONTROL.y + t * t * END.y,
  };
};

export function RouteMap({ origin, destination, progress, unit }: RouteMapProps) {
  const percent = Math.min(100, Math.max(0, progress));
  const unitPoint = pointAlongRoute(percent / 100);

  return (
    <div className="route-map">
      <svg viewBox="0 0 600 300" role="img" aria-label={`Ruta de ${origin} a ${destination}, avance ${percent}%`}>
        <path d={routePath} pathLength={100} className="route-map-track" />
        <path d={routePath} pathLength={100} className="route-map-progress" strokeDasharray={`${percent} 100`} />
        <circle cx={START.x} cy={START.y} r={8} className="route-map-origin" />
        <circle cx={END.x} cy={END.y} r={8} className="route-map-destination" />
        <g transform={`translate(${unitPoint.x} ${unitPoint.y})`}>
          <circle r={18} className="route-map-unit-halo" />
          <circle r={9} className="route-map-unit" />
        </g>
      </svg>

      <div className="route-map-legend">
        <div>
          <span className="route-map-dot origin" aria-hidden="true" />
          <div><small>Origen</small><strong>{origin}</strong></div>
        </div>
        <div>
          <span className="route-map-dot unit" aria-hidden="true" />
          <div><small>Unidad {unit}</small><strong>{percent}% del recorrido</strong></div>
        </div>
        <div>
          <span className="route-map-dot destination" aria-hidden="true" />
          <div><small>Destino</small><strong>{destination}</strong></div>
        </div>
      </div>

      <p className="route-map-note">Vista esquemática del recorrido. No muestra la ubicación GPS de la unidad.</p>
    </div>
  );
}

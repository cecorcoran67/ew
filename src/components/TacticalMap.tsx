import React from 'react';
import {
  AntennaType,
  LineOfBearing,
  MissionConfig,
  TriangulationFix,
  Vec3,
} from '../types/ew';

interface TacticalMapProps {
  mission: MissionConfig;
  playerPos: Vec3;
  headingRad: number;
  antenna: AntennaType;
  lobs: LineOfBearing[];
  fix: TriangulationFix | null;
  expanded: boolean;
  showTrueTarget?: boolean;
  onToggleExpand: () => void;
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  mission,
  playerPos,
  headingRad,
  antenna,
  lobs,
  fix,
  expanded,
  showTrueTarget = false,
  onToggleExpand,
}) => {
  const size = expanded ? 360 : 190;
  const bounds = mission.mapBounds + 8;

  const toMapX = (wx: number) => ((wx + bounds) / (bounds * 2)) * size;
  const toMapY = (wz: number) => ((wz + bounds) / (bounds * 2)) * size;

  const px = toMapX(playerPos.x);
  const py = toMapY(playerPos.z);

  const dirX = Math.sin(headingRad);
  const dirZ = -Math.cos(headingRad);

  const target = mission.emitters.find((e) => e.isTarget)!;

  return (
    <div
      className="hud-panel"
      style={{
        padding: 10,
        width: size + 20,
        transition: 'all 0.2s ease',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 6,
          fontSize: 11,
        }}
      >
        <span className="mono" style={{ color: '#38bdf8', fontWeight: 700 }}>
          ATAK // DF MAP
        </span>
        <button
          onClick={onToggleExpand}
          className="mono"
          style={{
            background: 'none',
            border: 'none',
            color: '#94a3b8',
            fontSize: 10,
            cursor: 'pointer',
          }}
        >
          [{expanded ? 'MIN' : 'TAB'}]
        </button>
      </div>

      <svg
        width={size}
        height={size}
        style={{
          display: 'block',
          background: '#060e1a',
          borderRadius: 6,
          border: '1px solid rgba(56,189,248,0.22)',
        }}
      >
        {/* Tactical Grid Lines */}
        {[0.25, 0.5, 0.75].map((f) => (
          <g key={f}>
            <line
              x1={size * f}
              y1={0}
              x2={size * f}
              y2={size}
              stroke="rgba(56,189,248,0.12)"
              strokeWidth={1}
            />
            <line
              x1={0}
              y1={size * f}
              x2={size}
              y2={size * f}
              stroke="rgba(56,189,248,0.12)"
              strokeWidth={1}
            />
          </g>
        ))}

        {/* North Indicator */}
        <text
          x={size / 2}
          y={13}
          textAnchor="middle"
          fill="rgba(148,163,184,0.65)"
          fontSize={10}
          fontFamily="JetBrains Mono"
        >
          N
        </text>

        {/* Plotted Lines of Bearing */}
        {lobs.map((lob, idx) => {
          const ox = toMapX(lob.origin.x);
          const oy = toMapY(lob.origin.z);
          const ex = toMapX(lob.origin.x + Math.sin(lob.headingRad) * 140);
          const ey = toMapY(lob.origin.z - Math.cos(lob.headingRad) * 140);
          return (
            <g key={lob.id}>
              <line
                x1={ox}
                y1={oy}
                x2={ex}
                y2={ey}
                stroke="#f59e0b"
                strokeWidth={1.4}
                strokeDasharray="4 3"
                opacity={0.85}
              />
              <circle cx={ox} cy={oy} r={3} fill="#f59e0b" />
              {expanded && (
                <text
                  x={ox + 5}
                  y={oy - 4}
                  fill="#fcd34d"
                  fontSize={9}
                  fontFamily="JetBrains Mono"
                >
                  L{idx + 1}
                </text>
              )}
            </g>
          );
        })}

        {/* Computed Triangulation Fix & Error Circle */}
        {fix && (
          <g>
            <circle
              cx={toMapX(fix.x)}
              cy={toMapY(fix.z)}
              r={(fix.errorRadiusM / (bounds * 2)) * size}
              fill="rgba(16, 185, 129, 0.14)"
              stroke="#10b981"
              strokeWidth={1.5}
              strokeDasharray="3 2"
            />
            <line
              x1={toMapX(fix.x) - 5}
              y1={toMapY(fix.z)}
              x2={toMapX(fix.x) + 5}
              y2={toMapY(fix.z)}
              stroke="#34d399"
              strokeWidth={1.5}
            />
            <line
              x1={toMapX(fix.x)}
              y1={toMapY(fix.z) - 5}
              x2={toMapX(fix.x)}
              y2={toMapY(fix.z) + 5}
              stroke="#34d399"
              strokeWidth={1.5}
            />
          </g>
        )}

        {/* True Target (Only in RF Vision / AAR) */}
        {showTrueTarget && (
          <g>
            <circle
              cx={toMapX(target.position.x)}
              cy={toMapY(target.position.z)}
              r={5}
              fill="rgba(239, 68, 68, 0.35)"
              stroke="#ef4444"
              strokeWidth={2}
            />
          </g>
        )}

        {/* Yagi Directional Beam Cone */}
        {antenna === 'yagi' && (
          <path
            d={`M ${px} ${py} L ${px + Math.sin(headingRad - 0.32) * 38} ${
              py - Math.cos(headingRad - 0.32) * 38
            } L ${px + Math.sin(headingRad + 0.32) * 38} ${
              py - Math.cos(headingRad + 0.32) * 38
            } Z`}
            fill="rgba(56, 189, 248, 0.22)"
            stroke="rgba(56, 189, 248, 0.55)"
            strokeWidth={1}
          />
        )}

        {/* Player Position & Heading */}
        <line
          x1={px}
          y1={py}
          x2={px + dirX * 14}
          y2={py + dirZ * 14}
          stroke="#38bdf8"
          strokeWidth={2}
        />
        <circle cx={px} cy={py} r={4} fill="#38bdf8" stroke="#070b12" strokeWidth={1.5} />
      </svg>

      {/* Map Footer Info */}
      <div
        className="mono"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          marginTop: 6,
          fontSize: 10,
          color: '#94a3b8',
        }}
      >
        <span>LOBs: {lobs.length}</span>
        <span style={{ color: fix ? '#34d399' : '#64748b' }}>
          {fix ? `FIX ±${fix.errorRadiusM.toFixed(0)}m` : 'NEED 2+ LOBs'}
        </span>
      </div>
    </div>
  );
};

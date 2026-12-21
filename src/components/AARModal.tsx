import React from 'react';
import { Award, RotateCcw, ArrowRight, CheckCircle2, AlertTriangle } from 'lucide-react';
import { MissionConfig, MissionResult } from '../types/ew';

interface AARModalProps {
  mission: MissionConfig;
  result: MissionResult;
  hasNextMission: boolean;
  onReplay: () => void;
  onNextMission: () => void;
  onReturnHub: () => void;
}

export const AARModal: React.FC<AARModalProps> = ({
  mission,
  result,
  hasNextMission,
  onReplay,
  onNextMission,
  onReturnHub,
}) => {
  const gradeColor =
    result.grade === 'S'
      ? '#34d399'
      : result.grade === 'A'
      ? '#38bdf8'
      : result.grade === 'B'
      ? '#fbbf24'
      : '#f87171';

  return (
    <div
      style={{
        position: 'fixed',
        top: 24,
        right: 24,
        bottom: 24,
        width: 420,
        zIndex: 40,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        className="hud-panel"
        style={{
          padding: '22px 24px',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          overflowY: 'auto',
        }}
      >
        <div>
          <div className="mono" style={{ fontSize: 11, color: '#38bdf8', letterSpacing: '0.1em' }}>
            AFTER-ACTION REVIEW // RF VISION REPLAY
          </div>
          <h2 style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>
            {mission.codename} COMPLETE
          </h2>

          {/* Grade & XP Banner */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'rgba(15, 23, 42, 0.85)',
              border: `1px solid ${gradeColor}`,
              borderRadius: 10,
              padding: '14px 18px',
              margin: '16px 0',
            }}
          >
            <div>
              <div className="mono" style={{ fontSize: 11, color: '#94a3b8' }}>
                PERFORMANCE GRADE
              </div>
              <div style={{ fontSize: 40, fontWeight: 700, color: gradeColor, lineHeight: 1.05 }}>
                {result.grade}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="mono" style={{ fontSize: 22, fontWeight: 700, color: '#e2e8f0' }}>
                {result.score.toLocaleString()} PTS
              </div>
              <div
                className="mono"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  color: '#fbbf24',
                  fontSize: 13,
                  marginTop: 4,
                }}
              >
                <Award size={15} /> +{result.xpEarned} XP EARNED
              </div>
            </div>
          </div>

          {/* Metrics Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 10,
              marginBottom: 16,
            }}
          >
            <div style={{ background: 'rgba(255,255,255,0.04)', padding: '10px 12px', borderRadius: 6 }}>
              <div className="mono" style={{ fontSize: 10, color: '#94a3b8' }}>ELAPSED TIME</div>
              <div className="mono" style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                {result.elapsedSec.toFixed(1)}s{' '}
                <span style={{ fontSize: 11, color: '#64748b' }}>/ {mission.parTimeSec}s</span>
              </div>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.04)', padding: '10px 12px', borderRadius: 6 }}>
              <div className="mono" style={{ fontSize: 10, color: '#94a3b8' }}>LOBs PLOTTED</div>
              <div className="mono" style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                {result.lobsPlotted}
              </div>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.04)', padding: '10px 12px', borderRadius: 6 }}>
              <div className="mono" style={{ fontSize: 10, color: '#94a3b8' }}>TRIANGULATION FIX</div>
              <div className="mono" style={{ fontSize: 16, fontWeight: 700, marginTop: 2, color: '#34d399' }}>
                {result.triangulationErrorM !== null
                  ? `${result.triangulationErrorM.toFixed(1)}m ERR`
                  : 'VISUAL FIND'}
              </div>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.04)', padding: '10px 12px', borderRadius: 6 }}>
              <div className="mono" style={{ fontSize: 10, color: '#94a3b8' }}>SIGNAL CLASSIFIED</div>
              <div
                className="mono"
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  marginTop: 2,
                  color: result.classificationCorrect ? '#34d399' : '#f87171',
                }}
              >
                {result.classificationCorrect ? 'VERIFIED ✓' : 'MISSED'}
              </div>
            </div>
          </div>

          {/* 3D Overlay Legend */}
          <div
            style={{
              background: 'rgba(14, 165, 233, 0.08)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              borderRadius: 8,
              padding: '12px 14px',
              marginBottom: 14,
            }}
          >
            <div className="mono" style={{ fontSize: 11, color: '#38bdf8', fontWeight: 700, marginBottom: 8 }}>
              3D ORBITAL REPLAY LEGEND
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: '#cbd5e1' }}>
              <div><span style={{ color: '#38bdf8' }}>━━</span> Your Movement Path</div>
              <div><span style={{ color: '#f59e0b' }}>━━</span> Plotted Lines of Bearing (LOBs)</div>
              <div><span style={{ color: '#10b981' }}>━━</span> True Emitter Beacon & RF Wave</div>
            </div>
          </div>

          {/* Instructor Debrief */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12.5, color: '#cbd5e1' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              {result.clippingRatio < 0.08 ? (
                <CheckCircle2 size={15} color="#34d399" />
              ) : (
                <AlertTriangle size={15} color="#fbbf24" />
              )}
              {result.clippingRatio < 0.08
                ? 'Clean gain discipline—minimal ADC saturation.'
                : 'Watch receiver gain—excess clipping raised your noise floor.'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              {!result.usedRfVision ? (
                <CheckCircle2 size={15} color="#34d399" />
              ) : (
                <AlertTriangle size={15} color="#fbbf24" />
              )}
              {!result.usedRfVision
                ? 'Full realism bonus—completed without RF Vision assist.'
                : 'Used Instructor RF Vision assist (-150 pt penalty).'}
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 18 }}>
          {hasNextMission && (
            <button className="btn btn-emerald" style={{ width: '100%', padding: 11 }} onClick={onNextMission}>
              NEXT OPERATION <ArrowRight size={16} />
            </button>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" style={{ flex: 1 }} onClick={onReplay}>
              <RotateCcw size={15} /> REPLAY
            </button>
            <button className="btn" style={{ flex: 1 }} onClick={onReturnHub}>
              MISSION HUB
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

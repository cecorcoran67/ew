import React from 'react';
import { Radio, Shield, Compass, Award, Play, Trees, Building2, Ship } from 'lucide-react';
import { MissionConfig } from '../types/ew';

interface MissionBriefingProps {
  missions: MissionConfig[];
  selectedId: string;
  onSelect: (id: string) => void;
  onDeploy: (mission: MissionConfig) => void;
  xp: number;
  completedGrades: Record<string, 'S' | 'A' | 'B' | 'C'>;
}

function getRank(xp: number): { title: string; nextXp: number } {
  if (xp >= 2500) return { title: 'EW MASTER SPECIALIST', nextXp: 4000 };
  if (xp >= 1400) return { title: 'SPECTRUM HUNTER', nextXp: 2500 };
  if (xp >= 600) return { title: 'EW FIELD OPERATOR', nextXp: 1400 };
  return { title: 'EW RECRUIT', nextXp: 600 };
}

export const MissionBriefing: React.FC<MissionBriefingProps> = ({
  missions,
  selectedId,
  onSelect,
  onDeploy,
  xp,
  completedGrades,
}) => {
  const selected = missions.find((m) => m.id === selectedId) ?? missions[0];
  const rank = getRank(xp);
  const progressPct = Math.min(100, (xp / rank.nextXp) * 100);

  const envIcon = (envId: MissionConfig['environmentId']) => {
    if (envId === 'pine-ridge') return <Trees size={18} color="#34d399" />;
    if (envId === 'urban-canyon') return <Building2 size={18} color="#fbbf24" />;
    return <Ship size={18} color="#38bdf8" />;
  };

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background:
          'radial-gradient(circle at 20% 15%, rgba(14, 165, 233, 0.16), transparent 45%), radial-gradient(circle at 80% 80%, rgba(16, 185, 129, 0.12), transparent 45%), #060a12',
        display: 'flex',
        flexDirection: 'column',
        padding: '28px 40px',
        overflowY: 'auto',
      }}
    >
      {/* Top Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid rgba(56,189,248,0.2)',
          paddingBottom: 18,
          marginBottom: 24,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 46,
              height: 46,
              borderRadius: 10,
              background: 'linear-gradient(135deg, #0284c7, #10b981)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 0 24px rgba(14,165,233,0.4)',
            }}
          >
            <Radio size={26} color="#fff" />
          </div>
          <div>
            <h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: '0.08em' }}>
              SPECTRUM HUNTER
            </h1>
            <p className="mono" style={{ fontSize: 12, color: '#38bdf8' }}>
              ELECTRONIC WARFARE // RF FIELD DETECTION TRAINER
            </p>
          </div>
        </div>

        {/* Operator Rank & XP Card */}
        <div className="hud-panel" style={{ padding: '10px 18px', minWidth: 260 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#fbbf24' }}>
              <Award size={15} /> {rank.title}
            </span>
            <span className="mono" style={{ fontSize: 12, color: '#38bdf8' }}>
              {xp} XP
            </span>
          </div>
          <div style={{ height: 6, background: 'rgba(148,163,184,0.2)', borderRadius: 4, overflow: 'hidden' }}>
            <div
              style={{
                width: `${progressPct}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #0ea5e9, #10b981)',
              }}
            />
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '360px 1fr',
          gap: 24,
          flex: 1,
          minHeight: 0,
        }}
      >
        {/* Left: Mission List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="mono" style={{ fontSize: 11, color: '#94a3b8', letterSpacing: '0.1em' }}>
            SELECT FIELD OPERATION ({missions.length})
          </div>

          {missions.map((m, idx) => {
            const isSel = m.id === selected.id;
            const grade = completedGrades[m.id];
            return (
              <div
                key={m.id}
                onClick={() => onSelect(m.id)}
                className="hud-panel"
                style={{
                  padding: '16px 18px',
                  cursor: 'pointer',
                  borderColor: isSel ? '#38bdf8' : 'rgba(56,189,248,0.18)',
                  background: isSel ? 'rgba(14, 34, 58, 0.9)' : 'rgba(9, 15, 25, 0.72)',
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
                    {envIcon(m.environmentId)}
                    0{idx + 1}. {m.codename}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {grade && (
                      <span
                        className="mono"
                        style={{
                          padding: '2px 7px',
                          borderRadius: 4,
                          background: 'rgba(16,185,129,0.2)',
                          color: '#34d399',
                          border: '1px solid #10b981',
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        GRADE {grade}
                      </span>
                    )}
                    <span className={`badge badge-${m.difficulty.toLowerCase()}`}>
                      {m.difficulty}
                    </span>
                  </div>
                </div>
                <p style={{ fontSize: 12.5, color: '#94a3b8', lineHeight: 1.45 }}>
                  {m.subtitle}
                </p>
              </div>
            );
          })}

          {/* Quick Field Controls Legend */}
          <div className="hud-panel" style={{ padding: '14px 16px', marginTop: 'auto' }}>
            <div className="mono" style={{ fontSize: 11, color: '#38bdf8', marginBottom: 10, fontWeight: 700 }}>
              FIELD EQUIPMENT KEYBINDS
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '7px 12px',
                fontSize: 12,
                color: '#cbd5e1',
              }}
            >
              <div><span className="kbd">WASD</span> Move / Sprint</div>
              <div><span className="kbd">Q</span> <span className="kbd">E</span> Tune Freq</div>
              <div><span className="kbd">1</span> <span className="kbd">2</span> Omni / Yagi</div>
              <div><span className="kbd">P</span> Polarization</div>
              <div><span className="kbd">[</span> <span className="kbd">]</span> Gain / Atten</div>
              <div><span className="kbd">B</span> Plot Bearing</div>
              <div><span className="kbd">M</span> Audio Demod</div>
              <div><span className="kbd">F</span> Tag Emitter</div>
            </div>
          </div>
        </div>

        {/* Right: Mission Briefing Detail */}
        <div
          className="hud-panel"
          style={{
            padding: '28px 32px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <span className={`badge badge-${selected.difficulty.toLowerCase()}`}>
                {selected.difficulty} TIER
              </span>
              <span className="mono" style={{ fontSize: 12, color: '#94a3b8' }}>
                BAND: {selected.bandMinMHz}–{selected.bandMaxMHz} MHz
              </span>
              <span className="mono" style={{ fontSize: 12, color: '#94a3b8' }}>
                • PAR TIME: {selected.parTimeSec}s
              </span>
            </div>

            <h2 style={{ fontSize: 32, fontWeight: 700, marginBottom: 6 }}>
              {selected.codename}
            </h2>
            <p style={{ fontSize: 15, color: '#38bdf8', marginBottom: 20 }}>
              {selected.subtitle}
            </p>

            <p style={{ fontSize: 14.5, lineHeight: 1.65, color: '#cbd5e1', marginBottom: 22 }}>
              {selected.briefing}
            </p>

            {/* Intel Box */}
            <div
              style={{
                background: 'rgba(14, 165, 233, 0.09)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                borderRadius: 8,
                padding: '14px 16px',
                marginBottom: 22,
              }}
            >
              <div
                className="mono"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: '#38bdf8',
                  fontWeight: 700,
                  marginBottom: 5,
                }}
              >
                <Compass size={14} /> SIGNAL INTELLIGENCE BRIEF
              </div>
              <div style={{ fontSize: 13.5, color: '#e2e8f0' }}>{selected.intelHint}</div>
            </div>

            {/* Learning Objectives */}
            <div>
              <div
                className="mono"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: '#34d399',
                  fontWeight: 700,
                  marginBottom: 10,
                }}
              >
                <Shield size={14} /> TRAINING OBJECTIVES
              </div>
              <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {selected.learningObjectives.map((obj, i) => (
                  <li
                    key={i}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      fontSize: 13.5,
                      color: '#cbd5e1',
                    }}
                  >
                    <span
                      className="mono"
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: '50%',
                        background: 'rgba(16,185,129,0.18)',
                        border: '1px solid rgba(16,185,129,0.5)',
                        color: '#34d399',
                        fontSize: 11,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {i + 1}
                    </span>
                    {obj}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingTop: 22,
              borderTop: '1px solid rgba(148,163,184,0.15)',
              marginTop: 20,
            }}
          >
            <div className="mono" style={{ fontSize: 12, color: '#94a3b8' }}>
              TIP: Toggle <span className="kbd">V</span> in-field for Instructor RF Vision rays
            </div>
            <button
              className="btn btn-primary"
              style={{ padding: '12px 28px', fontSize: 15 }}
              onClick={() => onDeploy(selected)}
            >
              <Play size={18} /> DEPLOY TO FIELD
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

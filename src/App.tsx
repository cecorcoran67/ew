import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  Volume2,
  VolumeX,
  Radio,
  Compass,
  LogOut,
  Trash2,
  Target,
} from 'lucide-react';
import { MISSIONS } from './data/missions';
import {
  LineOfBearing,
  MissionConfig,
  MissionResult,
  ModulationType,
  ReceiverState,
  Vec2,
} from './types/ew';
import { EWSceneController, TelemetrySnapshot } from './scene/EWSceneController';
import { AudioDemodulator } from './rf/AudioDemodulator';
import { computeTriangulationFix } from './rf/RFEngine';
import { WaterfallDisplay } from './components/WaterfallDisplay';
import { TacticalMap } from './components/TacticalMap';
import { MissionBriefing } from './components/MissionBriefing';
import { AARModal } from './components/AARModal';

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function headingToCardinal(deg: number): string {
  return CARDINALS[Math.round(deg / 45) % 8];
}

export function App() {
  const [screen, setScreen] = useState<'hub' | 'playing' | 'aar'>('hub');
  const [deploySeq, setDeploySeq] = useState(0);
  const [selectedMissionId, setSelectedMissionId] = useState(MISSIONS[0].id);
  const [activeMission, setActiveMission] = useState<MissionConfig>(MISSIONS[0]);
  const [xp, setXp] = useState(0);
  const [completedGrades, setCompletedGrades] = useState<
    Record<string, 'S' | 'A' | 'B' | 'C'>
  >({});

  // Receiver state
  const [receiver, setReceiver] = useState<ReceiverState>({
    centerFreqMHz: MISSIONS[0].initialCenterMHz,
    spanMHz: MISSIONS[0].spanMHz,
    gainDb: 12,
    antenna: 'omni',
    polarization: 'vertical',
    audioEnabled: true,
    rfVisionEnabled: false,
  });

  // Live telemetry & mission state
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [lobs, setLobs] = useState<LineOfBearing[]>([]);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [showClassifyModal, setShowClassifyModal] = useState(false);
  const [missionResult, setMissionResult] = useState<MissionResult | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Refs for game loop & stats tracking
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<EWSceneController | null>(null);
  const audioRef = useRef<AudioDemodulator | null>(null);
  const receiverRef = useRef(receiver);
  const telemetryRef = useRef<TelemetrySnapshot | null>(null);
  const walkPathRef = useRef<Vec2[]>([]);
  const usedRfVisionRef = useRef(false);
  const clipFramesRef = useRef(0);
  const totalFramesRef = useRef(0);
  const missionStartMsRef = useRef(0);

  receiverRef.current = receiver;
  telemetryRef.current = telemetry;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2400);
  }, []);

  // Deploy into a mission (deep-clones emitters so randomized positions stay fresh every run)
  const startMission = useCallback((mission: MissionConfig) => {
    const clonedMission: MissionConfig = {
      ...mission,
      emitters: mission.emitters.map((e) => ({
        ...e,
        position: { ...e.position },
      })),
    };
    setActiveMission(clonedMission);
    setSelectedMissionId(mission.id);
    const initRx: ReceiverState = {
      centerFreqMHz: mission.initialCenterMHz,
      spanMHz: mission.spanMHz,
      gainDb: 12,
      antenna: 'omni',
      polarization: 'vertical',
      audioEnabled: true,
      rfVisionEnabled: false,
    };
    setReceiver(initRx);
    setLobs([]);
    setMapExpanded(false);
    setShowClassifyModal(false);
    setMissionResult(null);
    setElapsedSec(0);
    walkPathRef.current = [{ x: mission.spawnPos.x, z: mission.spawnPos.z }];
    usedRfVisionRef.current = false;
    clipFramesRef.current = 0;
    totalFramesRef.current = 0;
    missionStartMsRef.current = performance.now();
    setDeploySeq((s) => s + 1);
    setScreen('playing');
  }, []);

  // Initialize / teardown Three.js scene while in 'playing' or 'aar'
  useEffect(() => {
    if (screen === 'hub' || !mountRef.current) return;

    const audio = new AudioDemodulator();
    audioRef.current = audio;
    audio.setEnabled(receiverRef.current.audioEnabled);

    let lastPathSample = 0;

    const ctrl = new EWSceneController(
      mountRef.current,
      activeMission,
      receiverRef.current,
      audio,
      (snap) => {
        setTelemetry(snap);
        totalFramesRef.current++;
        if (snap.measurement.isClipping) clipFramesRef.current++;

        const now = performance.now();
        setElapsedSec((now - missionStartMsRef.current) / 1000);

        if (now - lastPathSample > 800) {
          lastPathSample = now;
          const prev = walkPathRef.current[walkPathRef.current.length - 1];
          if (
            !prev ||
            Math.hypot(snap.playerPos.x - prev.x, snap.playerPos.z - prev.z) > 1.8
          ) {
            walkPathRef.current.push({ x: snap.playerPos.x, z: snap.playerPos.z });
          }
        }
      },
      (locked) => setPointerLocked(locked)
    );
    controllerRef.current = ctrl;

    return () => {
      ctrl.dispose();
      controllerRef.current = null;
      audio.dispose();
      audioRef.current = null;
    };
  }, [deploySeq, screen === 'hub']);

  // Sync receiver changes to Three.js controller & Audio
  useEffect(() => {
    controllerRef.current?.updateReceiverState(receiver);
    audioRef.current?.setEnabled(receiver.audioEnabled);
    if (receiver.rfVisionEnabled) {
      usedRfVisionRef.current = true;
    }
  }, [receiver]);

  const fix = computeTriangulationFix(lobs);

  const canCompleteMission =
    (telemetry?.measurement.canTagTarget ?? false) ||
    (lobs.length >= 2 && fix !== null && fix.errorRadiusM <= 14);

  const plotBearing = useCallback(() => {
    const snap = telemetryRef.current;
    if (!snap) return;
    const newLob: LineOfBearing = {
      id: `lob-${Date.now()}`,
      origin: { x: snap.playerPos.x, z: snap.playerPos.z },
      headingRad: snap.headingRad,
      strengthDbm: snap.measurement.tunedDbm,
      tunedFreqMHz: receiverRef.current.centerFreqMHz,
      timestampSec: elapsedSec,
    };
    setLobs((prev) => [...prev.slice(-7), newLob]);
    audioRef.current?.playBeep(940, 0.09);
    showToast(
      `LOB PLOTTED // ${snap.headingDeg.toFixed(0)}° ${headingToCardinal(
        snap.headingDeg
      )} (${snap.measurement.tunedDbm.toFixed(0)} dBm)`
    );
  }, [elapsedSec, showToast]);

  const finishMission = useCallback(
    (selectedMod: ModulationType) => {
      const target = activeMission.emitters.find((e) => e.isTarget)!;
      const classificationCorrect = selectedMod === target.modulation;
      const currentFix = computeTriangulationFix(lobs);
      const triErr = currentFix
        ? Math.hypot(
            currentFix.x - target.position.x,
            currentFix.z - target.position.z
          )
        : null;

      const clippingRatio =
        totalFramesRef.current > 0
          ? clipFramesRef.current / totalFramesRef.current
          : 0;

      // Calculate Gamified Score
      let score = 600;
      const timeBonus = Math.max(
        0,
        Math.round((activeMission.parTimeSec - elapsedSec) * 3.5)
      );
      score += Math.min(350, timeBonus);
      if (classificationCorrect) score += 200;
      if (triErr !== null && triErr < 12) score += 250;
      else if (triErr !== null && triErr < 22) score += 120;
      if (lobs.length >= 2) score += 100;
      if (clippingRatio < 0.08) score += 100;
      if (usedRfVisionRef.current) score -= 150;

      score = Math.max(250, score);

      const grade: 'S' | 'A' | 'B' | 'C' =
        score >= 1300 ? 'S' : score >= 1050 ? 'A' : score >= 800 ? 'B' : 'C';
      const xpEarned = Math.round(score * 0.65);

      const result: MissionResult = {
        missionId: activeMission.id,
        score,
        grade,
        xpEarned,
        elapsedSec,
        lobsPlotted: lobs.length,
        triangulationErrorM: triErr,
        clippingRatio,
        usedRfVision: usedRfVisionRef.current,
        classificationCorrect,
        walkPath: [...walkPathRef.current],
        lobs: [...lobs],
        fix: currentFix,
        targetPos: target.position,
      };

      setShowClassifyModal(false);
      setMissionResult(result);
      setXp((prev) => prev + xpEarned);
      setCompletedGrades((prev) => {
        const order = { S: 4, A: 3, B: 2, C: 1 };
        const cur = prev[activeMission.id];
        if (!cur || order[grade] > order[cur]) {
          return { ...prev, [activeMission.id]: grade };
        }
        return prev;
      });

      audioRef.current?.setEnabled(false);
      audioRef.current?.playBeep(1180, 0.16);
      controllerRef.current?.enterAARMode(walkPathRef.current, lobs);
      setScreen('aar');
    },
    [activeMission, elapsedSec, lobs]
  );

  // Keyboard & Wheel Controls during gameplay
  useEffect(() => {
    if (screen !== 'playing') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (showClassifyModal) {
        if (e.code === 'Escape') setShowClassifyModal(false);
        return;
      }

      if (e.code === 'KeyQ') {
        setReceiver((r) => ({
          ...r,
          centerFreqMHz: Math.max(
            activeMission.bandMinMHz,
            +(r.centerFreqMHz - 0.4).toFixed(2)
          ),
        }));
      } else if (e.code === 'KeyE') {
        setReceiver((r) => ({
          ...r,
          centerFreqMHz: Math.min(
            activeMission.bandMaxMHz,
            +(r.centerFreqMHz + 0.4).toFixed(2)
          ),
        }));
      } else if (e.code === 'BracketLeft') {
        setReceiver((r) => ({ ...r, gainDb: Math.max(-10, r.gainDb - 4) }));
      } else if (e.code === 'BracketRight') {
        setReceiver((r) => ({ ...r, gainDb: Math.min(36, r.gainDb + 4) }));
      } else if (e.code === 'Digit1') {
        setReceiver((r) => ({ ...r, antenna: 'omni' }));
        audioRef.current?.playBeep(520, 0.06);
        showToast('ANTENNA: OMNI WHIP (360° Wide Search)');
      } else if (e.code === 'Digit2') {
        setReceiver((r) => ({ ...r, antenna: 'yagi' }));
        audioRef.current?.playBeep(740, 0.06);
        showToast('ANTENNA: 5-EL YAGI (Directional DF)');
      } else if (e.code === 'KeyP') {
        setReceiver((r) => {
          const next = r.polarization === 'vertical' ? 'horizontal' : 'vertical';
          showToast(`POLARIZATION: ${next.toUpperCase()}`);
          return { ...r, polarization: next };
        });
        audioRef.current?.playBeep(660, 0.06);
      } else if (e.code === 'KeyM') {
        setReceiver((r) => {
          const next = !r.audioEnabled;
          showToast(`AUDIO DEMODULATOR: ${next ? 'ON' : 'MUTED'}`);
          return { ...r, audioEnabled: next };
        });
      } else if (e.code === 'KeyV') {
        setReceiver((r) => {
          const next = !r.rfVisionEnabled;
          showToast(
            next
              ? 'INSTRUCTOR RF VISION: ON (Showing LOS & Multipath Rays)'
              : 'INSTRUCTOR RF VISION: OFF'
          );
          return { ...r, rfVisionEnabled: next };
        });
      } else if (e.code === 'KeyB') {
        plotBearing();
      } else if (e.code === 'Tab') {
        e.preventDefault();
        setMapExpanded((v) => !v);
      } else if (e.code === 'KeyF') {
        if (canCompleteMission) {
          controllerRef.current?.exitPointerLock();
          setShowClassifyModal(true);
        } else {
          showToast('Get within 9m of emitter OR plot 2+ intersecting LOBs first!');
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (showClassifyModal) return;
      const step = e.deltaY > 0 ? -0.25 : 0.25;
      setReceiver((r) => ({
        ...r,
        centerFreqMHz: Math.max(
          activeMission.bandMinMHz,
          Math.min(activeMission.bandMaxMHz, +(r.centerFreqMHz + step).toFixed(2))
        ),
      }));
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
    };
  }, [screen, activeMission, plotBearing, canCompleteMission, showClassifyModal, showToast]);

  if (screen === 'hub') {
    return (
      <MissionBriefing
        missions={MISSIONS}
        selectedId={selectedMissionId}
        onSelect={setSelectedMissionId}
        onDeploy={startMission}
        xp={xp}
        completedGrades={completedGrades}
      />
    );
  }

  const missionIndex = MISSIONS.findIndex((m) => m.id === activeMission.id);
  const hasNextMission = missionIndex >= 0 && missionIndex < MISSIONS.length - 1;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      {/* 3D WebGL Viewport */}
      <div
        ref={mountRef}
        onClick={() => {
          if (screen === 'playing' && !showClassifyModal) {
            audioRef.current?.resumeIfNeeded();
            controllerRef.current?.requestPointerLock();
          }
        }}
        style={{ width: '100%', height: '100%', cursor: pointerLocked ? 'none' : 'crosshair' }}
      />

      {/* Gameplay HUD */}
      {screen === 'playing' && (
        <>
          {/* Center Reticle */}
          <div
            style={{
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              pointerEvents: 'none',
              opacity: 0.72,
            }}
          >
            <Crosshair
              size={22}
              color={receiver.antenna === 'yagi' ? '#38bdf8' : '#e2e8f0'}
              strokeWidth={1.6}
            />
          </div>

          {/* Click-to-Look Banner when unlocked */}
          {!pointerLocked && !showClassifyModal && (
            <div
              onClick={() => controllerRef.current?.requestPointerLock()}
              className="hud-panel"
              style={{
                position: 'fixed',
                top: 66,
                left: '50%',
                transform: 'translateX(-50%)',
                padding: '5px 12px',
                fontSize: 11,
                color: '#38bdf8',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                whiteSpace: 'nowrap',
              }}
            >
              <Compass size={13} /> Click or Drag to Look • <span className="kbd">WASD</span> Move • <span className="kbd">←</span><span className="kbd">→</span> Turn • <span className="kbd">X</span> 180°
            </div>
          )}

          {/* Top Bar: Compass & Mission Info */}
          <div
            style={{
              position: 'fixed',
              top: 14,
              left: 14,
              right: 14,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              pointerEvents: 'none',
            }}
          >
            {/* Left: Mission Tag */}
            <div className="hud-panel" style={{ padding: '8px 14px', pointerEvents: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontWeight: 700, fontSize: 14, color: '#38bdf8' }}>
                  {activeMission.codename}
                </span>
                <span className="mono" style={{ fontSize: 12, color: '#cbd5e1' }}>
                  {elapsedSec.toFixed(0)}s
                </span>
                <span className="mono" style={{ fontSize: 11, color: '#94a3b8' }}>
                  ALT {telemetry ? telemetry.elevationM.toFixed(1) : '0.0'}m
                </span>
                <button
                  className="btn"
                  style={{ padding: '3px 8px', fontSize: 11 }}
                  onClick={() => setScreen('hub')}
                >
                  <LogOut size={12} /> HUB
                </button>
              </div>
              <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 4, maxWidth: 360 }}>
                {activeMission.intelHint}
              </div>
            </div>

            {/* Center: Tactical Compass */}
            <div
              className="hud-panel"
              style={{
                padding: '6px 22px',
                display: 'flex',
                alignItems: 'center',
                gap: 14,
              }}
            >
              <span className="mono" style={{ fontSize: 11, color: '#64748b' }}>HDG</span>
              <span className="mono" style={{ fontSize: 18, fontWeight: 700, color: '#e2e8f0' }}>
                {telemetry ? String(Math.round(telemetry.headingDeg)).padStart(3, '0') : '000'}°
              </span>
              <span className="mono" style={{ fontSize: 14, fontWeight: 700, color: '#38bdf8' }}>
                {telemetry ? headingToCardinal(telemetry.headingDeg) : 'N'}
              </span>
            </div>

            {/* Right: Tactical ATAK Map */}
            <div style={{ pointerEvents: 'auto', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
              <TacticalMap
                mission={activeMission}
                playerPos={telemetry?.playerPos ?? activeMission.spawnPos}
                headingRad={telemetry?.headingRad ?? 0}
                antenna={receiver.antenna}
                lobs={lobs}
                fix={fix}
                expanded={mapExpanded}
                showTrueTarget={receiver.rfVisionEnabled}
                onToggleExpand={() => setMapExpanded((v) => !v)}
              />
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-amber" style={{ padding: '6px 10px', fontSize: 11 }} onClick={plotBearing}>
                  <Compass size={13} /> PLOT LOB <span className="kbd">B</span>
                </button>
                {lobs.length > 0 && (
                  <button
                    className="btn"
                    style={{ padding: '6px 9px', fontSize: 11 }}
                    onClick={() => setLobs([])}
                    title="Clear all Lines of Bearing"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Toast Notification */}
          {toast && (
            <div
              className="hud-panel mono"
              style={{
                position: 'fixed',
                top: 122,
                left: '50%',
                transform: 'translateX(-50%)',
                padding: '7px 16px',
                fontSize: 12,
                color: '#34d399',
                borderColor: 'rgba(16, 185, 129, 0.5)',
                zIndex: 25,
              }}
            >
              {toast}
            </div>
          )}

          {/* Target Lock / Spot Report Prompt */}
          {canCompleteMission && !showClassifyModal && (
            <div
              style={{
                position: 'fixed',
                bottom: 245,
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 20,
              }}
            >
              <button
                className="btn btn-emerald pulse-emerald"
                style={{ padding: '10px 22px', fontSize: 14 }}
                onClick={() => {
                  controllerRef.current?.exitPointerLock();
                  setShowClassifyModal(true);
                }}
              >
                <Target size={17} />
                {telemetry?.measurement.canTagTarget
                  ? 'EMITTER FOUND! PRESS [F] TO LOG SPOT REPORT'
                  : 'TRIANGULATION FIX LOCKED! PRESS [F] TO SUBMIT REPORT'}
              </button>
            </div>
          )}

          {/* Bottom-Left: Waterfall & SDR Receiver Controls */}
          <div
            style={{
              position: 'fixed',
              bottom: 14,
              left: 14,
              display: 'flex',
              alignItems: 'flex-end',
              gap: 10,
            }}
          >
            <WaterfallDisplay
              spectrumBins={telemetry?.measurement.spectrumBins ?? null}
              centerFreqMHz={receiver.centerFreqMHz}
              spanMHz={receiver.spanMHz}
              isClipping={telemetry?.measurement.isClipping ?? false}
              tunedDbm={telemetry?.measurement.tunedDbm ?? -105}
              snrDb={telemetry?.measurement.snrDb ?? 0}
              noiseFloorDbm={telemetry?.measurement.noiseFloorDbm ?? -100}
              isMultipathDominant={telemetry?.measurement.isMultipathDominant ?? false}
            />

            {/* Quick Receiver Control Rack */}
            <div className="hud-panel" style={{ padding: '10px 12px', width: 245, display: 'flex', flexDirection: 'column', gap: 9 }}>
              {/* Frequency Slider */}
              <div>
                <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#94a3b8', marginBottom: 3 }}>
                  <span>FREQ [Q/E]</span>
                  <span style={{ color: '#38bdf8' }}>{receiver.centerFreqMHz.toFixed(2)} MHz</span>
                </div>
                <input
                  type="range"
                  className="ew-slider"
                  min={activeMission.bandMinMHz}
                  max={activeMission.bandMaxMHz}
                  step={0.1}
                  value={receiver.centerFreqMHz}
                  onChange={(e) =>
                    setReceiver((r) => ({ ...r, centerFreqMHz: parseFloat(e.target.value) }))
                  }
                />
              </div>

              {/* Gain Slider */}
              <div>
                <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#94a3b8', marginBottom: 3 }}>
                  <span>RF GAIN [ [ / ] ]</span>
                  <span style={{ color: telemetry?.measurement.isClipping ? '#ef4444' : '#cbd5e1' }}>
                    {receiver.gainDb >= 0 ? `+${receiver.gainDb}` : receiver.gainDb} dB
                  </span>
                </div>
                <input
                  type="range"
                  className="ew-slider"
                  min={-10}
                  max={36}
                  step={1}
                  value={receiver.gainDb}
                  onChange={(e) =>
                    setReceiver((r) => ({ ...r, gainDb: parseInt(e.target.value, 10) }))
                  }
                />
              </div>

              {/* Antenna Mode */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <button
                  className={`btn ${receiver.antenna === 'omni' ? 'btn-active' : ''}`}
                  style={{ padding: '5px 6px', fontSize: 11 }}
                  onClick={() => setReceiver((r) => ({ ...r, antenna: 'omni' }))}
                >
                  <Radio size={12} /> OMNI <span className="kbd">1</span>
                </button>
                <button
                  className={`btn ${receiver.antenna === 'yagi' ? 'btn-active' : ''}`}
                  style={{ padding: '5px 6px', fontSize: 11 }}
                  onClick={() => setReceiver((r) => ({ ...r, antenna: 'yagi' }))}
                >
                  YAGI <span className="kbd">2</span>
                </button>
              </div>

              {/* Polarization / Audio / RF Vision */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
                <button
                  className={`btn ${receiver.polarization === 'horizontal' ? 'btn-amber' : ''}`}
                  style={{ padding: '5px 4px', fontSize: 10 }}
                  onClick={() =>
                    setReceiver((r) => ({
                      ...r,
                      polarization: r.polarization === 'vertical' ? 'horizontal' : 'vertical',
                    }))
                  }
                  title="Toggle Antenna Polarization (P)"
                >
                  {receiver.polarization === 'vertical' ? 'V-POL' : 'H-POL'} <span className="kbd">P</span>
                </button>

                <button
                  className={`btn ${receiver.audioEnabled ? 'btn-active' : ''}`}
                  style={{ padding: '5px 4px', fontSize: 10 }}
                  onClick={() => setReceiver((r) => ({ ...r, audioEnabled: !r.audioEnabled }))}
                  title="Toggle RF Audio Demodulator (M)"
                >
                  {receiver.audioEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />} <span className="kbd">M</span>
                </button>

                <button
                  className={`btn ${receiver.rfVisionEnabled ? 'btn-amber' : ''}`}
                  style={{ padding: '5px 4px', fontSize: 10 }}
                  onClick={() => setReceiver((r) => ({ ...r, rfVisionEnabled: !r.rfVisionEnabled }))}
                  title="Toggle Instructor RF Vision Rays (V)"
                >
                  <Eye size={12} /> <span className="kbd">V</span>
                </button>
              </div>
            </div>
          </div>

          {/* Target Classification Spot Report Modal */}
          {showClassifyModal && (
            <div
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(4, 8, 15, 0.72)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 50,
              }}
            >
              <div className="hud-panel" style={{ width: 440, padding: '24px 28px' }}>
                <div className="mono" style={{ fontSize: 11, color: '#34d399', marginBottom: 4 }}>
                  EW SPOT REPORT // FINAL CLASSIFICATION
                </div>
                <h3 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>
                  Classify Signal of Interest
                </h3>
                <p style={{ fontSize: 13, color: '#94a3b8', marginBottom: 18 }}>
                  Based on the waterfall signature and audio demodulation, identify the target emitter&apos;s modulation pattern (+200 bonus pts):
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {(
                    [
                      { id: 'CW', label: 'Continuous Wave (CW) Beacon', desc: 'Steady narrowband carrier with Morse-like tone' },
                      { id: 'BURST_PTT', label: 'Intermittent Push-to-Talk (PTT) Burst', desc: 'Periodic on/off digital burst transmissions' },
                      { id: 'FHSS', label: 'Frequency-Hopping Spread Spectrum (FHSS)', desc: 'Rapidly steps across multiple frequency channels' },
                      { id: 'WIDEBAND', label: 'Wideband Telecom / OFDM Carrier', desc: 'Continuous wide flat-top spectral block' },
                    ] as Array<{ id: ModulationType; label: string; desc: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      className="btn"
                      style={{
                        justifyContent: 'flex-start',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        padding: '10px 14px',
                        gap: 2,
                      }}
                      onClick={() => finishMission(opt.id)}
                    >
                      <span style={{ fontSize: 13.5, color: '#e2e8f0' }}>{opt.label}</span>
                      <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 400 }}>{opt.desc}</span>
                    </button>
                  ))}
                </div>

                <button
                  className="btn"
                  style={{ marginTop: 14, width: '100%' }}
                  onClick={() => setShowClassifyModal(false)}
                >
                  CANCEL & KEEP SEARCHING
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Post-Mission Orbital AAR Overlay */}
      {screen === 'aar' && missionResult && (
        <AARModal
          mission={activeMission}
          result={missionResult}
          hasNextMission={hasNextMission}
          onReplay={() => startMission(activeMission)}
          onNextMission={() => {
            if (hasNextMission) startMission(MISSIONS[missionIndex + 1]);
          }}
          onReturnHub={() => setScreen('hub')}
        />
      )}
    </div>
  );
}

export default App;

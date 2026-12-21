import React, { useEffect, useRef } from 'react';

interface WaterfallDisplayProps {
  spectrumBins: Float32Array | null;
  centerFreqMHz: number;
  spanMHz: number;
  isClipping: boolean;
  tunedDbm: number;
  snrDb: number;
  noiseFloorDbm: number;
  isMultipathDominant: boolean;
}

/** Map normalized amplitude [0..1] to classic SDR thermal/viridis RGB */
function ampToRGB(norm: number): [number, number, number] {
  const v = Math.max(0, Math.min(1, norm));
  if (v < 0.25) {
    const t = v / 0.25;
    return [Math.floor(8 + t * 14), Math.floor(14 + t * 48), Math.floor(38 + t * 95)];
  }
  if (v < 0.52) {
    const t = (v - 0.25) / 0.27;
    return [Math.floor(22 + t * 8), Math.floor(62 + t * 148), Math.floor(133 + t * 50)];
  }
  if (v < 0.78) {
    const t = (v - 0.52) / 0.26;
    return [Math.floor(30 + t * 220), Math.floor(210 + t * 25), Math.floor(183 - t * 150)];
  }
  const t = (v - 0.78) / 0.22;
  return [255, Math.floor(235 - t * 190), Math.floor(33 + t * 25)];
}

export const WaterfallDisplay: React.FC<WaterfallDisplayProps> = ({
  spectrumBins,
  centerFreqMHz,
  spanMHz,
  isClipping,
  tunedDbm,
  snrDb,
  noiseFloorDbm,
  isMultipathDominant,
}) => {
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldRef = useRef<Float32Array>(new Float32Array(256).fill(-120));

  useEffect(() => {
    if (!spectrumBins) return;

    const specCanvas = specCanvasRef.current;
    const wfCanvas = wfCanvasRef.current;
    if (!specCanvas || !wfCanvas) return;

    const sCtx = specCanvas.getContext('2d');
    const wCtx = wfCanvas.getContext('2d');
    if (!sCtx || !wCtx) return;

    const sw = specCanvas.width;
    const sh = specCanvas.height;
    const ww = wfCanvas.width;
    const wh = wfCanvas.height;

    const minDb = -115;
    const maxDb = -18;
    const dbRange = maxDb - minDb;
    const bins = spectrumBins.length;
    const peakHold = peakHoldRef.current;

    // --- 1. Draw Spectrum Analyzer ---
    sCtx.fillStyle = '#060c16';
    sCtx.fillRect(0, 0, sw, sh);

    // Subtle dBm grid lines
    sCtx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    sCtx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = Math.round((sh * i) / 4) + 0.5;
      sCtx.beginPath();
      sCtx.moveTo(0, y);
      sCtx.lineTo(sw, y);
      sCtx.stroke();
    }
    for (let i = 1; i < 6; i++) {
      const x = Math.round((sw * i) / 6) + 0.5;
      sCtx.beginPath();
      sCtx.moveTo(x, 0);
      sCtx.lineTo(x, sh);
      sCtx.stroke();
    }

    // Update peak hold with slow decay
    for (let i = 0; i < bins; i++) {
      const val = spectrumBins[i];
      if (val > peakHold[i]) peakHold[i] = val;
      else peakHold[i] = Math.max(val, peakHold[i] - 0.32);
    }

    // Peak hold ghost trace
    sCtx.beginPath();
    for (let i = 0; i < bins; i++) {
      const x = (i / (bins - 1)) * sw;
      const norm = Math.max(0, Math.min(1, (peakHold[i] - minDb) / dbRange));
      const y = sh - norm * (sh - 6) - 3;
      if (i === 0) sCtx.moveTo(x, y);
      else sCtx.lineTo(x, y);
    }
    sCtx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
    sCtx.lineWidth = 1;
    sCtx.stroke();

    // Live spectrum trace + gradient fill
    sCtx.beginPath();
    for (let i = 0; i < bins; i++) {
      const x = (i / (bins - 1)) * sw;
      const norm = Math.max(0, Math.min(1, (spectrumBins[i] - minDb) / dbRange));
      const y = sh - norm * (sh - 6) - 3;
      if (i === 0) sCtx.moveTo(x, y);
      else sCtx.lineTo(x, y);
    }
    sCtx.strokeStyle = isClipping ? '#ef4444' : '#38bdf8';
    sCtx.lineWidth = 1.6;
    sCtx.stroke();

    sCtx.lineTo(sw, sh);
    sCtx.lineTo(0, sh);
    sCtx.closePath();
    const grad = sCtx.createLinearGradient(0, 0, 0, sh);
    grad.addColorStop(0, isClipping ? 'rgba(239, 68, 68, 0.35)' : 'rgba(56, 189, 248, 0.32)');
    grad.addColorStop(1, 'rgba(6, 12, 22, 0.05)');
    sCtx.fillStyle = grad;
    sCtx.fill();

    // Center tuned frequency reticle
    const cx = Math.round(sw / 2) + 0.5;
    sCtx.strokeStyle = 'rgba(16, 185, 129, 0.85)';
    sCtx.setLineDash([4, 3]);
    sCtx.beginPath();
    sCtx.moveTo(cx, 0);
    sCtx.lineTo(cx, sh);
    sCtx.stroke();
    sCtx.setLineDash([]);

    // --- 2. Scroll Waterfall Down 2px & Paint New Row ---
    wCtx.drawImage(wfCanvas, 0, 0, ww, wh - 2, 0, 2, ww, wh - 2);
    const rowImg = wCtx.createImageData(ww, 2);
    const data = rowImg.data;
    for (let x = 0; x < ww; x++) {
      const binIdx = Math.min(bins - 1, Math.floor((x / ww) * bins));
      const norm = (spectrumBins[binIdx] - minDb) / dbRange;
      const [r, g, b] = ampToRGB(norm);
      for (let row = 0; row < 2; row++) {
        const off = (row * ww + x) * 4;
        data[off] = r;
        data[off + 1] = g;
        data[off + 2] = b;
        data[off + 3] = 255;
      }
    }
    wCtx.putImageData(rowImg, 0, 0);

    // Subtle center marker on waterfall
    wCtx.fillStyle = 'rgba(16, 185, 129, 0.65)';
    wCtx.fillRect(Math.floor(ww / 2), 0, 1, 2);
  }, [spectrumBins, isClipping]);

  const startF = centerFreqMHz - spanMHz / 2;
  const endF = centerFreqMHz + spanMHz / 2;

  return (
    <div className="hud-panel" style={{ padding: '10px 12px', width: 470 }}>
      {/* Header Telemetry Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 6,
          fontSize: 11,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="mono" style={{ color: '#38bdf8', fontWeight: 700, fontSize: 13 }}>
            {centerFreqMHz.toFixed(2)} MHz
          </span>
          <span className="mono" style={{ color: '#94a3b8' }}>
            SPAN {spanMHz.toFixed(1)}M
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isClipping && (
            <span
              className="mono"
              style={{
                background: 'rgba(239,68,68,0.22)',
                color: '#fca5a5',
                border: '1px solid #ef4444',
                padding: '1px 6px',
                borderRadius: 4,
                fontSize: 10,
                fontWeight: 700,
              }}
            >
              ADC CLIP! LOWER GAIN
            </span>
          )}
          {!isClipping && isMultipathDominant && snrDb > 6 && (
            <span
              className="mono"
              style={{
                background: 'rgba(232,121,249,0.2)',
                color: '#f0abfc',
                border: '1px solid #e879f9',
                padding: '1px 6px',
                borderRadius: 4,
                fontSize: 10,
                fontWeight: 700,
              }}
            >
              MULTIPATH BOUNCE
            </span>
          )}
          <span
            className="mono"
            style={{
              color: snrDb > 14 ? '#34d399' : snrDb > 5 ? '#fbbf24' : '#94a3b8',
              fontWeight: 700,
            }}
          >
            {tunedDbm.toFixed(1)} dBm
          </span>
          <span className="mono" style={{ color: '#64748b' }}>
            SNR +{snrDb.toFixed(0)}dB
          </span>
        </div>
      </div>

      {/* Spectrum Line Plot */}
      <canvas
        ref={specCanvasRef}
        width={444}
        height={78}
        style={{
          display: 'block',
          width: '100%',
          height: 78,
          borderRadius: '4px 4px 0 0',
          border: '1px solid rgba(56,189,248,0.2)',
        }}
      />

      {/* Frequency Axis Ticks */}
      <div
        className="mono"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          padding: '2px 2px',
          fontSize: 10,
          color: '#64748b',
          background: '#050a12',
        }}
      >
        <span>{startF.toFixed(1)}</span>
        <span>{(startF + spanMHz * 0.25).toFixed(1)}</span>
        <span style={{ color: '#34d399', fontWeight: 700 }}>{centerFreqMHz.toFixed(2)}</span>
        <span>{(startF + spanMHz * 0.75).toFixed(1)}</span>
        <span>{endF.toFixed(1)}</span>
      </div>

      {/* Scrolling Waterfall */}
      <canvas
        ref={wfCanvasRef}
        width={444}
        height={86}
        style={{
          display: 'block',
          width: '100%',
          height: 86,
          borderRadius: '0 0 4px 4px',
          border: '1px solid rgba(56,189,248,0.2)',
          borderTop: 'none',
        }}
      />

      {/* Signal Strength S-Meter Bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
        <span className="mono" style={{ fontSize: 10, color: '#94a3b8', width: 54 }}>
          SIG LVL
        </span>
        <div
          style={{
            flex: 1,
            height: 7,
            background: 'rgba(15, 23, 42, 0.9)',
            borderRadius: 4,
            overflow: 'hidden',
            border: '1px solid rgba(148,163,184,0.2)',
          }}
        >
          <div
            style={{
              width: `${Math.max(2, Math.min(100, ((tunedDbm - noiseFloorDbm + 4) / 48) * 100))}%`,
              height: '100%',
              background: isClipping
                ? '#ef4444'
                : snrDb > 16
                ? 'linear-gradient(90deg, #0ea5e9, #10b981)'
                : 'linear-gradient(90deg, #0284c7, #f59e0b)',
              transition: 'width 0.06s linear',
            }}
          />
        </div>
      </div>
    </div>
  );
};

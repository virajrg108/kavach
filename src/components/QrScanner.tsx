import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CameraOff, ClipboardPaste } from 'lucide-react';

interface QrScannerProps {
  onScan: (rawText: string) => void;
  onCancel: () => void;
}

export const QrScanner: React.FC<QrScannerProps> = ({ onScan, onCancel }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const scannedRef = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let rafId: number | null = null;
    let stopped = false;

    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Camera API unavailable. Paste the pairing code below instead.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const tick = () => {
          if (stopped || scannedRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (code && code.data) {
                scannedRef.current = true;
                onScan(code.data);
                return;
              }
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        setCameraError('Camera permission denied or no camera found. Paste the pairing code below.');
      }
    };

    void startCamera();

    return () => {
      stopped = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [onScan]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualCode.trim()) {
      onScan(manualCode.trim());
    }
  };

  return (
    <div className="space-y-4">
      <div className="relative aspect-square max-w-[280px] mx-auto rounded-2xl overflow-hidden border border-slate-700 bg-slate-950 flex items-center justify-center">
        {cameraError ? (
          <div className="p-5 text-center space-y-2">
            <CameraOff className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-xs text-slate-400">{cameraError}</p>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-emerald-400/70 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
            <span className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full bg-slate-950/80 px-3 py-1 text-[11px] text-emerald-300 border border-emerald-500/30">
              <Camera className="w-3 h-3" />
              Point at desktop QR
            </span>
          </>
        )}
        <canvas ref={canvasRef} className="hidden" />
      </div>

      <form onSubmit={handleManualSubmit} className="space-y-2">
        <label className="text-xs text-slate-400 flex items-center gap-1.5">
          <ClipboardPaste className="w-3.5 h-3.5" />
          Or paste pairing code
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder='{"v":1,"roomId":...}'
            className="flex-1 min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!manualCode.trim()}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
          >
            Pair
          </button>
        </div>
      </form>

      <button
        type="button"
        onClick={onCancel}
        className="w-full py-2 rounded-xl border border-slate-700 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
      >
        Back
      </button>
    </div>
  );
};

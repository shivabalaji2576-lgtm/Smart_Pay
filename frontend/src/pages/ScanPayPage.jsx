import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import jsQR from 'jsqr';
import { QrCode, Camera, Upload, ShieldCheck, AlertTriangle, ShieldAlert, ArrowRight } from 'lucide-react';
import api from '../services/api';
import { Card, Badge } from '../components/common/UI';
import {
  MotionButton,
  QrScannerOverlay,
  StaggerContainer,
  StaggerItem,
} from '../components/common/MotionPrimitives';
import AdCarousel from '../components/ads/AdCarousel';
import { formatDateTime } from '../utils/format';

const PRESET_QR_TESTS = [
  {
    label: 'Verified Merchant (FreshMart)',
    payload: JSON.stringify({
      protocol: 'SMARTPAY_QR_V1',
      destination: 'freshmart@smartpay',
      merchantName: 'FreshMart Organics Pvt Ltd',
      qrDestinationId: 'QR-DEST-FRESHMART-001',
      amount: 450,
    }),
  },
  {
    label: 'Swapped QR (Destination Mismatch)',
    payload: JSON.stringify({
      protocol: 'SMARTPAY_QR_V1',
      destination: 'rahul3212@smartpay',
      merchantName: 'FreshMart Organics Pvt Ltd',
      qrDestinationId: 'QR-DEST-FRESHMART-001',
      amount: 450,
    }),
  },
  {
    label: 'Reported Suspicious QR',
    payload: JSON.stringify({
      protocol: 'SMARTPAY_QR_V1',
      destination: 'scamalert0001@smartpay',
      merchantName: 'Lucky Cashback Claim',
    }),
  },
  {
    label: 'Unknown Personal QR',
    payload: JSON.stringify({
      protocol: 'SMARTPAY_QR_V1',
      destination: 'priya3211@smartpay',
      name: 'Priya Patel',
    }),
  },
  {
    label: 'Invalid / Corrupted QR',
    payload: 'not-a-valid-payment-qr-string',
  },
];

export default function ScanPayPage() {
  const navigate = useNavigate();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [rawPayload, setRawPayload] = useState('');
  const [expectedMerchantName, setExpectedMerchantName] = useState('');
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [verifying, setVerifying] = useState(false);
  const [personalQr, setPersonalQr] = useState(null);

  async function handleGenerateMyQr() {
    try {
      const res = await api.post('/qr/generate', {});
      setPersonalQr(res.data.data);
    } catch {
      toast.error('Failed to generate personal SmartPay QR');
    }
  }

  async function loadHistory() {
    try {
      const res = await api.get('/qr/history');
      setHistory(res.data.data.history || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadHistory();
    return () => stopCamera();
  }, []);

  function stopCamera() {
    if (videoRef.current?.srcObject) {
      videoRef.current.srcObject.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraActive(true);
        requestAnimationFrame(scanFrameLoop);
      }
    } catch {
      toast.error('Camera unavailable or permission denied. Upload a QR image or use a test payload below.');
    }
  }

  function scanFrameLoop() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.srcObject) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height);
      if (code?.data) {
        stopCamera();
        setRawPayload(code.data);
        verifyPayload(code.data, 'CAMERA');
        return;
      }
    }
    requestAnimationFrame(scanFrameLoop);
  }

  async function handleImageUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        setVerifying(true);
        const res = await api.post('/qr/scan', {
          imageBase64: reader.result,
          expectedMerchantName,
        });
        setResult(res.data.data);
        loadHistory();
      } catch (err) {
        toast.error(err.response?.data?.message || 'Could not decode QR image');
      } finally {
        setVerifying(false);
      }
    };
    reader.readAsDataURL(file);
  }

  async function verifyPayload(payloadToCheck = rawPayload, scanMethod = 'MANUAL_PAYLOAD') {
    if (!payloadToCheck.trim()) {
      toast.error('Paste or select a QR payload first');
      return;
    }
    setVerifying(true);
    try {
      const res = await api.post('/qr/verify', {
        rawPayload: payloadToCheck,
        expectedMerchantName,
        scanMethod,
      });
      setResult(res.data.data);
      loadHistory();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Verification failed');
    } finally {
      setVerifying(false);
    }
  }

  const canProceed =
    result && ['VERIFIED_MERCHANT', 'UNKNOWN_DESTINATION'].includes(result.status);

  return (
    <StaggerContainer className="space-y-5">
      <StaggerItem>
        <div>
          <h1 className="text-xl font-extrabold text-[var(--sp-text)]">QR Shield — Scan & Destination Verification</h1>
          <p className="text-xs text-[var(--sp-muted)]">
            Detects swapped merchant QR stickers, suspicious destinations, and invalid payloads before payment.
          </p>
        </div>
      </StaggerItem>

      <div className="grid gap-6 lg:grid-cols-3">
        <StaggerItem className="lg:col-span-2">
        <Card className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {!cameraActive ? (
              <MotionButton
                onClick={startCamera}
                className="flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold"
              >
                <Camera className="h-4 w-4" /> Scan with Camera
              </MotionButton>
            ) : (
              <MotionButton
                variant="ghost"
                onClick={stopCamera}
                className="flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white"
                style={{ backgroundColor: 'var(--sp-error)' }}
              >
                Stop Camera
              </MotionButton>
            )}
            <label className="sp-surface flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-4 py-2 text-xs font-bold text-[var(--sp-text)] hover:border-[var(--sp-primary)]">
              <Upload className="h-4 w-4" style={{ color: 'var(--sp-accent-ink)' }} />
              <span>Upload QR Image</span>
              <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
            </label>
            <MotionButton
              variant="secondary"
              onClick={handleGenerateMyQr}
              className="flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold"
            >
              <QrCode className="h-4 w-4" /> Generate My QR
            </MotionButton>
          </div>

          {personalQr && (
            <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-indigo-200 bg-[var(--sp-primary-soft)] p-4 text-xs dark:border-indigo-900 dark:bg-[var(--sp-primary-soft)]">
              <img src={personalQr.qrDataUrl} alt="Personal SmartPay QR" className="h-28 w-28 rounded-xl border bg-white p-1" />
              <div className="space-y-1">
                <p className="font-bold">Personal SmartPay QR Generated</p>
                <p className="text-[var(--sp-muted)]">Destination: {personalQr.payload?.destination}</p>
                <button
                  type="button"
                  onClick={() => {
                    setRawPayload(personalQr.payloadString);
                    verifyPayload(personalQr.payloadString, 'MANUAL_PAYLOAD');
                  }}
                  className="rounded-lg sp-btn-primary bg-[var(--sp-primary)] px-3 py-1 text-[11px] font-bold text-white"
                >
                  Test Verify This QR
                </button>
              </div>
            </div>
          )}

          {cameraActive ? (
            <div className="relative overflow-hidden rounded-2xl border border-[var(--sp-border)] bg-black">
              <video ref={videoRef} className="h-64 w-full object-cover" muted playsInline />
              <canvas ref={canvasRef} className="hidden" />
              <QrScannerOverlay />
            </div>
          ) : (
            <div className="relative flex h-44 flex-col items-center justify-center overflow-hidden rounded-2xl border border-[var(--sp-border)] bg-slate-950/90 text-white">
              <QrScannerOverlay />
              <QrCode className="h-12 w-12 opacity-75" style={{ color: 'var(--sp-accent)' }} />
              <p className="mt-2 text-xs font-semibold text-white/90">
                QR Shield Active Scanner Frame
              </p>
              <p className="mt-0.5 text-[11px] text-white/65">
                Start camera, upload an image, or test a preset below
              </p>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold">
              Expected Store / Merchant Name (Optional — checks for sticker replacement)
            </label>
            <input
              type="text"
              value={expectedMerchantName}
              onChange={(e) => setExpectedMerchantName(e.target.value)}
              placeholder="e.g. FreshMart Organics Pvt Ltd"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">QR Payload (Decoded or Test String)</label>
            <textarea
              rows={3}
              value={rawPayload}
              onChange={(e) => setRawPayload(e.target.value)}
              placeholder='Paste SmartPay QR JSON or upi://pay?pa=...'
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PRESET_QR_TESTS.map((t) => (
              <button
                key={t.label}
                type="button"
                onClick={() => {
                  setRawPayload(t.payload);
                  verifyPayload(t.payload, 'MANUAL_PAYLOAD');
                }}
                className="rounded-lg bg-[var(--sp-primary-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--sp-primary-ink)] hover:bg-[var(--sp-primary-soft)] dark:bg-[var(--sp-primary-soft)] dark:text-indigo-200"
              >
                {t.label}
              </button>
            ))}
          </div>

          <MotionButton
            onClick={() => verifyPayload()}
            disabled={verifying}
            className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold disabled:opacity-60"
          >
            <QrCode className="h-4 w-4" />
            {verifying ? 'Verifying with QR Shield...' : 'Verify QR Destination'}
          </MotionButton>

          {result && (
            <div
              className={`rounded-2xl border p-4 ${
                result.status === 'VERIFIED_MERCHANT'
                  ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40'
                  : result.status === 'UNKNOWN_DESTINATION'
                  ? 'border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40'
                  : 'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {result.status === 'VERIFIED_MERCHANT' ? (
                    <ShieldCheck className="h-5 w-5 text-[var(--sp-success-ink)]" />
                  ) : result.status === 'UNKNOWN_DESTINATION' ? (
                    <AlertTriangle className="h-5 w-5 text-[var(--sp-warning-ink)]" />
                  ) : (
                    <ShieldAlert className="h-5 w-5 text-[var(--sp-error-ink)]" />
                  )}
                  <h3 className="text-sm font-extrabold">{result.bannerTitle}</h3>
                </div>
                <Badge status={result.status}>{result.status}</Badge>
              </div>

              {result.decoded && (
                <div className="mt-3 space-y-1 text-xs">
                  <p>
                    <strong>Destination:</strong> {result.decoded.destination}
                  </p>
                  {result.decoded.claimedMerchantName && (
                    <p>
                      <strong>Claimed Name:</strong> {result.decoded.claimedMerchantName}
                    </p>
                  )}
                  {result.decoded.amount && (
                    <p>
                      <strong>Requested Amount:</strong> ₹{result.decoded.amount}
                    </p>
                  )}
                </div>
              )}

              {result.warnings?.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">
                  {result.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}

              {canProceed && result.decoded?.destination && (
                <MotionButton
                  onClick={() =>
                    navigate(
                      `/send-money?to=${encodeURIComponent(result.decoded.destination)}${
                        result.decoded.amount ? `&amount=${result.decoded.amount}` : ''
                      }`
                    )
                  }
                  className="mt-3 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold"
                >
                  <span>Proceed to Send Money</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </MotionButton>
              )}
            </div>
          )}
        </Card>
        </StaggerItem>

        <StaggerItem>
        <Card>
          <h3 className="text-sm font-bold">Recent QR Shield Checks</h3>
          <div className="mt-3 space-y-2.5">
            {history.length === 0 ? (
              <p className="text-xs text-[var(--sp-muted)]">No QR scans recorded yet.</p>
            ) : (
              history.slice(0, 8).map((item) => (
                <div
                  key={item._id}
                  className="rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">
                      {item.decodedDestination || 'Invalid Payload'}
                    </span>
                    <Badge status={item.status}>{item.status}</Badge>
                  </div>
                  <p className="mt-1 text-[10px] text-[var(--sp-muted)]">{formatDateTime(item.createdAt)}</p>
                </div>
              ))
            )}
          </div>
        </Card>
        </StaggerItem>
      </div>

      {/* Merchant Offers Placement */}
      <StaggerItem>
        <AdCarousel placement="MERCHANT_OFFERS" heading="Merchant Offers & QR Deals" compact />
      </StaggerItem>
    </StaggerContainer>
  );
}

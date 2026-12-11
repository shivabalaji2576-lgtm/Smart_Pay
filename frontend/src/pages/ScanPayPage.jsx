import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import jsQR from 'jsqr';
import { BrowserQRCodeReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { ChevronDown, ChevronUp, QrCode, Camera, Upload, ShieldCheck, ShieldAlert, ArrowRight, Download, SwitchCamera } from 'lucide-react';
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
import { parsePaymentQrClient } from '../utils/qrParser';

function formatQrStatusLabel(status) {
  switch (status) {
    case 'VERIFIED_MERCHANT':
      return 'Verified Merchant';
    case 'VERIFIED_PAYMENT_QR':
      return 'Verified Bank / UPI';
    case 'DESTINATION_MISMATCH':
      return 'Swapped QR Blocked';
    case 'REPORTED_SUSPICIOUS':
      return 'Suspicious Blocked';
    case 'UNKNOWN_DESTINATION':
      return 'Unverified Blocked';
    case 'INVALID_QR':
    default:
      return 'Invalid / Blocked';
  }
}

export default function ScanPayPage() {
  const navigate = useNavigate();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const decodingBusyRef = useRef(false);
  const processingScanRef = useRef(false);
  const lastScanRef = useRef({ payload: '', at: 0 });
  const startQrPaymentFlowRef = useRef(null);
  const barcodeDetectorRef = useRef(null);
  const zxingReaderRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [videoDevices, setVideoDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [cameraStatusText, setCameraStatusText] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [rawPayload, setRawPayload] = useState('');
  const [expectedMerchantName, setExpectedMerchantName] = useState('');
  const [showManualCheck, setShowManualCheck] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [verifying, setVerifying] = useState(false);
  const [personalQr, setPersonalQr] = useState(null);

  function getZxingReader() {
    if (!zxingReaderRef.current) {
      const hints = new Map([
        [DecodeHintType.TRY_HARDER, true],
        [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE]],
      ]);
      zxingReaderRef.current = new BrowserQRCodeReader(hints);
    }
    return zxingReaderRef.current;
  }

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

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current?.srcObject) {
      videoRef.current.srcObject = null;
    }
    decodingBusyRef.current = false;
    setCameraActive(false);
  }, []);

  const startQrPaymentFlow = useCallback(
    async (payloadToProcess = rawPayload, scanMethod = 'MANUAL_PAYLOAD', allowRiskyProceed = false) => {
      const cleanPayload = String(payloadToProcess || '').trim();
      if (!cleanPayload) {
        toast.error('Paste or select a QR payload first');
        processingScanRef.current = false;
        return;
      }

      const preCheck = parsePaymentQrClient(cleanPayload);
      if (!preCheck.valid) {
        const msg =
          preCheck.errorMessage ||
          'Unverified or self-created QR code blocked. Only verified payment QRs can be scanned.';
        setCameraError(msg);
        setResult({
          status: 'INVALID_QR',
          isVerifiedPaymentQr: false,
          bannerTitle: 'Unverified QR Blocked',
          warnings: [msg],
          decoded: null,
        });
        toast.error(msg);
        processingScanRef.current = false;
        return;
      }

      setVerifying(true);
      setCameraError('');
      try {
        const res = await api.post('/payments/qr-intents', {
          rawPayload: cleanPayload,
          expectedMerchantName,
          scanMethod,
          allowRiskyProceed,
        });
        const data = res.data?.data;
        loadHistory();

        if (data?.intent?.id) {
          toast.success('QR scanned! Opening payment details...');
          navigate(`/qr-payment/${data.intent.id}`);
          return;
        }

        if (data?.requiresShieldReview && data?.verification) {
          setResult(data.verification);
          toast.error(data.verification.bannerTitle || 'Warning: suspicious or mismatched QR');
          return;
        }
      } catch (err) {
        loadHistory();
        const apiMsg =
          err.response?.data?.message ||
          (!preCheck.valid ? preCheck.errorMessage : 'Unable to validate QR code.');
        setCameraError(apiMsg);
        setResult({
          status: 'INVALID_QR',
          bannerTitle: apiMsg,
          warnings: [apiMsg],
          decoded: null,
        });
        toast.error(apiMsg);
      } finally {
        setVerifying(false);
        processingScanRef.current = false;
      }
    },
    [rawPayload, expectedMerchantName, navigate]
  );

  const verifyPayload = useCallback(
    async (payloadToCheck = rawPayload, scanMethod = 'MANUAL_PAYLOAD') => {
      const cleanPayload = String(payloadToCheck || '').trim();
      if (!cleanPayload) {
        toast.error('Paste or select a QR payload first');
        return;
      }
      setVerifying(true);
      setCameraError('');
      try {
        const res = await api.post('/qr/verify', {
          rawPayload: cleanPayload,
          expectedMerchantName,
          scanMethod,
        });
        const verified = res.data.data;
        setResult(verified);
        loadHistory();

        if (['VERIFIED_MERCHANT', 'VERIFIED_PAYMENT_QR'].includes(verified.status) && verified.isVerifiedPaymentQr !== false && !verified.isSelfQr) {
          toast.success(verified.bannerTitle || 'Verified payment QR');
        } else {
          toast.error(verified.message || verified.bannerTitle || 'Unverified or invalid QR blocked');
        }
      } catch (err) {
        toast.error(err.response?.data?.message || 'Verification failed');
      } finally {
        setVerifying(false);
      }
    },
    [rawPayload, expectedMerchantName]
  );

  useEffect(() => {
    startQrPaymentFlowRef.current = startQrPaymentFlow;
  }, [startQrPaymentFlow]);

  function stretchContrastRgba(imageData) {
    const src = imageData.data;
    let minL = 255;
    let maxL = 0;
    for (let i = 0; i < src.length; i += 4) {
      const luma = (src[i] * 77 + src[i + 1] * 150 + src[i + 2] * 29) >> 8;
      if (luma < minL) minL = luma;
      if (luma > maxL) maxL = luma;
    }
    const span = maxL - minL;
    if (span < 12) return null;
    const out = new Uint8ClampedArray(src.length);
    const scale = 255 / span;
    for (let i = 0; i < src.length; i += 4) {
      const luma = (src[i] * 77 + src[i + 1] * 150 + src[i + 2] * 29) >> 8;
      const v = Math.min(255, Math.max(0, Math.round((luma - minL) * scale)));
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = 255;
    }
    return out;
  }

  async function decodeCanvasQr(sourceElement, srcWidth, srcHeight, { padQuietZone = false } = {}) {
    if (!srcWidth || !srcHeight) return null;

    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        if (!barcodeDetectorRef.current) {
          barcodeDetectorRef.current = new window.BarcodeDetector({ formats: ['qr_code'] });
        }
        const detected = await barcodeDetectorRef.current.detect(sourceElement);
        if (detected?.[0]?.rawValue) {
          return detected[0].rawValue;
        }
      } catch {
        // Fallback cleanly to multi-pass jsQR
      }
    }

    const canvas = canvasRef.current || document.createElement('canvas');
    const pad = padQuietZone ? 28 : 0;
    const scale = Math.min(1, 960 / Math.max(srcWidth, srcHeight));
    const drawW = Math.max(1, Math.round(srcWidth * scale));
    const drawH = Math.max(1, Math.round(srcHeight * scale));
    const targetW = drawW + pad * 2;
    const targetH = drawH + pad * 2;
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    if (pad > 0) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(sourceElement, 0, 0, srcWidth, srcHeight, pad, pad, drawW, drawH);

    // Pass 1: Full-frame ZXing BrowserQRCodeReader (handles dense/angled UPI QRs with HybridBinarizer)
    try {
      const zxingFull = getZxingReader().decodeFromCanvas(canvas);
      const text = zxingFull?.getText?.();
      if (text) return text;
    } catch {
      // NotFoundException on current frame — continue fast multi-pass
    }

    // Pass 2: Full frame jsQR (normal + inverted)
    const fullImg = ctx.getImageData(0, 0, targetW, targetH);
    const fullCode = jsQR(fullImg.data, targetW, targetH, { inversionAttempts: 'attemptBoth' });
    if (fullCode?.data) return fullCode.data;

    // Pass 3: Center square crop (focuses on QR inside reticle for webcam distance/clutter)
    const side = Math.min(srcWidth, srcHeight);
    const cropSide = Math.max(64, Math.round(side * 0.68));
    const sx = Math.max(0, Math.round((srcWidth - cropSide) / 2));
    const sy = Math.max(0, Math.round((srcHeight - cropSide) / 2));
    const cropOut = Math.min(640, cropSide);
    const cropPad = padQuietZone ? 24 : 16;
    const cw = cropOut + cropPad * 2;
    canvas.width = cw;
    canvas.height = cw;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, cw, cw);
    ctx.drawImage(sourceElement, sx, sy, cropSide, cropSide, cropPad, cropPad, cropOut, cropOut);

    try {
      const zxingCenter = getZxingReader().decodeFromCanvas(canvas);
      const centerText = zxingCenter?.getText?.();
      if (centerText) return centerText;
    } catch {
      // ignore
    }

    const centerImg = ctx.getImageData(0, 0, cw, cw);
    const centerCode = jsQR(centerImg.data, cw, cw, { inversionAttempts: 'attemptBoth' });
    if (centerCode?.data) return centerCode.data;

    // Pass 4: Contrast-stretched luminance (helps washed-out/glared phone screens on webcam)
    const stretched = stretchContrastRgba(centerImg);
    if (stretched) {
      const highContrastCode = jsQR(stretched, cw, cw, { inversionAttempts: 'attemptBoth' });
      if (highContrastCode?.data) return highContrastCode.data;
    }

    // Pass 5: Horizontally mirrored center check (handles mirrored webcam feeds)
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, cw, cw);
    ctx.translate(cw, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(sourceElement, sx, sy, cropSide, cropSide, cropPad, cropPad, cropOut, cropOut);
    ctx.restore();
    try {
      const zxingMirror = getZxingReader().decodeFromCanvas(canvas);
      const mirrorText = zxingMirror?.getText?.();
      if (mirrorText) return mirrorText;
    } catch {
      // ignore
    }
    const mirrorImg = ctx.getImageData(0, 0, cw, cw);
    const mirrorCode = jsQR(mirrorImg.data, cw, cw, { inversionAttempts: 'attemptBoth' });
    if (mirrorCode?.data) return mirrorCode.data;

    return null;
  }

  useEffect(() => {
    loadHistory();
    const handleInvalidated = (ev) => {
      const token = ev.detail?.qrToken;
      if (token) {
        setPersonalQr((prev) =>
          prev && prev.qrToken === token ? { ...prev, status: 'INVALIDATED' } : prev
        );
      }
    };
    window.addEventListener('smartpay:qr-invalidated', handleInvalidated);
    return () => {
      window.removeEventListener('smartpay:qr-invalidated', handleInvalidated);
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!cameraActive || !streamRef.current) return undefined;

    const video = videoRef.current;
    if (!video) return undefined;

    let cancelled = false;
    let lastTick = 0;

    const beginLoop = () => {
      const scanLoop = async (now) => {
        if (cancelled || !streamRef.current || !videoRef.current) return;

        if (
          now - lastTick >= 100 &&
          videoRef.current.readyState >= 2 &&
          videoRef.current.videoWidth > 0 &&
          !decodingBusyRef.current &&
          !processingScanRef.current
        ) {
          lastTick = now;
          decodingBusyRef.current = true;
          const vw = videoRef.current.videoWidth;
          const vh = videoRef.current.videoHeight;
          setCameraStatusText(`Live ${vw}×${vh} — hold QR inside the scanning frame`);
          try {
            const decoded = await decodeCanvasQr(videoRef.current, vw, vh);
            if (decoded && !cancelled) {
              const trimmed = decoded.trim();
              const prev = lastScanRef.current;
              const isDuplicateBurst = prev.payload === trimmed && Date.now() - prev.at < 4000;
              if (!isDuplicateBurst && !processingScanRef.current) {
                lastScanRef.current = { payload: trimmed, at: Date.now() };
                const clientCheck = parsePaymentQrClient(trimmed);
                if (!clientCheck.valid) {
                  const blockMsg =
                    clientCheck.errorMessage ||
                    'Unverified or non-payment QR ignored. Point camera at a verified payment QR.';
                  setCameraStatusText('Unverified QR blocked — keep aiming at a verified payment QR');
                  setCameraError(blockMsg);
                  toast.error(blockMsg);
                  return;
                }
                processingScanRef.current = true;
                stopCamera();
                setRawPayload(trimmed);
                await startQrPaymentFlowRef.current?.(trimmed, 'CAMERA');
                return;
              }
            }
          } finally {
            decodingBusyRef.current = false;
          }
        }

        if (!cancelled && streamRef.current) {
          rafRef.current = requestAnimationFrame(scanLoop);
        }
      };

      rafRef.current = requestAnimationFrame(scanLoop);
    };

    video.muted = true;
    video.playsInline = true;
    video.srcObject = streamRef.current;
    const onLoaded = () => {
      video.play().catch(() => {});
      if (!cancelled) beginLoop();
    };

    if (video.readyState >= 1) {
      onLoaded();
    } else {
      video.addEventListener('loadedmetadata', onLoaded, { once: true });
      video.play().catch(() => {});
    }

    return () => {
      cancelled = true;
      video.removeEventListener('loadedmetadata', onLoaded);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cameraActive, stopCamera]);

  function isFrontCameraLabel(label = '') {
    return /(front|user|selfie|facetime)/i.test(String(label || ''));
  }

  function isBackCameraLabel(label = '') {
    return /(back|rear|environment|world)/i.test(String(label || ''));
  }

  async function startCamera(explicitDeviceId = '') {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      const isHttpsNeeded =
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1';
      const msg = isHttpsNeeded
        ? 'Camera access is blocked by your phone browser on HTTP. Open the HTTPS SmartPay link (not http://192.168...) or tap "Camera Photo" next to Upload QR Image.'
        : 'Camera API is unavailable in this browser. Tap "Camera Photo" or "Upload QR Image" below.';
      setCameraError(msg);
      toast.error(msg);
      return;
    }

    try {
      stopCamera();
      processingScanRef.current = false;
      lastScanRef.current = { payload: '', at: 0 };

      // Strictly request rear/back camera (environment facingMode) first — never front camera
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: explicitDeviceId
            ? { deviceId: { exact: explicitDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: { exact: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (constraintErr) {
        if (
          constraintErr?.name === 'OverconstrainedError' ||
          constraintErr?.name === 'ConstraintNotSatisfiedError'
        ) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          }).catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }));
        } else {
          throw constraintErr;
        }
      }

      let activeTrack = stream.getVideoTracks()[0];
      let activeSettings = activeTrack?.getSettings?.() || {};
      let activeId = activeSettings.deviceId || explicitDeviceId;

      // Enumerate devices once permission is granted and reject any front/selfie camera
      try {
        const refreshed = await navigator.mediaDevices.enumerateDevices();
        const cams = refreshed.filter((d) => d.kind === 'videoinput');
        const backCams = cams.filter(
          (c) => isBackCameraLabel(c.label) && !isFrontCameraLabel(c.label)
        );
        const nonFrontCams = cams.filter((c) => !isFrontCameraLabel(c.label));
        const allowedRearCams = backCams.length > 0 ? backCams : nonFrontCams;
        setVideoDevices(allowedRearCams);

        const activeIsFront =
          activeSettings.facingMode === 'user' ||
          isFrontCameraLabel(activeTrack?.label);

        if (activeIsFront) {
          const replacement =
            backCams.find((c) => c.deviceId && c.deviceId !== activeId) ||
            nonFrontCams.find((c) => c.deviceId && c.deviceId !== activeId);

          stream.getTracks().forEach((t) => t.stop());

          if (!replacement?.deviceId) {
            const frontBlockedMsg =
              'Front camera is disabled for QR scanning. Only the rear/back camera can scan QRs — or upload a QR image below.';
            setCameraError(frontBlockedMsg);
            toast.error(frontBlockedMsg);
            return;
          }

          stream = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: replacement.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
          activeTrack = stream.getVideoTracks()[0];
          activeSettings = activeTrack?.getSettings?.() || {};
          activeId = activeSettings.deviceId || replacement.deviceId;
        } else if (!explicitDeviceId && activeSettings.facingMode !== 'environment' && backCams.length > 0) {
          const preferredBack = backCams[0];
          if (preferredBack?.deviceId && preferredBack.deviceId !== activeId) {
            stream.getTracks().forEach((t) => t.stop());
            stream = await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: preferredBack.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: false,
            });
            activeTrack = stream.getVideoTracks()[0];
            activeSettings = activeTrack?.getSettings?.() || {};
            activeId = activeSettings.deviceId || preferredBack.deviceId;
          }
        }
      } catch {
        // Ignore device enumeration errors if track is already environment-facing
        if (activeSettings.facingMode === 'user' || isFrontCameraLabel(activeTrack?.label)) {
          stream.getTracks().forEach((t) => t.stop());
          const frontBlockedMsg =
            'Front camera is disabled for QR scanning. Please allow back/rear camera access or upload a QR image.';
          setCameraError(frontBlockedMsg);
          toast.error(frontBlockedMsg);
          return;
        }
      }

      if (activeId) setSelectedDeviceId(activeId);
      streamRef.current = stream;
      setCameraStatusText('Starting back camera...');
      setCameraActive(true);
    } catch (err) {
      let msg =
        'Back camera permission denied or unavailable. Please upload a QR image instead.';
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        msg =
          'Camera permission denied. Allow rear camera access in browser settings or upload a QR image below.';
      } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
        msg = 'No rear/back camera device detected. Please upload a QR image below.';
      } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
        msg = 'Back camera is currently in use by another app. Close other camera apps and try again.';
      }
      setCameraError(msg);
      toast.error(msg);
    }
  }

  function handleSwitchCamera() {
    const rearOnly = videoDevices.filter((d) => !isFrontCameraLabel(d.label));
    if (rearOnly.length < 2) return;
    const idx = rearOnly.findIndex((d) => d.deviceId === selectedDeviceId);
    const next = rearOnly[(idx + 1) % rearOnly.length];
    if (next?.deviceId) {
      startCamera(next.deviceId);
    }
  }

  async function decodeImageFileInBrowser(file) {
    const objectUrl = URL.createObjectURL(file);
    try {
      // First pass: direct ZXing decodeFromImageUrl
      try {
        const zxingRes = await getZxingReader().decodeFromImageUrl(objectUrl);
        const text = zxingRes?.getText?.();
        if (text) return text;
      } catch {
        // Fallback to multi-pass canvas decode
      }

      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Invalid image'));
        el.src = objectUrl;
      });
      return await decodeCanvasQr(img, img.naturalWidth || img.width, img.naturalHeight || img.height, {
        padQuietZone: true,
      });
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  async function handleImageUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    stopCamera();
    setCameraError('');
    setVerifying(true);
    try {
      const browserDecoded = await decodeImageFileInBrowser(file);
      if (browserDecoded) {
        setRawPayload(browserDecoded);
        await startQrPaymentFlow(browserDecoded, 'IMAGE_UPLOAD');
        return;
      }

      // Fallback to backend Jimp + ZXing + jsQR decoding
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });

      const res = await api.post('/qr/scan', {
        imageBase64: dataUrl,
        expectedMerchantName,
      });
      const verified = res.data.data;
      if (
        verified?.isVerifiedPaymentQr &&
        ['VERIFIED_MERCHANT', 'VERIFIED_PAYMENT_QR'].includes(verified.status) &&
        !verified.isSelfQr &&
        verified?.log?.rawPayload
      ) {
        setRawPayload(verified.log.rawPayload);
        await startQrPaymentFlow(verified.log.rawPayload, 'IMAGE_UPLOAD');
        return;
      }

      setResult(verified);
      loadHistory();
      const errMsg =
        verified?.message ||
        verified?.warnings?.[0] ||
        verified?.bannerTitle ||
        'Unverified or invalid QR blocked. Only verified payment QRs can be scanned.';
      setCameraError(errMsg);
      toast.error(errMsg);
    } catch (err) {
      const msg = err.response?.data?.message || 'Could not detect a valid QR code in that image.';
      setCameraError(msg);
      toast.error(msg);
    } finally {
      setVerifying(false);
    }
  }

  const canProceed = Boolean(
    result &&
      ['VERIFIED_MERCHANT', 'VERIFIED_PAYMENT_QR'].includes(result.status) &&
      result.isVerifiedPaymentQr !== false &&
      !result.isSelfQr &&
      result.decoded?.destination
  );

  return (
    <StaggerContainer className="space-y-5">
      <StaggerItem>
        <div>
          <h1 className="text-xl font-extrabold text-[var(--sp-text)]">Scan &amp; Pay</h1>
          <p className="text-xs text-[var(--sp-muted)]">
            Scan verified Merchant, Bank Account, or UPI app QRs (PhonePe, GPay, Paytm, BHIM). Unverified &amp; self-made QRs are blocked.
          </p>
        </div>
      </StaggerItem>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <StaggerItem className="min-w-0 lg:col-span-2">
        <Card className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {!cameraActive ? (
              <MotionButton
                onClick={() => startCamera()}
                className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-[11px] font-bold sm:gap-2 sm:px-4 sm:text-xs"
              >
                <Camera className="h-4 w-4 shrink-0" /> <span>Scan Camera</span>
              </MotionButton>
            ) : (
              <MotionButton
                variant="ghost"
                onClick={stopCamera}
                className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-[11px] font-bold text-white sm:gap-2 sm:px-4 sm:text-xs"
                style={{ backgroundColor: 'var(--sp-error)' }}
              >
                Stop Camera
              </MotionButton>
            )}
            <label className="sp-surface flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-[11px] font-bold text-[var(--sp-text)] hover:border-[var(--sp-primary)] sm:gap-2 sm:px-4 sm:text-xs">
              <Upload className="h-4 w-4 shrink-0" style={{ color: 'var(--sp-accent-ink)' }} />
              <span>Upload QR</span>
              <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
            </label>
            <label className="sp-surface flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-3 py-2 text-[11px] font-bold text-[var(--sp-text)] hover:border-[var(--sp-primary)] sm:gap-2 sm:px-4 sm:text-xs">
              <Camera className="h-4 w-4 shrink-0" style={{ color: 'var(--sp-primary-ink)' }} />
              <span>Camera Photo</span>
              <input type="file" accept="image/*" capture="environment" onChange={handleImageUpload} className="hidden" />
            </label>
            <MotionButton
              variant="secondary"
              onClick={handleGenerateMyQr}
              className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-[11px] font-bold sm:gap-2 sm:px-4 sm:text-xs"
            >
              <QrCode className="h-4 w-4 shrink-0" /> <span>My QR</span>
            </MotionButton>
          </div>

          {personalQr && (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-indigo-200 bg-[var(--sp-primary-soft)] p-4 text-center text-xs dark:border-indigo-900 dark:bg-[var(--sp-primary-soft)] sm:flex-row sm:items-center sm:gap-4 sm:text-left">
              <div className="relative shrink-0">
                <img
                  src={personalQr.qrDataUrl}
                  alt="Personal SmartPay QR"
                  className={`h-28 w-28 rounded-xl border bg-white p-1 ${
                    personalQr.status === 'INVALIDATED' ? 'opacity-30 grayscale' : ''
                  }`}
                />
                {personalQr.status === 'INVALIDATED' && (
                  <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/55 px-2 text-center text-[10px] font-extrabold text-white">
                    PAID &amp; INVALID
                  </span>
                )}
              </div>
              <div className="w-full min-w-0 space-y-1.5 sm:flex-1">
                <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                  <p className="font-bold text-[var(--sp-text)]">Personal SmartPay QR</p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      personalQr.status === 'INVALIDATED'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {personalQr.status === 'INVALIDATED' ? 'INVALIDATED (PAID)' : 'ACTIVE (SINGLE-USE)'}
                  </span>
                </div>
                <p className="break-all text-[var(--sp-muted)]">Destination: {personalQr.payload?.destination}</p>
                {personalQr.status === 'INVALIDATED' ? (
                  <p className="font-semibold text-[var(--sp-error-ink)]">
                    Payment completed — this QR is now invalid. Click My QR for a fresh code.
                  </p>
                ) : (
                  <p className="text-[11px] font-medium text-[var(--sp-primary-ink)]">
                    Share this QR for others to pay you — scanning your own QR is blocked.
                  </p>
                )}
                <div className="flex flex-wrap justify-center gap-2 pt-1 sm:justify-start">
                  <a
                    href={personalQr.qrDataUrl}
                    download="smartpay-qr.png"
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--sp-border)] bg-[var(--sp-surface)] px-3 py-1.5 text-[11px] font-bold text-[var(--sp-text)]"
                  >
                    <Download className="h-3 w-3" />
                    Download PNG
                  </a>
                </div>
              </div>
            </div>
          )}

          {cameraError && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--sp-warning-soft)',
                borderColor: 'color-mix(in srgb, var(--sp-warning) 35%, transparent)',
                color: 'var(--sp-text)',
              }}
            >
              <span>{cameraError}</span>
              {!cameraActive && (
                <button
                  type="button"
                  onClick={() => startCamera()}
                  className="rounded-lg bg-black/15 px-2.5 py-1 text-[11px] font-bold hover:bg-black/25 dark:bg-white/15 dark:hover:bg-white/25"
                >
                  Scan Again
                </button>
              )}
            </div>
          )}

          <canvas ref={canvasRef} className="hidden" />

          {cameraActive ? (
            <div className="relative overflow-hidden rounded-2xl border border-[var(--sp-border)] bg-black">
              <video ref={videoRef} className="h-72 w-full object-cover" autoPlay muted playsInline />
              <QrScannerOverlay />
              {videoDevices.length > 1 && (
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  className="absolute right-3 top-3 z-10 inline-flex items-center gap-1 rounded-xl bg-black/65 px-2.5 py-1.5 text-[11px] font-bold text-white backdrop-blur-xs hover:bg-black/80"
                >
                  <SwitchCamera className="h-3.5 w-3.5" />
                  Switch Camera
                </button>
              )}
              <div className="absolute inset-x-0 bottom-2 text-center">
                <span className="rounded-full bg-black/65 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-xs">
                  {cameraStatusText || 'Align QR code inside the frame...'}
                </span>
              </div>
            </div>
          ) : (
            <div className="relative flex h-44 flex-col items-center justify-center overflow-hidden rounded-2xl border border-[var(--sp-border)] bg-slate-950/90 px-4 text-center text-white">
              <QrScannerOverlay />
              <QrCode className="h-11 w-11 opacity-80" style={{ color: 'var(--sp-accent)' }} />
              <p className="mt-2 text-xs font-bold text-white/95">
                Verified Payment QR Scanner
              </p>
              <p className="mt-0.5 text-[11px] text-white/70">
                Tap Scan Camera or Upload QR to scan a verified payment code
              </p>
            </div>
          )}

          {/* Optional Collapsible Manual QR Payload Checker */}
          <div className="rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)]">
            <button
              type="button"
              onClick={() => setShowManualCheck((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-bold text-[var(--sp-text)]"
            >
              <span>Manual QR Payload Check (Optional)</span>
              {showManualCheck ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-[var(--sp-muted)]" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-[var(--sp-muted)]" />
              )}
            </button>
            {showManualCheck && (
              <div className="space-y-3 border-t border-[var(--sp-border)] p-3.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold">
                    Expected Store / Merchant Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={expectedMerchantName}
                    onChange={(e) => setExpectedMerchantName(e.target.value)}
                    placeholder="e.g. FreshMart Organics Pvt Ltd"
                    className="w-full rounded-xl border border-slate-200 bg-[var(--sp-surface)] px-3 py-2 text-sm dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">QR Payload String</label>
                  <textarea
                    rows={2}
                    value={rawPayload}
                    onChange={(e) => setRawPayload(e.target.value)}
                    placeholder="Paste verified upi://pay?pa=... or SmartPay QR JSON"
                    className="w-full rounded-xl border border-slate-200 bg-[var(--sp-surface)] p-2.5 font-mono text-xs dark:border-slate-700"
                  />
                </div>
                <MotionButton
                  onClick={() => verifyPayload()}
                  disabled={verifying}
                  className="flex w-full items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold disabled:opacity-60"
                >
                  <QrCode className="h-4 w-4" />
                  {verifying ? 'Verifying with QR Shield...' : 'Verify QR Destination'}
                </MotionButton>
              </div>
            )}
          </div>

          {result && (
            <div
              className={`rounded-2xl border p-4 ${
                ['VERIFIED_MERCHANT', 'VERIFIED_PAYMENT_QR'].includes(result.status) &&
                result.isVerifiedPaymentQr !== false &&
                !result.isSelfQr
                  ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40'
                  : 'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40'
              }`}
            >
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-2">
                  {['VERIFIED_MERCHANT', 'VERIFIED_PAYMENT_QR'].includes(result.status) &&
                  result.isVerifiedPaymentQr !== false &&
                  !result.isSelfQr ? (
                    <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--sp-success-ink)]" />
                  ) : (
                    <ShieldAlert className="h-5 w-5 shrink-0 text-[var(--sp-error-ink)]" />
                  )}
                  <h3 className="min-w-0 break-words text-sm font-extrabold">{result.bannerTitle}</h3>
                </div>
                <Badge status={result.status}>{formatQrStatusLabel(result.status)}</Badge>
              </div>

              {result.decoded && (
                <div className="mt-3 space-y-1 break-words text-xs">
                  <p className="break-all">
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
                    startQrPaymentFlow(result.log?.rawPayload || rawPayload, 'MANUAL_PAYLOAD', false)
                  }
                  disabled={verifying}
                  className="mt-3 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold"
                >
                  <span>Proceed to QR Payment Details</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </MotionButton>
              )}
            </div>
          )}
        </Card>
        </StaggerItem>

        <StaggerItem className="min-w-0">
        <Card>
          <h3 className="text-sm font-bold">Recent QR Shield Checks</h3>
          <div className="mt-3 space-y-2.5">
            {history.length === 0 ? (
              <p className="text-xs text-[var(--sp-muted)]">No QR scans recorded yet.</p>
            ) : (
              history.slice(0, 6).map((item) => (
                <div
                  key={item._id}
                  className="space-y-1 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/60"
                >
                  <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="min-w-0 break-all font-semibold text-[var(--sp-text)]">
                      {item.claimedMerchantName || item.decodedDestination || 'Invalid Payload'}
                    </span>
                    <Badge status={item.status}>{formatQrStatusLabel(item.status)}</Badge>
                  </div>
                  {item.claimedMerchantName && item.decodedDestination && (
                    <p className="break-all font-mono text-[10px] text-[var(--sp-muted)]">
                      {item.decodedDestination}
                    </p>
                  )}
                  <p className="text-[10px] text-[var(--sp-muted)]">{formatDateTime(item.createdAt)}</p>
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

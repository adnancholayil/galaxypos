import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode'
import * as ZXingNS from 'html5-qrcode/third_party/zxing-js.umd'
import { Camera, Flashlight, ImagePlus, Keyboard, RefreshCw, ScanBarcode } from 'lucide-react'
import { PixelButton, PixelInput, PixelModal } from './ui/PixelComponents'

interface BarcodeScannerModalProps {
  open: boolean
  onClose: () => void
  onDetected: (code: string) => void
  title?: string
}

interface NativeBarcodeResult {
  rawValue?: string
}

interface NativeBarcodeDetector {
  detect: (source: ImageBitmapSource) => Promise<NativeBarcodeResult[]>
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector
  getSupportedFormats?: () => Promise<string[]>
}

interface ZXingRuntime {
  BarcodeFormat: Record<string, number>
  DecodeHintType: Record<string, number>
  HTMLCanvasElementLuminanceSource: new (canvas: HTMLCanvasElement) => unknown
  HybridBinarizer: new (source: unknown) => unknown
  BinaryBitmap: new (binarizer: unknown) => unknown
  MultiFormatReader: new () => {
    setHints?: (hints: Map<number, unknown>) => void
    decode: (bitmap: unknown, hints?: Map<number, unknown>) => { text?: string }
  }
}

const ZXing = ZXingNS as unknown as ZXingRuntime

const FILE_SCANNER_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
  Html5QrcodeSupportedFormats.UPC_EAN_EXTENSION,
]

const NATIVE_DETECTOR_FORMATS = [
  'ean_13',
  'ean_8',
  'code_128',
  'code_39',
  'code_93',
  'upc_a',
  'upc_e',
  'itf',
  'codabar',
  'qr_code',
  'data_matrix',
]

function createZXingReader() {
  const formats = [
    ZXing.BarcodeFormat.EAN_13,
    ZXing.BarcodeFormat.EAN_8,
    ZXing.BarcodeFormat.CODE_128,
    ZXing.BarcodeFormat.CODE_39,
    ZXing.BarcodeFormat.CODE_93,
    ZXing.BarcodeFormat.UPC_A,
    ZXing.BarcodeFormat.UPC_E,
    ZXing.BarcodeFormat.ITF,
    ZXing.BarcodeFormat.CODABAR,
    ZXing.BarcodeFormat.QR_CODE,
    ZXing.BarcodeFormat.DATA_MATRIX,
    ZXing.BarcodeFormat.UPC_EAN_EXTENSION,
  ].filter((f) => typeof f === 'number')

  const hints = new Map<number, unknown>()
  hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, formats)
  hints.set(ZXing.DecodeHintType.TRY_HARDER, true)

  const reader = new ZXing.MultiFormatReader()
  if (typeof reader.setHints === 'function') {
    reader.setHints(hints)
  }
  return { reader, hints }
}

function decodeCanvasWithZXing(
  canvas: HTMLCanvasElement,
  reader: { decode: (bitmap: unknown, hints?: Map<number, unknown>) => { text?: string } },
  hints: Map<number, unknown>
): string | null {
  try {
    const luminance = new ZXing.HTMLCanvasElementLuminanceSource(canvas)
    const bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(luminance))
    const result = reader.decode(bitmap, hints)
    const text = result?.text?.trim()
    return text || null
  } catch {
    return null
  }
}

/**
 * Computes the visible source rectangle inside `video` when rendered with `object-cover`.
 * Ensures the cropped scan region always matches what the user sees inside the aim guide.
 */
function getVisibleVideoCrop(video: HTMLVideoElement) {
  const vw = video.videoWidth
  const vh = video.videoHeight
  const cw = video.clientWidth || vw
  const ch = video.clientHeight || vh
  if (!vw || !vh || !cw || !ch) {
    return { sx: 0, sy: 0, sw: vw, sh: vh }
  }
  const videoAspect = vw / vh
  const boxAspect = cw / ch
  if (Math.abs(videoAspect - boxAspect) < 0.02) {
    return { sx: 0, sy: 0, sw: vw, sh: vh }
  }
  if (videoAspect > boxAspect) {
    // Video wider than container -> left/right clipped
    const visibleW = Math.round(vh * boxAspect)
    return { sx: Math.round((vw - visibleW) / 2), sy: 0, sw: visibleW, sh: vh }
  }
  // Video taller than container (common on mobile portrait) -> top/bottom clipped
  const visibleH = Math.round(vw / boxAspect)
  return { sx: 0, sy: Math.round((vh - visibleH) / 2), sw: vw, sh: visibleH }
}

function formatCameraError(err: unknown): string {
  const raw =
    typeof err === 'string'
      ? err
      : err instanceof Error
        ? err.message
        : err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message || '')
          : ''
  const lower = raw.toLowerCase()
  if (lower.includes('permission') || lower.includes('notallowed') || lower.includes('denied')) {
    return 'Camera permission was blocked. Enable camera access in browser site settings, or scan a photo / type manually below.'
  }
  if (lower.includes('https') || lower.includes('secure')) {
    return 'Camera requires HTTPS. Open the HTTPS site URL or scan a photo / enter barcode manually below.'
  }
  return raw
    ? `Camera unavailable (${raw}). Scan a photo or enter barcode manually below.`
    : 'Camera unavailable. Check camera permission, scan a photo, or enter barcode manually below.'
}

export function BarcodeScannerModal({
  open,
  onClose,
  onDetected,
  title = 'Scan Product Barcode',
}: BarcodeScannerModalProps) {
  const [manualCode, setManualCode] = useState('')
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [scanNotice, setScanNotice] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [videoDevices, setVideoDevices] = useState<Array<{ deviceId: string; label: string }>>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null)
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchEnabled, setTorchEnabled] = useState(false)
  const [scanningFile, setScanningFile] = useState(false)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const currentDeviceIdRef = useRef<string | null>(null)
  const detectedRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const onDetectedRef = useRef(onDetected)
  const onCloseRef = useRef(onClose)

  const fileRegionId = 'gm-barcode-file-scanner-region'

  useEffect(() => {
    onDetectedRef.current = onDetected
    onCloseRef.current = onClose
  }, [onDetected, onClose])

  useEffect(() => {
    if (!open) {
      setSelectedDeviceId(null)
      currentDeviceIdRef.current = null
      setVideoDevices([])
      setTorchSupported(false)
      setTorchEnabled(false)
      setScanNotice(null)
    }
  }, [open])

  const emitDetected = useCallback((rawCode: string) => {
    const clean = rawCode.trim()
    if (!clean || detectedRef.current) return
    detectedRef.current = true
    try {
      navigator.vibrate?.(35)
    } catch {
      // ignore unsupported vibration API
    }
    onDetectedRef.current(clean)
    onCloseRef.current()
  }, [])

  useEffect(() => {
    if (!open) return

    let cancelled = false
    let scanTimer: number | null = null
    let nativeTimer: number | null = null

    detectedRef.current = false
    setCameraError(null)
    setScanNotice(null)
    setScanning(false)
    setTorchSupported(false)
    setTorchEnabled(false)

    const stopCurrentStream = () => {
      const activeStream = streamRef.current
      streamRef.current = null
      if (activeStream) {
        activeStream.getTracks().forEach((track) => {
          try {
            track.stop()
          } catch {
            // ignore track stop error
          }
        })
      }
      if (videoRef.current) {
        try {
          videoRef.current.pause()
          videoRef.current.srcObject = null
        } catch {
          // ignore
        }
      }
    }

    const startNativeDetectorLoop = async (videoEl: HTMLVideoElement) => {
      const DetectorCtor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor })
        .BarcodeDetector
      if (!DetectorCtor) return

      try {
        let formats = NATIVE_DETECTOR_FORMATS
        if (typeof DetectorCtor.getSupportedFormats === 'function') {
          const supported = await DetectorCtor.getSupportedFormats()
          formats = NATIVE_DETECTOR_FORMATS.filter((f) => supported.includes(f))
        }
        if (formats.length === 0 || cancelled) return

        const detector = new DetectorCtor({ formats })
        let busy = false
        nativeTimer = window.setInterval(async () => {
          if (cancelled || detectedRef.current || busy) return
          if (videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) return
          busy = true
          try {
            const found = await detector.detect(videoEl)
            if (!cancelled && !detectedRef.current && Array.isArray(found) && found.length > 0) {
              const firstCode = found.find((item) => item.rawValue && item.rawValue.trim())?.rawValue
              if (firstCode) {
                emitDetected(firstCode)
              }
            }
          } catch {
            // ignore frame decode error
          } finally {
            busy = false
          }
        }, 120)
      } catch {
        // Native BarcodeDetector unavailable; ZXing multi-pass runs across all platforms
      }
    }

    const startZXingLoop = (videoEl: HTMLVideoElement) => {
      const { reader, hints } = createZXingReader()
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return

      let passIndex = 0

      scanTimer = window.setInterval(() => {
        if (cancelled || detectedRef.current) return
        if (videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) return

        const { sx, sy, sw, sh } = getVisibleVideoCrop(videoEl)
        if (!sw || !sh) return

        const pass = passIndex % 4
        passIndex += 1

        try {
          if (pass === 0 || pass === 2) {
            // Pass A: High-res horizontal scan band matching the aim frame (crisp 1D barcode bars)
            const cropW = Math.max(120, Math.round(sw * 0.88))
            const cropH = Math.max(80, Math.round(sh * 0.64))
            const cropX = sx + Math.round((sw - cropW) / 2)
            const cropY = sy + Math.round((sh - cropH) / 2)
            const targetW = Math.min(960, Math.max(cropW, 640))
            const targetH = Math.max(120, Math.round((targetW * cropH) / cropW))
            canvas.width = targetW
            canvas.height = targetH
            ctx.drawImage(videoEl, cropX, cropY, cropW, cropH, 0, 0, targetW, targetH)
          } else if (pass === 1) {
            // Pass B: Full visible frame (handles close/wide QR & DataMatrix & off-center barcodes)
            const scale = Math.min(1, 960 / Math.max(sw, sh))
            canvas.width = Math.max(240, Math.round(sw * scale))
            canvas.height = Math.max(180, Math.round(sh * scale))
            ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
          } else {
            // Pass C: 90-degree rotated center crop (handles vertical/sideways 1D barcodes)
            const cropW = Math.max(120, Math.round(sw * 0.72))
            const cropH = Math.max(120, Math.round(sh * 0.85))
            const cropX = sx + Math.round((sw - cropW) / 2)
            const cropY = sy + Math.round((sh - cropH) / 2)
            const targetH = Math.min(800, cropH)
            const targetW = Math.max(160, Math.round((targetH * cropW) / cropH))
            canvas.width = targetH
            canvas.height = targetW
            ctx.save()
            ctx.translate(canvas.width / 2, canvas.height / 2)
            ctx.rotate(Math.PI / 2)
            ctx.drawImage(videoEl, cropX, cropY, cropW, cropH, -targetW / 2, -targetH / 2, targetW, targetH)
            ctx.restore()
          }

          const code = decodeCanvasWithZXing(canvas, reader, hints)
          if (code) {
            emitDetected(code)
          }
        } catch {
          // ignore transient frame errors
        }
      }, 110)
    }

    const startCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Camera access requires HTTPS or a supported browser. Scan a photo or enter barcode manually below.')
          return
        }

        stopCurrentStream()
        if (cancelled) return

        const constraintCandidates: MediaStreamConstraints[] = selectedDeviceId
          ? [
              {
                audio: false,
                video: {
                  deviceId: { exact: selectedDeviceId },
                  width: { ideal: 1920 },
                  height: { ideal: 1080 },
                },
              },
              {
                audio: false,
                video: {
                  deviceId: { exact: selectedDeviceId },
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                },
              },
              { audio: false, video: { deviceId: { exact: selectedDeviceId } } },
            ]
          : [
              {
                audio: false,
                video: {
                  facingMode: { ideal: 'environment' },
                  width: { ideal: 1920 },
                  height: { ideal: 1080 },
                },
              },
              {
                audio: false,
                video: {
                  facingMode: { ideal: 'environment' },
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                },
              },
              { audio: false, video: { facingMode: 'environment' } },
              { audio: false, video: true },
            ]

        let stream: MediaStream | null = null
        let lastErr: unknown = null

        for (const constraints of constraintCandidates) {
          if (cancelled) return
          try {
            stream = await navigator.mediaDevices.getUserMedia(constraints)
            break
          } catch (err) {
            lastErr = err
          }
        }

        if (!stream) {
          throw lastErr || new Error('Camera device could not start')
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }

        const videoEl = videoRef.current
        if (!videoEl) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }

        streamRef.current = stream
        videoEl.playsInline = true
        videoEl.muted = true
        videoEl.autoplay = true
        videoEl.setAttribute('playsinline', 'true')
        videoEl.setAttribute('webkit-playsinline', 'true')
        videoEl.setAttribute('muted', 'true')
        videoEl.setAttribute('autoplay', 'true')
        videoEl.srcObject = stream

        await new Promise<void>((resolve) => {
          let settled = false
          const finish = () => {
            if (settled) return
            settled = true
            videoEl.removeEventListener('loadedmetadata', finish)
            videoEl.removeEventListener('playing', finish)
            resolve()
          }
          videoEl.addEventListener('loadedmetadata', finish)
          videoEl.addEventListener('playing', finish)
          void videoEl.play().then(finish).catch(finish)
          window.setTimeout(finish, 900)
        })

        if (cancelled) {
          stopCurrentStream()
          return
        }

        setScanning(true)
        startZXingLoop(videoEl)
        void startNativeDetectorLoop(videoEl)

        const videoTrack = stream.getVideoTracks()[0]
        if (videoTrack) {
          try {
            const caps = (videoTrack.getCapabilities?.() || {}) as MediaTrackCapabilities & {
              focusMode?: string[]
              torch?: boolean
            }
            if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
              await videoTrack.applyConstraints({
                advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
              })
            }
            if (caps.torch) {
              setTorchSupported(true)
            }
            const settings = videoTrack.getSettings?.()
            if (settings?.deviceId) {
              currentDeviceIdRef.current = settings.deviceId
            }
          } catch {
            // ignore unsupported track capabilities
          }
        }

        try {
          if (navigator.mediaDevices?.enumerateDevices) {
            const allDevices = await navigator.mediaDevices.enumerateDevices()
            if (!cancelled) {
              const cams = allDevices
                .filter((d) => d.kind === 'videoinput' && d.deviceId)
                .map((d, idx) => ({
                  deviceId: d.deviceId,
                  label: d.label || `Camera ${idx + 1}`,
                }))
              setVideoDevices(cams)
            }
          }
        } catch {
          // ignore device enumeration errors
        }
      } catch (err) {
        if (!cancelled) {
          setScanning(false)
          setCameraError(formatCameraError(err))
        }
      }
    }

    void startCamera()

    return () => {
      cancelled = true
      if (scanTimer !== null) {
        window.clearInterval(scanTimer)
      }
      if (nativeTimer !== null) {
        window.clearInterval(nativeTimer)
      }
      stopCurrentStream()
      setScanning(false)
    }
  }, [open, selectedDeviceId, emitDetected])

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0]
    if (!track || !torchSupported) return
    const next = !torchEnabled
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      })
      setTorchEnabled(next)
    } catch {
      setScanNotice('Flashlight control is not available on this camera lens.')
    }
  }

  const handleSwitchCamera = () => {
    if (videoDevices.length < 2) return
    const currentId = selectedDeviceId || currentDeviceIdRef.current
    const currentIdx = videoDevices.findIndex((d) => d.deviceId === currentId)
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % videoDevices.length : 0
    setSelectedDeviceId(videoDevices[nextIdx].deviceId)
  }

  const handleScanPhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setScanningFile(true)
    setScanNotice(null)
    try {
      const fileScanner = new Html5Qrcode(fileRegionId, {
        formatsToSupport: FILE_SCANNER_FORMATS,
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        verbose: false,
      })
      try {
        const result = await fileScanner.scanFile(file, false)
        if (result && result.trim()) {
          emitDetected(result)
          return
        }
        setScanNotice('No barcode found in that photo. Try a clearer close-up or type manually.')
      } finally {
        try {
          fileScanner.clear()
        } catch {
          // ignore
        }
      }
    } catch {
      setScanNotice('Could not read barcode from photo. Hold closer with good lighting or type manually.')
    } finally {
      setScanningFile(false)
    }
  }

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!manualCode.trim()) return
    emitDetected(manualCode)
    setManualCode('')
  }

  return (
    <PixelModal
      open={open}
      onClose={onClose}
      title={title}
      subtitle="Align barcode inside frame or type manually"
    >
      <div className="space-y-2.5">
        <div id={fileRegionId} className="hidden" aria-hidden="true" />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handleScanPhotoFile}
        />

        {!cameraError && (
          <div className="relative h-[176px] sm:h-[220px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 dark:border-slate-700">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full object-cover"
            />
            {scanning ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-[62%] w-[82%] rounded-xl border-2 border-white/75 shadow-[0_0_0_9999px_rgba(2,6,23,0.38)]">
                  <div className="h-full w-full flex items-center justify-center">
                    <div className="h-[1.5px] w-[92%] bg-emerald-400/80 animate-pulse" />
                  </div>
                </div>
              </div>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center gap-2 bg-slate-950/90 text-xs text-slate-300">
                <Camera className="h-4 w-4 animate-pulse" />
                <span>Starting camera…</span>
              </div>
            )}
          </div>
        )}

        {(scanning || cameraError) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {torchSupported && (
                <PixelButton
                  type="button"
                  size="sm"
                  variant={torchEnabled ? 'tonal' : 'secondary'}
                  onClick={handleToggleTorch}
                >
                  <Flashlight className="h-3.5 w-3.5" />
                  {torchEnabled ? 'Flash On' : 'Flash'}
                </PixelButton>
              )}
              {videoDevices.length > 1 && (
                <PixelButton type="button" size="sm" variant="secondary" onClick={handleSwitchCamera}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Switch Camera
                </PixelButton>
              )}
            </div>
            <PixelButton
              type="button"
              size="sm"
              variant="secondary"
              loading={scanningFile}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus className="h-3.5 w-3.5" />
              Scan Photo
            </PixelButton>
          </div>
        )}

        {cameraError && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            {cameraError}
          </div>
        )}

        {scanNotice && (
          <div className="rounded-xl border border-sky-200 bg-sky-50 p-2 text-xs text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300">
            {scanNotice}
          </div>
        )}

        <form onSubmit={handleManualSubmit} className="space-y-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <PixelInput
            autoFocus={Boolean(cameraError)}
            label="Manual Barcode / SKU Entry"
            placeholder="Type or paste barcode number..."
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            leftIcon={<Keyboard className="h-4 w-4" />}
          />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </PixelButton>
            <PixelButton type="submit" size="sm" disabled={!manualCode.trim()}>
              <ScanBarcode className="h-4 w-4" />
              Use Barcode
            </PixelButton>
          </div>
        </form>
      </div>
    </PixelModal>
  )
}

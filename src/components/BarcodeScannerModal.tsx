import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode'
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

const SUPPORTED_BARCODE_FORMATS = [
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
    return 'Camera permission was blocked. Enable camera access in browser site settings, or type/upload photo below.'
  }
  if (lower.includes('https') || lower.includes('secure')) {
    return 'Camera requires HTTPS. Open the HTTPS site URL or enter barcode manually below.'
  }
  return raw
    ? `Camera unavailable (${raw}). You can scan a photo or enter barcode manually below.`
    : 'Camera unavailable. Check camera permission, scan a photo, or enter barcode manually below.'
}

function applyInlineVideoAttributes(container: HTMLElement | null) {
  const videoEl = container?.querySelector('video')
  if (!videoEl) return null
  videoEl.playsInline = true
  videoEl.muted = true
  videoEl.autoplay = true
  videoEl.setAttribute('playsinline', 'true')
  videoEl.setAttribute('webkit-playsinline', 'true')
  videoEl.setAttribute('muted', 'true')
  videoEl.setAttribute('autoplay', 'true')
  return videoEl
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

  const scannerRef = useRef<Html5Qrcode | null>(null)
  const currentDeviceIdRef = useRef<string | null>(null)
  const isRunningRef = useRef(false)
  const stopPromiseRef = useRef<Promise<void>>(Promise.resolve())
  const detectedRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const onDetectedRef = useRef(onDetected)
  const onCloseRef = useRef(onClose)

  const regionId = 'gm-barcode-scanner-region'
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
    onDetectedRef.current(clean)
    onCloseRef.current()
  }, [])

  useEffect(() => {
    if (!open) return

    let cancelled = false
    let observer: MutationObserver | null = null
    let nativeDetectorTimer: number | null = null

    detectedRef.current = false
    setCameraError(null)
    setScanNotice(null)
    setScanning(false)
    setTorchSupported(false)
    setTorchEnabled(false)

    const stopScannerSafely = async (inst: Html5Qrcode | null) => {
      if (!inst) return
      const runStop = async () => {
        try {
          if (isRunningRef.current) {
            await inst.stop()
          }
        } catch {
          // ignore stop errors when camera was not active
        }
        try {
          inst.clear()
        } catch {
          // ignore clear errors
        }
        isRunningRef.current = false
      }
      const next = stopPromiseRef.current.then(runStop, runStop)
      stopPromiseRef.current = next
      await next
    }

    const startNativeVideoDetector = async (videoEl: HTMLVideoElement) => {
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
        let detecting = false
        nativeDetectorTimer = window.setInterval(async () => {
          if (cancelled || detectedRef.current || detecting) return
          if (videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) return
          detecting = true
          try {
            const found = await detector.detect(videoEl)
            if (!cancelled && !detectedRef.current && Array.isArray(found) && found.length > 0) {
              const firstCode = found.find((item) => item.rawValue && item.rawValue.trim())?.rawValue
              if (firstCode) {
                emitDetected(firstCode)
              }
            }
          } catch {
            // ignore transient frame read errors
          } finally {
            detecting = false
          }
        }, 180)
      } catch {
        // Native BarcodeDetector unavailable or rejected formats; ZXing continues cleanly
      }
    }

    const startScanner = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Camera access requires HTTPS or a supported browser. Scan a photo or enter barcode manually below.')
          return
        }

        // Wait if an earlier close cleanup is still stopping camera hardware
        await stopPromiseRef.current
        if (cancelled) return

        const container = document.getElementById(regionId)
        if (!container) return

        // Ensure iOS Safari sees playsinline/muted BEFORE Html5Qrcode triggers video.play()
        observer = new MutationObserver(() => {
          applyInlineVideoAttributes(container)
        })
        observer.observe(container, { childList: true, subtree: true })

        const baseScanConfig = {
          fps: 12,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const safeMaxW = Math.max(50, viewfinderWidth - 12)
            const safeMaxH = Math.max(50, viewfinderHeight - 12)
            const width = Math.min(Math.max(160, Math.floor(viewfinderWidth * 0.88)), safeMaxW)
            const height = Math.min(
              Math.max(96, Math.floor(Math.min(viewfinderHeight * 0.62, width * 0.58))),
              safeMaxH
            )
            return { width, height }
          },
          disableFlip: false,
        }

        const onSuccess = (decodedText: string) => {
          if (cancelled) return
          emitDetected(decodedText)
        }

        const attemptStart = async (
          cameraSource: string | MediaTrackConstraints,
          videoConstraints?: MediaTrackConstraints
        ) => {
          const scanner = new Html5Qrcode(regionId, {
            formatsToSupport: SUPPORTED_BARCODE_FORMATS,
            experimentalFeatures: { useBarCodeDetectorIfSupported: false },
            verbose: false,
          })
          scannerRef.current = scanner
          isRunningRef.current = false
          try {
            await scanner.start(
              cameraSource,
              videoConstraints ? { ...baseScanConfig, videoConstraints } : baseScanConfig,
              onSuccess,
              () => {}
            )
            isRunningRef.current = true
            return scanner
          } catch (err) {
            isRunningRef.current = false
            await stopScannerSafely(scanner)
            scannerRef.current = null
            throw err
          }
        }

        let activeScanner: Html5Qrcode | null = null
        let lastErr: unknown = null

        const candidates: Array<{
          src: string | MediaTrackConstraints
          constraints?: MediaTrackConstraints
        }> = selectedDeviceId
          ? [
              {
                src: selectedDeviceId,
                constraints: {
                  deviceId: { exact: selectedDeviceId },
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                },
              },
              { src: selectedDeviceId },
            ]
          : [
              {
                src: { facingMode: 'environment' },
                constraints: {
                  facingMode: { ideal: 'environment' },
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                },
              },
              { src: { facingMode: 'environment' } },
              {
                src: { facingMode: 'user' },
                constraints: {
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                },
              },
            ]

        for (const c of candidates) {
          if (cancelled) return
          try {
            activeScanner = await attemptStart(c.src, c.constraints)
            break
          } catch (err) {
            lastErr = err
          }
        }

        // Fallback: enumerate cameras (handles older/strict desktop webcams or browser quirks)
        if (!activeScanner && !cancelled && !selectedDeviceId) {
          try {
            const cameras = await Html5Qrcode.getCameras()
            if (cameras && cameras.length > 0) {
              const preferred =
                cameras.find((cam) => /back|rear|environment|main/i.test(cam.label)) ||
                cameras[cameras.length - 1]
              try {
                activeScanner = await attemptStart(preferred.id)
              } catch (camErr) {
                lastErr = camErr
                if (cameras[0] && cameras[0].id !== preferred.id) {
                  activeScanner = await attemptStart(cameras[0].id)
                }
              }
            }
          } catch (enumErr) {
            lastErr = enumErr
          }
        }

        if (!activeScanner) {
          throw lastErr || new Error('Camera device could not start')
        }

        if (cancelled) {
          await stopScannerSafely(activeScanner)
          return
        }

        const videoEl = applyInlineVideoAttributes(document.getElementById(regionId))
        setScanning(true)

        // Start full-HD native BarcodeDetector alongside ZXing where supported (Android/Edge/macOS)
        if (videoEl) {
          void startNativeVideoDetector(videoEl)
        }

        // Probe capabilities gently (continuous autofocus + torch) and list cameras for 1-tap switch
        try {
          const caps = activeScanner.getRunningTrackCapabilities() as MediaTrackCapabilities & {
            focusMode?: string[]
            torch?: boolean
          }
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            await activeScanner.applyVideoConstraints({
              advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
            })
          }
          if (caps.torch) {
            setTorchSupported(true)
          }
        } catch {
          // ignore unsupported continuous focus / torch probe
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
              const settings = activeScanner.getRunningTrackSettings()
              if (settings.deviceId) {
                currentDeviceIdRef.current = settings.deviceId
              }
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

    const timer = window.setTimeout(startScanner, 80)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      if (nativeDetectorTimer !== null) {
        window.clearInterval(nativeDetectorTimer)
      }
      if (observer) {
        observer.disconnect()
      }
      const inst = scannerRef.current
      scannerRef.current = null
      void stopScannerSafely(inst)
      setScanning(false)
    }
  }, [open, selectedDeviceId, emitDetected])

  const handleToggleTorch = async () => {
    const inst = scannerRef.current
    if (!inst || !isRunningRef.current || !torchSupported) return
    const next = !torchEnabled
    try {
      await inst.applyVideoConstraints({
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
        formatsToSupport: SUPPORTED_BARCODE_FORMATS,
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
      subtitle="Scan with camera, photo, or type barcode manually"
    >
      <div className="space-y-3">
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
          <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 dark:border-slate-700">
            <div
              id={regionId}
              className="w-full [&_video]:!block [&_video]:!h-auto [&_video]:!w-full"
            />
            {!scanning && (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-300">
                <Camera className="h-4 w-4 animate-pulse" />
                <span>Starting camera…</span>
              </div>
            )}
          </div>
        )}

        {(scanning || cameraError) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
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
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            {cameraError}
          </div>
        )}

        {scanNotice && (
          <div className="rounded-xl border border-sky-200 bg-sky-50 p-2.5 text-xs text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300">
            {scanNotice}
          </div>
        )}

        <form onSubmit={handleManualSubmit} className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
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

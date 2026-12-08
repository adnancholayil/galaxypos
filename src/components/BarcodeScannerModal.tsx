import React, { useEffect, useRef, useState } from 'react'
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode'
import { Camera, Keyboard, ScanBarcode } from 'lucide-react'
import { PixelButton, PixelInput, PixelModal } from './ui/PixelComponents'

interface BarcodeScannerModalProps {
  open: boolean
  onClose: () => void
  onDetected: (code: string) => void
  title?: string
}

const SUPPORTED_BARCODE_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.QR_CODE,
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
    return 'Camera permission was blocked. Enable camera access in browser site settings, or type manually below.'
  }
  if (lower.includes('https') || lower.includes('secure')) {
    return 'Camera requires HTTPS. Open the HTTPS site URL or enter barcode manually below.'
  }
  return raw
    ? `Camera unavailable (${raw}). Enter barcode manually below.`
    : 'Camera unavailable. Check camera permission or enter barcode manually below.'
}

export function BarcodeScannerModal({
  open,
  onClose,
  onDetected,
  title = 'Scan Product Barcode',
}: BarcodeScannerModalProps) {
  const [manualCode, setManualCode] = useState('')
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const isRunningRef = useRef(false)
  const onDetectedRef = useRef(onDetected)
  const onCloseRef = useRef(onClose)
  const regionId = 'gm-barcode-scanner-region'

  useEffect(() => {
    onDetectedRef.current = onDetected
    onCloseRef.current = onClose
  }, [onDetected, onClose])

  useEffect(() => {
    if (!open) return

    let cancelled = false
    setCameraError(null)
    setScanning(false)

    const stopScannerSafely = async (inst: Html5Qrcode | null) => {
      if (!inst) return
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

    const startScanner = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Camera access requires HTTPS or a supported browser. Enter barcode manually below.')
          return
        }

        const scanConfig = {
          fps: 12,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
            width: Math.max(180, Math.floor(Math.min(viewfinderWidth * 0.84, 260))),
            height: Math.max(90, Math.floor(Math.min(viewfinderHeight * 0.62, 130))),
          }),
          disableFlip: false,
        }

        const onSuccess = (decodedText: string) => {
          if (cancelled) return
          const clean = decodedText.trim()
          if (clean) {
            onDetectedRef.current(clean)
            onCloseRef.current()
          }
        }

        const attemptStart = async (
          cameraSource: string | MediaTrackConstraints,
          useNativeDetector: boolean
        ) => {
          const scanner = new Html5Qrcode(regionId, {
            formatsToSupport: SUPPORTED_BARCODE_FORMATS,
            experimentalFeatures: { useBarCodeDetectorIfSupported: useNativeDetector },
            verbose: false,
          })
          scannerRef.current = scanner
          try {
            await scanner.start(cameraSource, scanConfig, onSuccess, () => {})
            return scanner
          } catch (err) {
            await stopScannerSafely(scanner)
            scannerRef.current = null
            throw err
          }
        }

        // 1. Prefer direct facingMode constraint first (reliable on both iPhone Safari & multi-lens Android)
        let activeScanner: Html5Qrcode | null = null
        let lastErr: unknown = null

        const candidates: Array<{ src: string | MediaTrackConstraints; native: boolean }> = [
          { src: { facingMode: 'environment' }, native: true },
          { src: { facingMode: 'environment' }, native: false },
          { src: { facingMode: { ideal: 'environment' } }, native: false },
        ]

        for (const c of candidates) {
          if (cancelled) return
          try {
            activeScanner = await attemptStart(c.src, c.native)
            break
          } catch (err) {
            lastErr = err
          }
        }

        // 2. Fallback to explicit enumerated camera IDs (desktop webcams or restricted Android builds)
        if (!activeScanner && !cancelled) {
          try {
            const cameras = await Html5Qrcode.getCameras()
            if (cameras && cameras.length > 0) {
              const preferred =
                cameras.find((cam) => /back|rear|environment|main/i.test(cam.label)) ||
                cameras[cameras.length - 1]
              try {
                activeScanner = await attemptStart(preferred.id, false)
              } catch (camErr) {
                lastErr = camErr
                if (cameras[0] && cameras[0].id !== preferred.id) {
                  activeScanner = await attemptStart(cameras[0].id, false)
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

        isRunningRef.current = true
        if (cancelled) {
          await stopScannerSafely(activeScanner)
          return
        }

        // Enforce inline playback on iOS Safari & fit video height inside compact mobile frame
        const container = document.getElementById(regionId)
        const videoEl = container?.querySelector('video')
        if (videoEl) {
          videoEl.setAttribute('playsinline', 'true')
          videoEl.setAttribute('muted', 'true')
          videoEl.setAttribute('autoplay', 'true')
        }
        setScanning(true)
      } catch (err) {
        if (!cancelled) {
          setScanning(false)
          setCameraError(formatCameraError(err))
        }
      }
    }

    const timer = setTimeout(startScanner, 120)

    return () => {
      cancelled = true
      clearTimeout(timer)
      const inst = scannerRef.current
      scannerRef.current = null
      stopScannerSafely(inst)
      setScanning(false)
    }
  }, [open])

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!manualCode.trim()) return
    onDetectedRef.current(manualCode.trim())
    setManualCode('')
    onCloseRef.current()
  }

  return (
    <PixelModal
      open={open}
      onClose={onClose}
      title={title}
      subtitle="Scan with camera or type barcode manually"
    >
      <div className="space-y-3">
        {!cameraError && (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 dark:border-slate-700 max-h-[210px] sm:max-h-[260px]">
            <div
              id={regionId}
              className="w-full max-h-[210px] sm:max-h-[260px] overflow-hidden [&_video]:max-h-[210px] [&_video]:sm:max-h-[260px] [&_video]:w-full [&_video]:object-cover"
            />
            {!scanning && (
              <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-300">
                <Camera className="h-4 w-4 animate-pulse" />
                <span>Starting camera…</span>
              </div>
            )}
          </div>
        )}

        {cameraError && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            {cameraError}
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

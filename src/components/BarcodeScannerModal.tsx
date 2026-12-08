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
        // ignore stop errors when camera was not started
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

        const scanner = new Html5Qrcode(regionId, {
          formatsToSupport: SUPPORTED_BARCODE_FORMATS,
          verbose: false,
        })
        scannerRef.current = scanner

        let cameraConfig: string | MediaTrackConstraints = { facingMode: { ideal: 'environment' } }
        try {
          const cameras = await Html5Qrcode.getCameras()
          if (cameras && cameras.length > 0) {
            const backCam =
              cameras.find((c) => /back|rear|environment/i.test(c.label)) || cameras[cameras.length - 1]
            cameraConfig = backCam.id
          }
        } catch {
          cameraConfig = { facingMode: { ideal: 'environment' } }
        }

        if (cancelled) {
          await stopScannerSafely(scanner)
          return
        }

        await scanner.start(
          cameraConfig,
          {
            fps: 12,
            qrbox: { width: 250, height: 140 },
          },
          (decodedText) => {
            if (cancelled) return
            const clean = decodedText.trim()
            if (clean) {
              onDetectedRef.current(clean)
              onCloseRef.current()
            }
          },
          () => {
            // ignore frame-level decode misses
          }
        )

        isRunningRef.current = true
        if (cancelled) {
          await stopScannerSafely(scanner)
          return
        }

        // Enforce inline playback on iOS Safari video elements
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
          setCameraError(
            err instanceof Error
              ? `Camera unavailable (${err.message}). Enter barcode manually below.`
              : 'Camera unavailable. Enter barcode manually below.'
          )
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
      subtitle="Point your mobile or webcam camera at the barcode, or type it manually."
    >
      <div className="space-y-4">
        {!cameraError && (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 dark:border-slate-700">
            <div id={regionId} className="min-h-[210px] w-full" />
            {!scanning && (
              <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-300">
                <Camera className="h-4 w-4 animate-pulse" />
                <span>Starting camera…</span>
              </div>
            )}
          </div>
        )}

        {cameraError && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            {cameraError}
          </div>
        )}

        <form onSubmit={handleManualSubmit} className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <PixelInput
            autoFocus={Boolean(cameraError)}
            label="Manual Barcode / SKU Entry"
            placeholder="Type or paste barcode number..."
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            leftIcon={<Keyboard className="h-4 w-4" />}
          />
          <div className="flex justify-end gap-2">
            <PixelButton type="button" variant="secondary" onClick={onClose}>
              Cancel
            </PixelButton>
            <PixelButton type="submit" disabled={!manualCode.trim()}>
              <ScanBarcode className="h-4 w-4" />
              Use Barcode
            </PixelButton>
          </div>
        </form>
      </div>
    </PixelModal>
  )
}

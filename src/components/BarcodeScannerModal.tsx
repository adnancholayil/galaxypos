import React, { useEffect, useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { Camera, Keyboard, ScanBarcode } from 'lucide-react'
import { PixelButton, PixelInput, PixelModal } from './ui/PixelComponents'

interface BarcodeScannerModalProps {
  open: boolean
  onClose: () => void
  onDetected: (code: string) => void
  title?: string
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
  const regionId = 'gm-barcode-scanner-region'

  useEffect(() => {
    if (!open) return

    let cancelled = false
    setCameraError(null)

    const startScanner = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Camera access is not supported in this browser. Use manual entry below.')
          return
        }

        const scanner = new Html5Qrcode(regionId)
        scannerRef.current = scanner
        setScanning(true)

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 240, height: 140 },
          },
          (decodedText) => {
            if (cancelled) return
            const clean = decodedText.trim()
            if (clean) {
              onDetected(clean)
              onClose()
            }
          },
          () => {
            // ignore frame-level scan misses
          }
        )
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

    // Wait a tick for modal DOM node to mount
    const timer = setTimeout(startScanner, 120)

    return () => {
      cancelled = true
      clearTimeout(timer)
      if (scannerRef.current) {
        const s = scannerRef.current
        scannerRef.current = null
        s.stop()
          .then(() => s.clear())
          .catch(() => {})
      }
      setScanning(false)
    }
  }, [open, onClose, onDetected])

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!manualCode.trim()) return
    onDetected(manualCode.trim())
    setManualCode('')
    onClose()
  }

  return (
    <PixelModal
      open={open}
      onClose={onClose}
      title={title}
      subtitle="Point your mobile or webcam camera at the barcode, or type it manually."
    >
      <div className="space-y-4">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 dark:border-slate-700">
          <div id={regionId} className="min-h-[220px] w-full" />
          {!scanning && !cameraError && (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-300">
              <Camera className="h-4 w-4 animate-pulse" />
              <span>Starting camera…</span>
            </div>
          )}
        </div>

        {cameraError && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            {cameraError}
          </div>
        )}

        <form onSubmit={handleManualSubmit} className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <PixelInput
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

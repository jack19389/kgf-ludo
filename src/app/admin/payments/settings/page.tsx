"use client";

import { useState, useEffect, useRef } from "react";
import { 
  CreditCard, 
  Save, 
  History, 
  CheckCircle, 
  AlertTriangle, 
  UploadCloud, 
  QrCode, 
  Smartphone, 
  Copy, 
  ExternalLink, 
  Sparkles,
  RefreshCw,
  Info,
  HelpCircle,
  Zap
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";
import { 
  BrowserQRCodeReader, 
  MultiFormatReader, 
  RGBLuminanceSource, 
  BinaryBitmap, 
  HybridBinarizer, 
  DecodeHintType, 
  BarcodeFormat 
} from "@zxing/library";
import jsQR from "jsqr";
import QRCode from "qrcode";

export default function DynamicQRSettingsPage() {
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [config, setConfig] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Form states
  const [qrImagePreview, setQrImagePreview] = useState<string>("");
  const [qrImageUrl, setQrImageUrl] = useState<string>("");
  const [upiId, setUpiId] = useState<string>("");
  const [payeeName, setPayeeName] = useState<string>("KGF LUDO");
  const [rawDecoded, setRawDecoded] = useState<string>("");
  const [detectedEngine, setDetectedEngine] = useState<string>("");
  const [decodeStatus, setDecodeStatus] = useState<"idle" | "scanning" | "success" | "failed">("idle");
  const [failReason, setFailReason] = useState<string>("");

  // Dynamic simulation test
  const [testAmount, setTestAmount] = useState<number>(499.85);
  const [simulatedQrUrl, setSimulatedQrUrl] = useState<string>("");

  const fetchConfig = async () => {
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/payments/qr-config', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load config");
      
      setConfig(data);
      if (data.upiId) setUpiId(data.upiId);
      if (data.payeeName) setPayeeName(data.payeeName);
      if (data.qrImageUrl) {
        setQrImageUrl(data.qrImageUrl);
        setQrImagePreview(data.qrImageUrl);
      }
      if (data.rawQrData) setRawDecoded(data.rawQrData);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) fetchConfig();
  }, [user]);

  // Update the live simulated Dynamic QR code whenever upiId, payeeName, or testAmount changes
  useEffect(() => {
    if (!upiId) {
      setSimulatedQrUrl("");
      return;
    }

    const cleanUpi = upiId.trim();
    const cleanPayee = (payeeName || "KGF LUDO").trim();
    const cleanAmount = Number(testAmount || 100).toFixed(2);
    const simulatedUri = `upi://pay?pa=${cleanUpi}&pn=${encodeURIComponent(cleanPayee)}&am=${cleanAmount}&tr=TEST_SIM_${Date.now().toString(36).toUpperCase()}&tn=Deposit_Demo&cu=INR`;

    QRCode.toDataURL(simulatedUri, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#000000",
        light: "#ffffff"
      }
    })
      .then((url) => setSimulatedQrUrl(url))
      .catch((err) => console.error("Error generating simulated QR:", err));
  }, [upiId, payeeName, testAmount]);

  /**
   * Multi-Engine & Multi-Pass QR Scanner:
   * Uses both ZXing (Zebra Crossing) with HybridBinarizer and jsQR with multi-scale
   * normalization and center-crop to handle full-screen mobile screenshots (PhonePe, Paytm, GPay).
   */
  const scanQrDeep = async (img: HTMLImageElement): Promise<{ text: string; engine: string } | null> => {
    // Helper to evaluate a canvas using both ZXing and jsQR
    const tryCanvas = (canvas: HTMLCanvasElement, label: string): { text: string; engine: string } | null => {
      // 1. Try ZXing MultiFormatReader with TRY_HARDER
      try {
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const lum = new RGBLuminanceSource(imgData.data, canvas.width, canvas.height);
          const bitmap = new BinaryBitmap(new HybridBinarizer(lum));
          const reader = new MultiFormatReader();
          const hints = new Map();
          hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE]);
          hints.set(DecodeHintType.TRY_HARDER, true);
          reader.setHints(hints);
          const res = reader.decode(bitmap);
          if (res && res.getText()) {
            return { text: res.getText(), engine: `ZXing Hybrid (${label})` };
          }
        }
      } catch (e) {
        // ZXing exception when not found, proceed to next
      }

      // 2. Try jsQR
      try {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imgData.data, canvas.width, canvas.height, {
            inversionAttempts: "attemptBoth"
          });
          if (code && code.data) {
            return { text: code.data, engine: `jsQR (${label})` };
          }
        }
      } catch (e) {}

      return null;
    };

    // Pass 1: BrowserQRCodeReader directly on ImageElement
    try {
      const directReader = new BrowserQRCodeReader();
      const result = await directReader.decodeFromImageElement(img);
      if (result && result.getText()) {
        return { text: result.getText(), engine: "ZXing Direct" };
      }
    } catch (e) {}

    // Pass 2: Multi-resolution normalizations (800px, 600px, 1000px, and original)
    const resolutions = [800, 600, 1000, Math.max(img.width, img.height)];
    for (const maxDim of resolutions) {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) continue;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);

      const hit = tryCanvas(canvas, `${w}x${h}`);
      if (hit) return hit;

      // Pass 2b: Adaptive High-Contrast Binarization
      try {
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        let totalLum = 0;
        for (let i = 0; i < d.length; i += 4) {
          totalLum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        }
        const threshold = (totalLum / (d.length / 4)) * 0.95;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const v = lum > threshold ? 255 : 0;
          d[i] = v;
          d[i + 1] = v;
          d[i + 2] = v;
        }
        ctx.putImageData(imgData, 0, 0);
        const binarizedHit = tryCanvas(canvas, `Binarized ${w}x${h}`);
        if (binarizedHit) return binarizedHit;
      } catch (e) {}
    }

    // Pass 3: Center-Crop (Very common: full phone screenshot with status bars & navigation)
    const cropRatios = [0.75, 0.6, 0.85];
    for (const ratio of cropRatios) {
      try {
        const cropW = Math.round(img.width * ratio);
        const cropH = Math.round(img.height * ratio);
        const startX = Math.round((img.width - cropW) / 2);
        const startY = Math.round((img.height - cropH) / 2);

        const canvas = document.createElement("canvas");
        canvas.width = 700;
        canvas.height = 700;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(img, startX, startY, cropW, cropH, 0, 0, 700, 700);
          const cropHit = tryCanvas(canvas, `Center-Crop ${(ratio * 100).toFixed(0)}%`);
          if (cropHit) return cropHit;
        }
      } catch (e) {}
    }

    // Pass 4: Color Inversion (for white-on-dark standees)
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 800 / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = 255 - d[i];
          d[i + 1] = 255 - d[i + 1];
          d[i + 2] = 255 - d[i + 2];
        }
        ctx.putImageData(imgData, 0, 0);
        const invertedHit = tryCanvas(canvas, "Inverted");
        if (invertedHit) return invertedHit;
      }
    } catch (e) {}

    return null;
  };

  // Decode QR code from image file
  const processQrImageFile = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Please upload a valid image file (PNG, JPG, or WEBP)");
      return;
    }

    setUploading(true);
    setScanning(true);
    setDecodeStatus("scanning");
    setFailReason("");

    // Show preview immediately using local reader
    const reader = new FileReader();
    reader.onload = async (e) => {
      const dataUrl = e.target?.result as string;
      setQrImagePreview(dataUrl);

      let detected = false;

      // 1. Primary Strategy: Server-side Sharp + ZXing + jsQR multi-crop engine
      try {
        const formData = new FormData();
        formData.append("file", file);
        const token = await user?.getIdToken();
        const res = await fetch("/api/payments/decode-qr", {
          method: "POST",
          headers: { 'Authorization': `Bearer ${token}` },
          body: formData
        });
        const data = await res.json();
        
        if (res.ok && data.success) {
          if (data.qrImageUrl) {
            setQrImageUrl(data.qrImageUrl);
          }
          if (data.found && data.upiId) {
            setUpiId(data.upiId);
            if (data.payeeName) setPayeeName(data.payeeName);
            if (data.rawText) setRawDecoded(data.rawText);
            setDetectedEngine(`Server Engine (${data.pass || 'Multi-Crop'})`);
            setDecodeStatus("success");
            toast.success(`✓ Automatically detected UPI ID: ${data.upiId}`);
            detected = true;
            setScanning(false);
            setUploading(false);
            return;
          }
        }
      } catch (serverErr) {
        console.warn("Server decode failed, trying client-side scanner:", serverErr);
      }

      // 2. Secondary Strategy: Client-side Browser Canvas Deep Scan (no crossOrigin on data URL)
      if (!detected) {
        const img = new Image();
        img.onload = async () => {
          try {
            const scanResult = await scanQrDeep(img);

            if (scanResult && scanResult.text) {
              setRawDecoded(scanResult.text);
              setDetectedEngine(scanResult.engine);
              const qrText = scanResult.text;

              // Extract UPI ID and Payee Name from standard UPI format
              let foundUpi = "";
              let foundPayee = "";

              if (qrText.includes("pa=")) {
                const paMatch = qrText.match(/[?&]pa=([^&]+)/i);
                if (paMatch && paMatch[1]) {
                  foundUpi = decodeURIComponent(paMatch[1]).trim();
                }
              } else {
                const emailMatch = qrText.match(/[a-zA-Z0-9.\-_]{2,64}@[a-zA-Z]{2,64}/);
                if (emailMatch) {
                  foundUpi = emailMatch[0].trim();
                }
              }

              if (qrText.includes("pn=")) {
                const pnMatch = qrText.match(/[?&]pn=([^&]+)/i);
                if (pnMatch && pnMatch[1]) {
                  foundPayee = decodeURIComponent(pnMatch[1]).replace(/\+/g, " ").trim();
                }
              }

              if (foundUpi) {
                setUpiId(foundUpi);
                if (foundPayee) setPayeeName(foundPayee);
                setDecodeStatus("success");
                toast.success(`✓ Automatically detected UPI ID: ${foundUpi}`);
              } else {
                setDecodeStatus("failed");
                setFailReason("The QR code was scanned, but it did not contain a standard UPI 'pa=' address.");
                toast("QR read, but no UPI address found. Please confirm your UPI ID below.", { icon: "⚠️" });
              }
            } else {
              setDecodeStatus("failed");
              setFailReason("Could not auto-read QR pattern. If your image is a screenshot with battery/clock bars, crop closer to the QR code, or enter your UPI ID below.");
              toast.error("Could not auto-detect QR code. Please enter your UPI ID below.");
            }
          } catch (err: any) {
            console.error("Client QR decode error:", err);
            setDecodeStatus("failed");
            setFailReason("Could not auto-read QR pattern from this image.");
          } finally {
            setScanning(false);
            setUploading(false);
          }
        };
        img.src = dataUrl;
      }
    };

    reader.readAsDataURL(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processQrImageFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processQrImageFile(e.target.files[0]);
    }
  };

  const handleSave = async () => {
    const cleanUpi = upiId.trim();
    const cleanPayee = (payeeName || "KGF LUDO").trim();

    if (!cleanUpi) {
      toast.error("Please provide a valid UPI ID (e.g. yourname@upi)");
      return;
    }

    if (!cleanUpi.includes("@")) {
      toast.error("Invalid UPI ID format. It must contain '@' (e.g. 9876543210@ybl)");
      return;
    }

    const nextVersion = (config?.version || 1) + 1;
    if (!window.confirm(`Saving will create Version ${nextVersion}. All new user coin deposits will generate dynamic QR codes for UPI ID "${cleanUpi}" (${cleanPayee}). Proceed?`)) {
      return;
    }

    setSaving(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/payments/qr-config', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ 
          upiId: cleanUpi,
          payeeName: cleanPayee,
          qrImageUrl: qrImageUrl || qrImagePreview,
          rawQrData: rawDecoded
        })
      });
      const data = await res.json();
      
      if (!res.ok) throw new Error(data.error || "Failed to save configuration");
      
      toast.success(`Dynamic QR Config Saved! Activated Version ${nextVersion}`);
      await fetchConfig();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-gray-400 flex items-center justify-center min-h-[400px]">
        <div className="flex items-center gap-3">
          <RefreshCw className="animate-spin text-neon-cyan" size={24} />
          <span>Loading Dynamic QR settings...</span>
        </div>
      </div>
    );
  }

  const isCurrentUnchanged = 
    upiId === (config?.upiId || '') && 
    payeeName === (config?.payeeName || 'KGF LUDO') && 
    (qrImageUrl === (config?.qrImageUrl || '') || (!qrImageUrl && !config?.qrImageUrl));

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-5xl mx-auto space-y-6 sm:space-y-8">
      {/* Header */}
      <header className="border-b border-gray-800 pb-5 sm:pb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-white flex items-center gap-2.5 sm:gap-3">
              <CreditCard className="text-neon-cyan shrink-0" size={28} /> 
              <span>DYNAMIC QR PAYMENT SETTINGS</span>
            </h2>
            <p className="text-gray-400 mt-2 text-xs sm:text-sm max-w-2xl">
              Upload your UPI QR code image (PhonePe, Paytm, Google Pay, BHIM, etc.). Our multi-engine scanner extracts your UPI ID & Name to generate <strong>real-time, dynamic payment QR codes</strong> with exact fractional amounts for user coin deposits.
            </p>
          </div>

          <div className="bg-[#14141e] border border-cyan-800/40 rounded-xl px-4 py-2.5 flex items-center gap-3 shadow-lg self-start sm:self-auto">
            <span className="w-2.5 h-2.5 rounded-full bg-neon-cyan animate-pulse"></span>
            <div>
              <p className="text-[10px] text-gray-400 uppercase tracking-widest font-bold">Active Gateway</p>
              <p className="text-sm font-extrabold text-white">Version {config?.version || 1}</p>
            </div>
          </div>
        </div>
      </header>

      {/* Main Settings Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
        
        {/* Left Side: Upload & Verification (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          
          {/* Card: Upload QR Image */}
          <div className="bg-[#14141e] border border-gray-800 rounded-2xl p-4 sm:p-6 shadow-2xl relative overflow-hidden">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <UploadCloud className="text-neon-cyan" size={20} />
                1. Upload UPI QR Code Image
              </h3>
              {(uploading || scanning) && (
                <span className="text-xs text-neon-cyan flex items-center gap-1.5 animate-pulse bg-cyan-950/60 border border-cyan-800/60 px-2.5 py-1 rounded-full">
                  <RefreshCw size={12} className="animate-spin" /> Deep Scanning Multi-Pass...
                </span>
              )}
            </div>

            {/* Drag & Drop Area */}
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all duration-300 flex flex-col items-center justify-center gap-3 ${
                isDragging 
                  ? "border-neon-cyan bg-cyan-950/20 scale-[1.01]" 
                  : "border-gray-700 bg-[#0a0a0f] hover:border-gray-500 hover:bg-[#0e0e16]"
              }`}
            >
              <input 
                ref={fileInputRef}
                type="file" 
                accept="image/*" 
                onChange={handleFileInputChange} 
                className="hidden" 
              />

              {qrImagePreview ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-36 h-36 bg-white p-2 rounded-xl shadow-lg border-2 border-neon-cyan/50 flex items-center justify-center overflow-hidden">
                    <img 
                      src={qrImagePreview} 
                      alt="Uploaded QR Code" 
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <p className="text-xs text-neon-cyan font-bold flex items-center gap-1">
                    <CheckCircle size={14} /> QR Image Uploaded • Click to replace with another image
                  </p>
                </div>
              ) : (
                <>
                  <div className="w-14 h-14 rounded-full bg-cyan-950/40 border border-cyan-800/60 flex items-center justify-center text-neon-cyan">
                    <QrCode size={28} />
                  </div>
                  <div>
                    <p className="text-white font-bold text-sm">
                      Click to Browse or Drag & Drop QR Image
                    </p>
                    <p className="text-gray-500 text-xs mt-1">
                      Supports PhonePe, GPay, Paytm, BharatPe, BHIM screenshots or photos (PNG, JPG, WEBP)
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* QR Decoder Feedback Badge */}
            {decodeStatus === "success" && (
              <div className="mt-4 bg-emerald-950/40 border border-emerald-500/50 rounded-xl p-3.5 flex items-start gap-3">
                <CheckCircle className="text-emerald-400 shrink-0 mt-0.5" size={18} />
                <div className="text-xs">
                  <p className="text-emerald-300 font-bold flex items-center gap-1.5">
                    <span>✓ Successfully Decoded UPI QR Code!</span>
                    <span className="text-[10px] text-emerald-400 bg-emerald-900/60 px-1.5 py-0.5 rounded font-mono">{detectedEngine}</span>
                  </p>
                  <p className="text-gray-300 mt-1">
                    Detected UPI ID: <strong className="text-white font-mono text-sm bg-black/40 px-1.5 py-0.5 rounded">{upiId}</strong>
                    {payeeName ? ` • Payee: ${payeeName}` : ''}
                  </p>
                  <p className="text-emerald-400/80 text-[11px] mt-1">
                    Fields below have been auto-filled. You can review and click &quot;ACTIVATE DYNAMIC QR&quot; to apply.
                  </p>
                </div>
              </div>
            )}

            {decodeStatus === "failed" && (
              <div className="mt-4 bg-amber-950/40 border border-amber-600/50 rounded-xl p-4 space-y-2">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="text-amber-400 shrink-0 mt-0.5" size={18} />
                  <div className="text-xs text-amber-200">
                    <p className="font-bold text-amber-300 text-sm">Why was the QR not auto-detected?</p>
                    <p className="text-gray-300 mt-1 leading-relaxed">
                      {failReason || "This usually happens when uploading a full phone screenshot containing phone status bars (battery/clock), navigation headers, or low lighting."}
                    </p>
                  </div>
                </div>

                <div className="bg-black/40 rounded-lg p-3 text-xs text-gray-300 border border-amber-800/30 space-y-1.5">
                  <p className="font-bold text-neon-cyan flex items-center gap-1.5">
                    <Zap size={14} /> Two Easy Ways to Resolve:
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-gray-300 pl-1 text-[11px]">
                    <li>
                      <strong className="text-white">Option 1 (Fastest):</strong> Simply type your UPI ID (e.g. <span className="font-mono text-yellow-300">yourphone@ybl</span>) in the box below. The dynamic QR generation will work 100%!
                    </li>
                    <li>
                      <strong className="text-white">Option 2:</strong> Crop your screenshot in your phone gallery to just the square QR box and upload again.
                    </li>
                  </ol>
                </div>
              </div>
            )}
          </div>

          {/* Card: Extracted Receiver Settings */}
          <div className="bg-[#14141e] border border-gray-800 rounded-2xl p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="text-neon-cyan" size={20} />
              2. Receiver Details & Verification
            </h3>
            
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2 flex items-center justify-between">
                <span>Payee UPI ID (VPA) <span className="text-neon-cyan">*</span></span>
                {decodeStatus === "failed" && (
                  <span className="text-neon-cyan font-normal text-[11px] animate-pulse">
                    👈 Enter your UPI ID here
                  </span>
                )}
              </label>
              <div className="relative">
                <input 
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="e.g. 9876543210@ybl or merchant@okaxis"
                  className={`w-full bg-[#0a0a0f] text-white p-3.5 rounded-xl font-mono text-sm focus:outline-none transition-all ${
                    decodeStatus === "failed" && !upiId
                      ? "border-2 border-neon-cyan ring-2 ring-cyan-500/20"
                      : "border border-gray-700 focus:border-neon-cyan"
                  }`}
                />
                {upiId && (
                  <button 
                    onClick={() => {
                      navigator.clipboard.writeText(upiId);
                      toast.success("UPI ID copied!");
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white p-1 rounded"
                    title="Copy UPI ID"
                  >
                    <Copy size={16} />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                This is the receiving address where all user deposit money will be credited.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">
                Payee / Business Name
              </label>
              <input 
                type="text"
                value={payeeName}
                onChange={(e) => setPayeeName(e.target.value)}
                placeholder="e.g. KGF LUDO ENTERPRISES"
                className="w-full bg-[#0a0a0f] border border-gray-700 text-white p-3.5 rounded-xl text-sm focus:outline-none focus:border-neon-cyan transition-colors"
              />
              <p className="text-[11px] text-gray-500 mt-1">
                Name shown on the user&apos;s UPI payment app screen during checkout.
              </p>
            </div>

            {rawDecoded && (
              <div className="pt-2 border-t border-gray-800">
                <details className="text-xs text-gray-500 cursor-pointer">
                  <summary className="hover:text-gray-300">View Raw Scanned QR String</summary>
                  <p className="font-mono bg-[#0a0a0f] p-2 rounded mt-2 break-all text-[11px] text-gray-400 border border-gray-800">
                    {rawDecoded}
                  </p>
                </details>
              </div>
            )}

            <div className="pt-4">
              <button 
                onClick={handleSave}
                disabled={saving || !upiId || isCurrentUnchanged}
                className="w-full py-4 bg-gradient-to-r from-cyan-400 to-teal-500 hover:from-cyan-300 hover:to-teal-400 text-black font-extrabold rounded-xl transition-all shadow-lg shadow-cyan-500/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-base tracking-wide"
              >
                <Save size={20} /> 
                {saving ? "SAVING CONFIGURATION..." : `ACTIVATE DYNAMIC QR (BUMP TO V${(config?.version || 1) + 1})`}
              </button>
              {isCurrentUnchanged && (
                <p className="text-center text-xs text-gray-500 mt-2">
                  Current configuration is already active. Upload a new QR or edit UPI ID to bump version.
                </p>
              )}
            </div>
          </div>

        </div>

        {/* Right Side: Live Dynamic QR Simulator & Preview (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          
          <div className="bg-[#14141e] border border-cyan-800/40 rounded-2xl p-6 shadow-2xl relative">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Smartphone className="text-neon-cyan" size={20} />
                Live Dynamic QR Simulator
              </h3>
              <span className="text-[10px] font-bold bg-cyan-950 text-cyan-300 px-2.5 py-1 rounded-full uppercase border border-cyan-700/50">
                User View
              </span>
            </div>

            <p className="text-xs text-gray-400 mb-4">
              Test how the dynamic QR will be generated in the user Add Coin section with exact fractional amount.
            </p>

            {/* Test Amount Selector */}
            <div className="bg-[#0a0a0f] p-3 rounded-xl border border-gray-800 mb-4">
              <div className="flex justify-between items-center text-xs mb-1.5">
                <span className="text-gray-400 font-bold">Simulated Deposit Amount:</span>
                <span className="font-mono text-neon-cyan font-bold text-sm">₹{testAmount.toFixed(2)}</span>
              </div>
              <div className="flex gap-2">
                {[99.85, 499.78, 999.64, 1999.50].map((amt) => (
                  <button
                    key={amt}
                    onClick={() => setTestAmount(amt)}
                    className={`flex-1 text-xs py-1.5 rounded-lg font-mono font-bold transition-all border ${
                      testAmount === amt 
                        ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/50" 
                        : "bg-gray-800/40 text-gray-400 border-gray-700 hover:text-white"
                    }`}
                  >
                    ₹{amt}
                  </button>
                ))}
              </div>
            </div>

            {/* Dynamic Generated QR Preview Box */}
            <div className="bg-[#0a0a0f] border border-gray-800 rounded-2xl p-5 flex flex-col items-center justify-center text-center">
              {simulatedQrUrl ? (
                <>
                  <div className="w-56 h-56 bg-white rounded-2xl p-3 shadow-2xl border-4 border-neon-cyan/40 mb-3 flex items-center justify-center">
                    <img 
                      src={simulatedQrUrl} 
                      alt="Simulated Dynamic QR Code" 
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <p className="text-xs text-gray-300 font-bold">
                    Scan with PhonePe, Paytm, or GPay to test
                  </p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Opens with exact amount <span className="text-neon-cyan font-mono font-bold">₹{testAmount.toFixed(2)}</span> prefilled
                  </p>
                </>
              ) : (
                <div className="py-12 text-center text-gray-500 text-xs">
                  <QrCode size={40} className="mx-auto mb-2 text-gray-700" />
                  Enter a valid UPI ID above to generate the live dynamic QR preview.
                </div>
              )}
            </div>

            {/* Target Breakdown */}
            <div className="mt-4 space-y-2 text-xs">
              <div className="flex justify-between text-gray-400">
                <span>Receiver UPI:</span>
                <span className="font-mono text-white">{upiId || 'Not configured'}</span>
              </div>
              <div className="flex justify-between text-gray-400">
                <span>Payee Display:</span>
                <span className="text-white">{payeeName || 'KGF LUDO'}</span>
              </div>
              <div className="flex justify-between text-gray-400">
                <span>Dynamic Amount:</span>
                <span className="font-mono text-neon-cyan font-bold">₹{testAmount.toFixed(2)}</span>
              </div>
            </div>
          </div>

        </div>

      </div>

      {/* Version History Section */}
      <div className="bg-[#14141e] border border-gray-800 rounded-2xl p-6 shadow-2xl">
        <h3 className="text-xl font-bold text-white flex items-center gap-2 mb-4">
          <History className="text-gray-400" /> Version History
        </h3>
        <p className="text-xs text-gray-500 mb-6">
          Every time you change the QR image or UPI ID, a new version is created. Existing payment transactions stay bound to their original version for clear reconciliation.
        </p>

        {config?.history && config.history.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {config.history.map((h: any, i: number) => (
              <div key={i} className="bg-[#0a0a0f] p-4 rounded-xl border border-gray-800 relative space-y-2">
                <div className="flex justify-between items-start">
                  <span className="text-xs font-bold text-neon-cyan bg-cyan-950/40 border border-cyan-800/40 px-2 py-0.5 rounded">
                    Version {h.version}
                  </span>
                  <span className="text-[11px] text-gray-500">
                    {h.endedAt ? new Date(h.endedAt).toLocaleDateString() : 'Historical'}
                  </span>
                </div>
                <div className="text-xs text-gray-300">
                  UPI ID: <span className="font-mono font-bold text-white">{h.upiId || 'N/A'}</span>
                </div>
                {h.payeeName && (
                  <div className="text-xs text-gray-400">
                    Payee: <span className="text-gray-200">{h.payeeName}</span>
                  </div>
                )}
                {h.qrImageUrl && (
                  <div className="mt-2 flex items-center gap-2">
                    <img src={h.qrImageUrl} alt="QR Thumbnail" className="w-10 h-10 object-contain rounded bg-white p-1" />
                    <span className="text-[11px] text-gray-500">Uploaded QR reference</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-8 text-gray-500 text-sm">
            No previous versions recorded yet. Your current setup is Version {config?.version || 1}.
          </div>
        )}
      </div>

    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, Image as ImageIcon, Loader2, RefreshCw, X } from "lucide-react";
import toast from "react-hot-toast";
import {
  isAllowedProfileImageFile,
  isMobileCameraInputPreferred,
  prepareProfileImageDataUri,
} from "@/lib/utils/profileImage";

type PickerStep = "CHOOSE" | "CAMERA" | "PREVIEW";

interface ProfilePhotoPickerModalProps {
  open: boolean;
  onClose: () => void;
  onConfirmPhoto: (dataUri: string) => Promise<void>;
}

export default function ProfilePhotoPickerModal({
  open,
  onClose,
  onConfirmPhoto,
}: ProfilePhotoPickerModalProps) {
  const [step, setStep] = useState<PickerStep>("CHOOSE");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [previewDataUri, setPreviewDataUri] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    if (!open) {
      stopCameraStream();
      setStep("CHOOSE");
      setPreviewDataUri(null);
      setCameraError(null);
      setProcessing(false);
      setSaving(false);
    }
    return () => {
      stopCameraStream();
    };
  }, [open]);

  useEffect(() => {
    if (open && step === "CAMERA" && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [open, step]);

  if (!open) return null;

  const handleClose = () => {
    if (saving) return;
    stopCameraStream();
    onClose();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!isAllowedProfileImageFile(file)) {
      toast.error("Please select an image photo from Gallery or Camera.");
      return;
    }

    setProcessing(true);
    try {
      const dataUri = await prepareProfileImageDataUri(file);
      stopCameraStream();
      setPreviewDataUri(dataUri);
      setStep("PREVIEW");
    } catch (err: any) {
      toast.error(err?.message || "Failed to load selected photo.");
    } finally {
      setProcessing(false);
    }
  };

  const startLiveCamera = async (mode: "user" | "environment") => {
    setCameraError(null);
    stopCameraStream();

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera is not available on this browser. Please choose a photo from Gallery.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: mode }, width: { ideal: 960 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      setFacingMode(mode);
      setStep("CAMERA");
    } catch {
      setCameraError(
        "Camera access was denied or no camera was detected. Allow camera permission or choose a photo from Gallery."
      );
      toast.error("Unable to access camera.");
    }
  };

  const handleUseCameraClick = () => {
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const touchPoints = typeof navigator !== "undefined" ? navigator.maxTouchPoints || 0 : 0;

    if (isMobileCameraInputPreferred(ua, touchPoints)) {
      cameraInputRef.current?.click();
      return;
    }

    void startLiveCamera(facingMode);
  };

  const handleCaptureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      toast.error("Camera is still starting. Please wait a moment.");
      return;
    }

    const maxDimension = 900;
    const scale = Math.min(1, maxDimension / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(120, Math.round(video.videoWidth * scale));
    const height = Math.max(120, Math.round(video.videoHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      toast.error("Failed to capture photo.");
      return;
    }

    if (facingMode === "user") {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, width, height);

    const dataUri = canvas.toDataURL("image/jpeg", 0.9);
    stopCameraStream();
    setPreviewDataUri(dataUri);
    setStep("PREVIEW");
  };

  const handleSave = async () => {
    if (!previewDataUri || saving) return;
    setSaving(true);
    try {
      await onConfirmPhoto(previewDataUri);
      handleClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#14141e] border border-gray-800 shadow-2xl overflow-hidden pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:pb-0">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-800">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white">Update Profile Picture</h3>
            <p className="text-xs text-gray-400">
              {step === "CHOOSE"
                ? "Choose a photo from Gallery or click one using Camera"
                : step === "CAMERA"
                ? "Center your face and click Take Photo"
                : "Preview your new profile picture"}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={saving}
            aria-label="Close photo picker"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-gray-800/80 text-gray-300 hover:text-white hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {/* Hidden native inputs: strictly Gallery OR native mobile Camera */}
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileSelected}
          className="hidden"
          aria-hidden="true"
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="user"
          onChange={handleFileSelected}
          className="hidden"
          aria-hidden="true"
        />

        <div className="p-5">
          {processing ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3">
              <Loader2 className="animate-spin text-neon-purple" size={32} />
              <p className="text-sm text-gray-300">Preparing photo...</p>
            </div>
          ) : step === "CHOOSE" ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="w-full flex items-center gap-4 p-4 rounded-xl bg-gray-900/90 hover:bg-gray-800 border border-gray-700/80 hover:border-neon-purple/60 transition-all text-left min-h-[68px]"
              >
                <div className="w-11 h-11 rounded-xl bg-neon-purple/15 border border-neon-purple/30 flex items-center justify-center text-neon-purple shrink-0">
                  <ImageIcon size={22} />
                </div>
                <div>
                  <p className="font-bold text-white text-sm sm:text-base">Choose from Gallery</p>
                  <p className="text-xs text-gray-400">Pick an existing photo from your device gallery</p>
                </div>
              </button>

              <button
                type="button"
                onClick={handleUseCameraClick}
                className="w-full flex items-center gap-4 p-4 rounded-xl bg-gray-900/90 hover:bg-gray-800 border border-gray-700/80 hover:border-neon-pink/60 transition-all text-left min-h-[68px]"
              >
                <div className="w-11 h-11 rounded-xl bg-neon-pink/15 border border-neon-pink/30 flex items-center justify-center text-neon-pink shrink-0">
                  <Camera size={22} />
                </div>
                <div>
                  <p className="font-bold text-white text-sm sm:text-base">Use Camera</p>
                  <p className="text-xs text-gray-400">Click a fresh profile photo with your camera</p>
                </div>
              </button>

              {cameraError && (
                <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl p-3">
                  {cameraError}
                </p>
              )}
            </div>
          ) : step === "CAMERA" ? (
            <div className="space-y-4">
              <div className="relative w-full aspect-square max-h-[320px] rounded-2xl overflow-hidden bg-black border border-gray-700 mx-auto">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${facingMode === "user" ? "scale-x-[-1]" : ""}`}
                />
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    stopCameraStream();
                    setStep("CHOOSE");
                  }}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs sm:text-sm font-semibold transition-colors"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => void startLiveCamera(facingMode === "user" ? "environment" : "user")}
                  className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors"
                  title="Switch Camera"
                >
                  <RefreshCw size={15} /> Flip
                </button>
                <button
                  type="button"
                  onClick={handleCaptureCameraFrame}
                  className="flex-1 py-2.5 min-h-[44px] rounded-xl bg-gradient-to-r from-neon-purple to-neon-pink text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg hover:brightness-110 transition-all"
                >
                  <Camera size={17} /> Click Photo
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5 text-center">
              <div className="w-36 h-36 mx-auto rounded-full p-1 bg-gradient-to-tr from-neon-purple to-neon-pink">
                <div className="w-full h-full rounded-full overflow-hidden bg-[#0f0f13]">
                  {previewDataUri && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={previewDataUri}
                      alt="Profile picture preview"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setPreviewDataUri(null);
                    setStep("CHOOSE");
                  }}
                  className="flex-1 py-2.5 min-h-[44px] rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-sm font-semibold transition-colors disabled:opacity-50"
                >
                  Retake / Change
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="flex-1 py-2.5 min-h-[44px] rounded-xl bg-gradient-to-r from-neon-purple to-neon-pink text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg hover:brightness-110 transition-all disabled:opacity-60"
                >
                  {saving ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> Saving...
                    </>
                  ) : (
                    <>
                      <Check size={16} /> Save Photo
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import Image from "next/image";

export const OFFICIAL_LOGO_PATH = "/images/kgf-ludo-logo.png";
export const OFFICIAL_LOGO_ALT = "KGF Ludo Official Logo";
export const OFFICIAL_LOGO_WIDTH = 1024;
export const OFFICIAL_LOGO_HEIGHT = 682;

interface BrandLogoProps {
  className?: string;
  sizes?: string;
  priority?: boolean;
}

/**
 * Renders the official KGF Ludo logo preserving its natural 1024:682 aspect ratio
 * with object-fit: contain and crisp high-DPI scaling.
 */
export default function BrandLogo({
  className = "h-12 w-auto",
  sizes = "(max-width: 768px) 120px, 180px",
  priority = false,
}: BrandLogoProps) {
  return (
    <Image
      src={OFFICIAL_LOGO_PATH}
      alt={OFFICIAL_LOGO_ALT}
      width={OFFICIAL_LOGO_WIDTH}
      height={OFFICIAL_LOGO_HEIGHT}
      priority={priority}
      sizes={sizes}
      className={`aspect-[1024/682] object-contain select-none shrink-0 ${className}`}
      style={{ objectFit: "contain" }}
    />
  );
}

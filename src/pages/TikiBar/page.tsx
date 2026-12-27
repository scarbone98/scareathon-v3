import { useNavigate } from "react-router-dom";
import PixelArrow from "../../station/style/PixelArrow";

// The Tiki Bar: a small 3D bar (a Godot web build) on a page of its own rather than an arcade
// cartridge. Point VITE_TIKI_BAR_URL at a local build to try one that isn't live yet.
const TIKI_BAR_URL = (import.meta.env.VITE_TIKI_BAR_URL as string | undefined) || "https://sclondon.github.io/TikiBar/build/index.html?v=990b176";

export default function TikiBarPage() {
  const navigate = useNavigate();
  return (
    <div className="fixed inset-0 bg-black">
      <iframe title="Tiki Bar" src={TIKI_BAR_URL} allow="autoplay" className="absolute inset-0 h-full w-full border-0" />
      <button
        type="button"
        onClick={() => navigate("/station")}
        aria-label="Back to the station"
        title="Back"
        className="absolute left-2 z-10 flex min-h-11 items-center p-1 opacity-80 transition hover:opacity-100 active:translate-y-px md:left-3"
        style={{ top: "max(0.5rem, env(safe-area-inset-top))" }}
      >
        <PixelArrow className="h-8 w-[3.3rem]" />
      </button>
    </div>
  );
}

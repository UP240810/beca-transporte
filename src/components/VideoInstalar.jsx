import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Volume2, VolumeX } from "lucide-react";
import { C } from "../theme";

/**
 * Video "Instala Pase Calvillo" (21 s). Se abre con abrirVideoInstalar() desde los botones
 * «Cómo instalar la app» (inicio y «Cómo aplicar»). La primera visita ya no lo abre solo:
 * para eso está el video de bienvenida (BienvenidaVideo), que no se puede saltar.
 * El <video> solo existe mientras el modal está abierto: quien no lo abre no descarga nada.
 */
const EVENTO_ABRIR = "abrir-video-instalar";
const VIDEO = "/instala-pase-calvillo.mp4";
const POSTER = "/instala-pase-calvillo-poster.jpg";


export function abrirVideoInstalar() {
  window.dispatchEvent(new Event(EVENTO_ABRIR));
}

function prefiereMenosMovimiento() {
  return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

export default function VideoInstalar() {
  const [abierto, setAbierto] = useState(false);
  const [conSonido, setConSonido] = useState(false);
  const videoRef = useRef(null);
  const cerrarRef = useRef(null);

  // Ya no se abre solo: la primera visita muestra el video de bienvenida (BienvenidaVideo),
  // que incluye cómo instalar la app. Este se abre con los botones «Cómo instalar la app».
  // Botones "Ver cómo instalar la app"
  useEffect(() => {
    const abrir = () => { setConSonido(false); setAbierto(true); };
    window.addEventListener(EVENTO_ABRIR, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR, abrir);
  }, []);

  // Al abrir: reproducir en silencio (los navegadores no dejan con sonido), foco, Esc y sin scroll de fondo
  useEffect(() => {
    if (!abierto) return;
    const v = videoRef.current;
    if (v) {
      v.muted = true;
      if (!prefiereMenosMovimiento()) v.play().catch(() => { /* el usuario le da play */ });
    }
    cerrarRef.current?.focus();
    const alTeclear = (e) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("keydown", alTeclear);
    const overflowAntes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", alTeclear);
      document.body.style.overflow = overflowAntes;
    };
  }, [abierto]);

  function alternarSonido() {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setConSonido(!v.muted);
    if (v.paused) v.play().catch(() => {});
  }

  if (!abierto) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="video-instalar-titulo"
      onClick={(e) => { if (e.target === e.currentTarget) setAbierto(false); }}
      style={{
        position: "fixed", inset: 0, zIndex: 2000, background: "rgba(2,8,20,0.86)",
        display: "flex", alignItems: "center", justifyContent: "center", padding: "clamp(10px, 3vw, 24px)",
        overflowY: "auto",
      }}
    >
      <div style={{ width: "min(100%, 900px)", background: "#04101f", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 18, boxShadow: "0 30px 80px rgba(0,0,0,0.6)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "14px 16px 12px 20px" }}>
          <h2 id="video-instalar-titulo" style={{ margin: 0, color: "#fff", fontSize: "clamp(17px, 3.8vw, 22px)", fontWeight: 800, letterSpacing: "-0.01em" }}>
            Instala la app en tu celular
          </h2>
          <button
            ref={cerrarRef}
            type="button"
            aria-label="Cerrar el video"
            onClick={() => setAbierto(false)}
            style={{ width: 44, height: 44, borderRadius: 12, border: "none", background: "rgba(255,255,255,0.12)", color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
          >
            <X size={22} />
          </button>
        </div>

        <video
          ref={videoRef}
          src={VIDEO}
          poster={POSTER}
          controls
          playsInline
          muted
          preload="auto"
          style={{ display: "block", width: "100%", aspectRatio: "16 / 9", background: "#000" }}
        />

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "14px 16px 16px 20px" }}>
          <p style={{ margin: 0, flex: "1 1 220px", color: "rgba(255,255,255,0.78)", fontSize: 14.5, lineHeight: 1.45 }}>
            Puedes volver a verlo cuando quieras desde el inicio o «Cómo aplicar».
          </p>
          <button
            type="button"
            onClick={alternarSonido}
            style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 16px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.3)", background: "transparent", color: "#fff", fontWeight: 700, fontSize: 15, cursor: "pointer" }}
          >
            {conSonido ? <><VolumeX size={18} /> Quitar sonido</> : <><Volume2 size={18} /> Activar sonido</>}
          </button>
          <button
            type="button"
            onClick={() => setAbierto(false)}
            style={{ padding: "12px 22px", borderRadius: 12, border: "none", background: C.gold, color: C.navy, fontWeight: 800, fontSize: 15.5, cursor: "pointer" }}
          >
            Entendido
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

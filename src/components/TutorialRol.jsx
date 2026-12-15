import React, { useEffect, useRef, useState } from "react";
import { PlayCircle, Volume2, CheckCircle2, RotateCw, X } from "lucide-react";
import { C } from "../theme";
import api from "../api";

/**
 * Tutorial en video por rol (estudiantes, choferes, ventanilla, Desarrollo Social, Recaudación y
 * administración de transportistas).
 * - obligatorio (primer inicio de sesión): no tiene botón de cerrar ni controles, no deja adelantar
 *   ni acelerar, y solo se puede continuar al terminarlo. Lo visto se guarda en el servidor
 *   (por cuenta), así que cambiar de teléfono no lo repite.
 * - no obligatorio ("Ver tutorial" en el menú): con controles y se puede cerrar.
 */
export const TUTORIALES = {
  bienvenida: { titulo: "Bienvenido a Pase Calvillo", video: "/bienvenida.mp4", poster: "/bienvenida-poster.jpg", repaso: "Cómo funciona la beca de transporte.", etiqueta: "BIENVENIDA" },
  alumno: { titulo: "Tu pase de transporte", video: "/tutorial-estudiante.mp4", poster: "/tutorial-estudiante-poster.jpg", repaso: "Repasa cómo usar tu pase, tu saldo y tus recargas." },
  camionero: { titulo: "Tutorial para choferes", video: "/tutorial-chofer.mp4", poster: "/tutorial-chofer-poster.jpg", repaso: "Repasa cómo validar pases en ruta." },
  ventanilla: { titulo: "Tutorial para ventanilla de cobros", video: "/tutorial-ventanilla.mp4", poster: "/tutorial-ventanilla-poster.jpg", repaso: "Repasa cómo registrar recargas y devoluciones." },
  desarrollo_social: { titulo: "Tutorial para Desarrollo Social", video: "/tutorial-desarrollo-social.mp4", poster: "/tutorial-desarrollo-social-poster.jpg", repaso: "Repasa cómo revisar y aprobar solicitudes." },
  recaudacion: { titulo: "Tutorial para Recaudación", video: "/tutorial-recaudacion.mp4", poster: "/tutorial-recaudacion-poster.jpg", repaso: "Repasa reportes, cortes y personal de ventanilla." },
  admin_transportistas: { titulo: "Tutorial para administración de transportistas", video: "/tutorial-transportistas.mp4", poster: "/tutorial-transportistas-poster.jpg", repaso: "Repasa choferes y reportes de viajes." },
};
const minutos = (seg) => (seg <= 70 ? "1 minuto" : `${Math.round(seg / 60)} minutos`);

export default function TutorialRol({ rol = "camionero", obligatorio, token, onTerminar }) {
  const cfg = TUTORIALES[rol] || TUTORIALES.camionero;
  const ref = useRef(null);
  const maxT = useRef(0);
  const [etapa, setEtapa] = useState(obligatorio ? "inicio" : "viendo"); // inicio | viendo | pausado | fin | error
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(60);
  const [guardando, setGuardando] = useState(false);
  const [errGuardar, setErrGuardar] = useState("");

  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = antes; };
  }, []);

  function comenzar() {
    const v = ref.current;
    if (!v) return;
    v.muted = false; // el toque del chofer permite reproducir con sonido
    v.play().catch(() => setEtapa("error"));
  }

  async function continuar() {
    if (!token) { onTerminar(); return; } // video de bienvenida (sin sesión): se recuerda en el dispositivo
    setGuardando(true); setErrGuardar("");
    try { await api.tutorialVisto(token); onTerminar(); }
    catch (e) { setErrGuardar(e.message || "No se pudo guardar. Revisa tu conexión e intenta de nuevo."); }
    finally { setGuardando(false); }
  }

  function reintentar() {
    const v = ref.current;
    if (!v) return;
    setEtapa(obligatorio ? "inicio" : "viendo");
    v.load();
    maxT.current = 0;
  }

  const restante = Math.max(0, Math.ceil(dur - t));
  const boton = { padding: "16px 26px", borderRadius: 14, border: "none", fontWeight: 800, fontSize: 18, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 10, fontFamily: "inherit" };

  return (
    <div role="dialog" aria-modal="true" aria-label={cfg.titulo} style={{ position: "fixed", inset: 0, zIndex: 3000, overflowY: "auto", background: "linear-gradient(160deg,#003366,#0d4a8a)", color: "#fff", display: "flex", justifyContent: "center", padding: "clamp(12px,3vw,32px)" }}>
      <div style={{ width: "min(100%, 920px)", margin: "auto 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: "0.3em", color: C.gold }}>{cfg.etiqueta || (obligatorio ? "ANTES DE EMPEZAR" : "REPASO")}</div>
            <h1 style={{ margin: "6px 0 0", fontSize: "clamp(24px,5vw,38px)", fontWeight: 800, lineHeight: 1.1 }}>{cfg.titulo}</h1>
            <p style={{ margin: "8px 0 0", fontSize: 16, opacity: 0.88, lineHeight: 1.4 }}>
              {obligatorio ? `Míralo completo (${minutos(dur)}). Solo se pide esta vez y no se puede saltar. Sigue los textos en pantalla.` : cfg.repaso}
            </p>
          </div>
          {!obligatorio && (
            <button type="button" aria-label="Cerrar el tutorial" onClick={onTerminar} style={{ width: 48, height: 48, borderRadius: 12, border: "none", background: "rgba(255,255,255,0.14)", color: "#fff", cursor: "pointer", flexShrink: 0 }}>
              <X size={24} />
            </button>
          )}
        </div>

        <div style={{ position: "relative", borderRadius: 16, overflow: "hidden", background: "#000", boxShadow: "0 24px 70px rgba(0,0,0,0.5)" }}>
          <video
            ref={ref}
            src={cfg.video}
            poster={cfg.poster}
            playsInline
            preload="auto"
            controls={!obligatorio}
            disablePictureInPicture
            controlsList="nodownload noremoteplayback noplaybackrate"
            onContextMenu={(e) => e.preventDefault()}
            onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 60)}
            onTimeUpdate={(e) => { const v = e.currentTarget; if (!v.seeking) maxT.current = Math.max(maxT.current, v.currentTime); setT(v.currentTime); }}
            onSeeking={(e) => { const v = e.currentTarget; if (obligatorio && v.currentTime > maxT.current + 0.5) v.currentTime = maxT.current; }}
            onRateChange={(e) => { const v = e.currentTarget; if (obligatorio && v.playbackRate !== 1) v.playbackRate = 1; }}
            onPlay={() => setEtapa("viendo")}
            onPause={(e) => { if (obligatorio && !e.currentTarget.ended) setEtapa((x) => (x === "viendo" ? "pausado" : x)); }}
            onEnded={() => setEtapa("fin")}
            onError={() => setEtapa("error")}
            style={{ display: "block", width: "100%", aspectRatio: "16 / 9", pointerEvents: obligatorio ? "none" : "auto" }}
          />
          {obligatorio && (etapa === "inicio" || etapa === "pausado") && (
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, background: etapa === "inicio" ? "rgba(0,26,51,0.45)" : "rgba(0,26,51,0.7)" }}>
              <button type="button" onClick={comenzar} style={{ ...boton, background: C.gold, color: C.navy }}>
                {etapa === "inicio" ? <><PlayCircle size={24} /> Comenzar tutorial</> : <><PlayCircle size={24} /> Seguir viendo</>}
              </button>
              <span style={{ fontSize: 14, opacity: 0.9, display: "flex", alignItems: "center", gap: 6 }}><Volume2 size={16} /> Sube el volumen</span>
            </div>
          )}
        </div>

        {obligatorio && (
          <div style={{ marginTop: 16 }}>
            <div aria-hidden style={{ height: 8, borderRadius: 4, background: "rgba(255,255,255,0.18)", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${Math.min(100, (t / dur) * 100)}%`, background: C.gold, transition: "width .25s linear" }} />
            </div>
            <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 15, opacity: 0.9 }}>
                {etapa === "fin" ? "¡Listo! Ya puedes empezar." : etapa === "inicio" ? `Dura ${minutos(dur)}.` : `Quedan ${restante} s`}
              </span>
              {etapa === "fin" && (
                <button type="button" disabled={guardando} onClick={continuar} style={{ ...boton, background: C.gold, color: C.navy, opacity: guardando ? 0.6 : 1 }}>
                  <CheckCircle2 size={22} /> {guardando ? "Guardando…" : "Entendido, continuar"}
                </button>
              )}
              {etapa === "error" && (
                <span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button type="button" onClick={reintentar} style={{ ...boton, background: "#fff", color: C.navy }}>
                    <RotateCw size={20} /> No se pudo cargar el video. Reintentar
                  </button>
                  {/* Sin señal o sin video no se bloquea el trabajo: se podrá ver después con «Tutorial» */}
                  <button type="button" onClick={onTerminar} style={{ ...boton, background: "transparent", color: "#fff", border: "1px solid rgba(255,255,255,0.4)", fontSize: 15 }}>
                    Verlo después
                  </button>
                </span>
              )}
            </div>
            {errGuardar && <p style={{ marginTop: 10, fontSize: 14, color: "#ffd0d6" }}>{errGuardar}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

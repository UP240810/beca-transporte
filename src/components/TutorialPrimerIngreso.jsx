import React, { useEffect, useState } from "react";
import api from "../api";
import TutorialRol, { TUTORIALES } from "./TutorialRol";

/**
 * Muestra el tutorial del rol la PRIMERA vez que la persona inicia sesión (obligatorio, no se puede
 * saltar) y después cada vez que lo pida con el botón «Tutorial» (evento "abrir-tutorial-rol").
 * Lo visto se guarda en el servidor por cuenta: cambiar de teléfono no lo repite.
 * Sin señal no se bloquea el trabajo (por ejemplo, un chofer en ruta).
 */
export default function TutorialPrimerIngreso({ rol, token, children }) {
  const [estado, setEstado] = useState(token && TUTORIALES[rol] ? "cargando" : "ok"); // cargando | pendiente | ok
  const [repaso, setRepaso] = useState(false);

  useEffect(() => {
    if (!token || !TUTORIALES[rol]) { setEstado("ok"); return undefined; }
    let vivo = true;
    api.yo(token)
      .then((d) => { if (vivo) setEstado(d.tutorialPendiente ? "pendiente" : "ok"); })
      .catch(() => { if (vivo) setEstado("ok"); });
    return () => { vivo = false; };
  }, [token, rol]);

  useEffect(() => {
    const abrir = () => setRepaso(true);
    window.addEventListener("abrir-tutorial-rol", abrir);
    return () => window.removeEventListener("abrir-tutorial-rol", abrir);
  }, []);

  if (estado === "cargando") {
    return <div style={{ minHeight: "60vh", display: "flex", alignItems: "center", justifyContent: "center", color: "#6b7785", fontFamily: "var(--font-sans)" }}>Cargando…</div>;
  }
  if (estado === "pendiente") {
    return <TutorialRol rol={rol} obligatorio token={token} onTerminar={() => setEstado("ok")} />;
  }
  // El repaso se abre ENCIMA de la pantalla, sin desmontarla (un chofer en ruta no pierde nada)
  return (
    <>
      {children}
      {repaso && <TutorialRol rol={rol} obligatorio={false} token={token} onTerminar={() => setRepaso(false)} />}
    </>
  );
}

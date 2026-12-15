import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import TutorialRol from "./TutorialRol";

/**
 * Video de bienvenida: la PRIMERA vez que alguien abre el sitio en un dispositivo (páginas públicas
 * y de estudiantes) se muestra un video guía que no se puede saltar. Al terminarlo se pide aceptar
 * términos, privacidad y cookies (ConsentModal escucha "bienvenida-terminada").
 * Después ya no vuelve a salir; se puede ver otra vez con abrirBienvenida().
 */
const KEY = "bienvenida-v1";
export const RUTAS_PUBLICAS = ["/", "/solicitud", "/como-aplicar", "/ayuda", "/faq", "/alumno/login", "/alumno", "/recuperar", "/restablecer"];

export function bienvenidaVista() {
  try { return localStorage.getItem(KEY) === "1"; } catch { return true; } // sin almacenamiento: no bloquear
}
export function abrirBienvenida() {
  window.dispatchEvent(new Event("abrir-bienvenida"));
}

export default function BienvenidaVideo() {
  const { pathname } = useLocation();
  const [modo, setModo] = useState(null); // null | "obligatorio" | "repaso"

  useEffect(() => {
    if (RUTAS_PUBLICAS.includes(pathname) && !bienvenidaVista()) setModo("obligatorio");
  }, [pathname]);

  useEffect(() => {
    const abrir = () => setModo((m) => m || "repaso");
    window.addEventListener("abrir-bienvenida", abrir);
    return () => window.removeEventListener("abrir-bienvenida", abrir);
  }, []);

  if (!modo) return null;
  return (
    <TutorialRol
      rol="bienvenida"
      obligatorio={modo === "obligatorio"}
      token={null}
      onTerminar={() => {
        try { localStorage.setItem(KEY, "1"); } catch { /* sin almacenamiento */ }
        setModo(null);
        window.dispatchEvent(new Event("bienvenida-terminada"));
      }}
    />
  );
}

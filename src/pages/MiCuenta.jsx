import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, KeyRound, Check, Loader2 } from "lucide-react";
import { C } from "../theme";
import { StaffLayout } from "../components/GovShell";
import { useStaffSesion } from "../context/StaffSesionContext";
import api from "../api";

const HOME = {
  desarrollo_social: "/admin/solicitudes",
  recaudacion: "/recaudacion",
  ventanilla: "/recarga",
  camionero: "/camionero",
  admin_transportistas: "/transportistas",
};

const campo = { width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 10, border: `1px solid ${C.paperDim}`, fontSize: 16, marginBottom: 12 };
const etiqueta = { display: "block", fontSize: 13, fontWeight: 600, color: C.navy, marginBottom: 6 };

/** Cada persona del personal cambia aquí su contraseña (la temporal que le dieron al darla de alta). */
export default function MiCuenta() {
  const { staff, logout, actualizarToken } = useStaffSesion();
  const navigate = useNavigate();
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [repite, setRepite] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);
  const [guardando, setGuardando] = useState(false);

  async function guardar(e) {
    e.preventDefault();
    setError(""); setOk(false);
    if (nueva.length < 10) return setError("La contraseña nueva debe tener al menos 10 caracteres.");
    if (nueva !== repite) return setError("La confirmación no coincide con la contraseña nueva.");
    setGuardando(true);
    try {
      const r = await api.cambiarPassword(actual, nueva, staff.token);
      if (r?.token) actualizarToken(r.token); // las otras sesiones se cerraron; esta sigue con la sesión nueva
      setOk(true); setActual(""); setNueva(""); setRepite("");
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <StaffLayout title="Mi cuenta" variant="municipio" userLabel={staff?.nombre} onLogout={() => { logout(); navigate("/acceso"); }} maxWidth={620}>
      <div style={{ padding: 16 }}>
        <button type="button" onClick={() => navigate(HOME[staff?.rol] || "/")} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", color: C.busBlue, fontSize: 14, fontWeight: 600, cursor: "pointer", padding: 0, marginBottom: 14 }}>
          <ArrowLeft size={16} /> Volver
        </button>

        <div style={{ background: "#fff", border: `1px solid ${C.paperDim}`, borderRadius: 14, padding: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <KeyRound size={18} color={C.navy} />
            <span style={{ fontSize: 17, fontWeight: 800, color: C.navy }}>Cambiar mi contraseña</span>
          </div>
          <p style={{ fontSize: 14, color: "#6b7785", margin: "0 0 16px", lineHeight: 1.5 }}>
            Usuario: <strong className="f-mono">{staff?.usuario}</strong>. Si es tu primer ingreso, cambia la contraseña temporal que te dieron por una que solo tú conozcas (mínimo 10 caracteres).
          </p>

          {error && <div style={{ background: `${C.garnet}12`, border: `1px solid ${C.garnet}`, color: C.garnet, borderRadius: 10, padding: 10, fontSize: 14, marginBottom: 12 }}>{error}</div>}
          {ok && <div style={{ background: "#e7f6ee", border: "1px solid #1F7A56", color: "#1F7A56", borderRadius: 10, padding: 10, fontSize: 14, marginBottom: 12, display: "flex", gap: 6, alignItems: "center" }}><Check size={16} /> Contraseña actualizada.</div>}

          <form onSubmit={guardar}>
            <label style={etiqueta}>Contraseña actual</label>
            <input type="password" autoComplete="current-password" required value={actual} onChange={(e) => setActual(e.target.value)} style={campo} />
            <label style={etiqueta}>Contraseña nueva</label>
            <input type="password" autoComplete="new-password" required minLength={10} value={nueva} onChange={(e) => setNueva(e.target.value)} style={campo} />
            <label style={etiqueta}>Repite la contraseña nueva</label>
            <input type="password" autoComplete="new-password" required value={repite} onChange={(e) => setRepite(e.target.value)} style={campo} />
            <button type="submit" disabled={guardando} style={{ width: "100%", padding: "13px 0", borderRadius: 10, border: "none", background: C.navy, color: "#fff", fontWeight: 700, fontSize: 16, cursor: "pointer" }}>
              {guardando ? <Loader2 size={18} className="spin" /> : "Guardar contraseña"}
            </button>
          </form>
        </div>
      </div>
    </StaffLayout>
  );
}

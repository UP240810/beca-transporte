import React, { useState, useEffect, useCallback } from "react";
import { useNavigate, Link } from "react-router-dom";
import {
  ShieldCheck, ChevronRight, ArrowLeft, User, Phone, Mail,
  GraduationCap, Bus, CheckCircle2, Send, KeyRound, LogOut, Users, Inbox, ShieldAlert,
  Plus, MapPin, History, Ban, FileText,
} from "lucide-react";
import { C } from "../theme";
import { StaffLayout } from "../components/GovShell";
import { useStaffSesion } from "../context/StaffSesionContext";
import useIsDesktop from "../hooks/useIsDesktop";
import api from "../api";
import { formatFechaHora } from "../utils";
import BrandLogos from "../components/BrandLogos";
import FormularioSolicitud from "../components/FormularioSolicitud";

function Badge({ estado }) {
  const map = {
    pendiente: { bg: `${C.gold}22`, color: "#8A6114", label: "Pendiente" },
    corregir: { bg: `${C.garnet}15`, color: C.garnet, label: "En corrección" },
    aprobada: { bg: `${C.mint}33`, color: "#1F7A56", label: "Aprobada" },
    rechazada: { bg: `${C.garnet}22`, color: C.garnet, label: "Rechazada" },
  };
  const s = map[estado];
  return <span style={{ fontSize: 9.5, fontWeight: 700, padding: "3px 8px", borderRadius: 999, background: s.bg, color: s.color }}>{s.label}</span>;
}

function DetalleRow({ icon: Icon, label, value }) {
  return (
    <div style={{ display: "flex", gap: 9, alignItems: "flex-start", marginBottom: 10 }}>
      <Icon size={13} color={C.busBlue} style={{ marginTop: 2, flexShrink: 0 }} />
      <div><div style={{ fontSize: 10, color: "#8993A1" }}>{label}</div><div style={{ fontSize: 12.5, color: C.ink, fontWeight: 600 }}>{value}</div></div>
    </div>
  );
}

const inputStyle = {
  width: "100%", border: `1px solid ${C.paperDim}`, borderRadius: 9,
  padding: "9px 11px", fontSize: 12.5, color: C.ink, outline: "none",
  boxSizing: "border-box", background: "#fff",
};

const COBRO_ESTUDIANTE = 0.4; // el estudiante paga el 40% del boleto (mínimo $1), igual que en el servidor
const cobroEstudiante = (costo) => Math.max(1, Math.round((Number(costo) || 0) * COBRO_ESTUDIANTE));

const slotVacio = () => ({
  modo: "tarifa", rutaId: "", nombreNuevo: "", codigoNuevo: "", costo: "", descuento: "50",
  tablaId: "", origen: "", destino: "", tarifaSugerida: null,
});

/** Tarifa publicada en las cajas para origen → destino dentro de una tabla (fila = origen). */
function buscarTarifaLocal(tablas, tablaId, origen, destino) {
  const t = tablas.find((x) => x.id === tablaId);
  if (!t || !origen || !destino || origen === destino) return null;
  const i = t.comunidades.indexOf(origen);
  const j = t.comunidades.indexOf(destino);
  if (i < 0 || j < 0) return null;
  return { tarifa: t.matriz[i][j], inversa: t.matriz[j][i] };
}

const labelStyle = { fontSize: 10.5, fontWeight: 600, color: C.navy, display: "block", marginBottom: 4 };

/**
 * Panel para asignar las rutas al aprobar.
 * - maxRutas = trayectos que pidió el estudiante (1, o 2 para A→B y B→C).
 * - Cada ruta: por tarifa (tablas de las cajas), del catálogo o alta manual.
 * - La tarifa publicada es solo una SUGERENCIA: Desarrollo Social confirma el precio de cada ruta
 *   y da su visto bueno al final.
 */
function AsignarRutas({ trayectos, maxRutas, tablas, rutasCatalogo, asignaciones, setAsignaciones, vistoBueno, setVistoBueno }) {
  function setSlot(i, patch) {
    setAsignaciones((prev) => prev.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));
  }

  function aplicarTarifa(sl) {
    const tablaId = sl.tablaId || tablas[0]?.id || "";
    const info = buscarTarifaLocal(tablas, tablaId, sl.origen, sl.destino);
    return {
      ...sl,
      tablaId,
      nombreNuevo: sl.origen && sl.destino ? `${sl.origen} → ${sl.destino}` : "",
      tarifaSugerida: info ? info.tarifa : null,
      costo: info ? (info.tarifa != null ? String(info.tarifa) : "") : sl.costo,
    };
  }

  function cambiarTarifa(i, campo, valor) {
    setAsignaciones((prev) => {
      const next = prev.map((a, idx) => {
        if (idx !== i) return a;
        const base = campo === "tablaId" ? { ...a, tablaId: valor, origen: "", destino: "" } : { ...a, [campo]: valor };
        return aplicarTarifa(base);
      });
      // Tramo 2: el punto B del primer tramo es el origen del segundo
      if (i === 0 && campo === "destino" && next[1] && next[1].modo === "tarifa" && !next[1].origen) {
        next[1] = aplicarTarifa({ ...next[1], tablaId: next[0].tablaId, origen: valor });
      }
      return next;
    });
  }

  function agregarSlot() {
    if (asignaciones.length >= maxRutas) return;
    setAsignaciones((prev) => [...prev, slotVacio()]);
  }

  function quitarSlot(i) {
    if (asignaciones.length <= 1) return;
    setAsignaciones((prev) => prev.filter((_, idx) => idx !== i));
  }

  const nombreDe = (sl) => {
    if (sl.modo === "existente") {
      const r = rutasCatalogo.find((x) => String(x.id) === String(sl.rutaId));
      return r ? r.nombre : "";
    }
    return (sl.nombreNuevo || "").trim();
  };

  const botonModo = (i, slot, modo, texto) => (
    <button
      type="button"
      onClick={() => setSlot(i, { modo })}
      style={{
        flex: 1, padding: "7px 0", borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: "pointer",
        border: `1px solid ${slot.modo === modo ? C.busBlue : C.paperDim}`,
        background: slot.modo === modo ? C.busBlue : "#fff",
        color: slot.modo === modo ? "#fff" : C.ink,
      }}
    >
      {texto}
    </button>
  );

  return (
    <div style={{ background: C.paper, border: `1px solid ${C.paperDim}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: C.navy, marginBottom: 6 }}>Asignar ruta(s) y precio</div>
      <p style={{ fontSize: 11, color: "#6b7785", marginTop: 0, marginBottom: 12, lineHeight: 1.45 }}>
        {maxRutas === 1
          ? "El estudiante pidió 1 ruta: solo puedes asignarle una."
          : "El estudiante pidió 2 rutas: puedes asignarle los dos tramos (de A a B y de B a C), o solo uno."}
        {" "}Usa la tarifa de las cajas como base y confirma el precio de cada ruta.
      </p>

      {trayectos && trayectos.length > 0 && (
        <div style={{ background: `${C.skyBlue}33`, borderRadius: 9, padding: 10, marginBottom: 12 }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: C.navy, letterSpacing: 0.4, marginBottom: 6 }}>LO QUE PIDIÓ EL ESTUDIANTE</div>
          {trayectos.map((t, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: C.ink, marginBottom: i < trayectos.length - 1 ? 4 : 0 }}>
              <MapPin size={12} color={C.busBlue} /> {t}
            </div>
          ))}
        </div>
      )}

      {asignaciones.map((slot, i) => {
        const tablaId = slot.tablaId || tablas[0]?.id || "";
        const tabla = tablas.find((t) => t.id === tablaId);
        const info = slot.modo === "tarifa" ? buscarTarifaLocal(tablas, tablaId, slot.origen, slot.destino) : null;
        const costo = Number(slot.costo);
        return (
          <div key={i} style={{ background: "#fff", border: `1px solid ${C.paperDim}`, borderRadius: 10, padding: 12, marginBottom: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: C.navy }}>
                {maxRutas > 1 ? (i === 0 ? "Tramo 1 · de A a B" : "Tramo 2 · de B a C") : "Ruta oficial"}
              </span>
              {asignaciones.length > 1 && (
                <button type="button" onClick={() => quitarSlot(i)} style={{ background: "none", border: "none", color: C.garnet, fontSize: 11, cursor: "pointer" }}>
                  Quitar
                </button>
              )}
            </div>

            <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
              {botonModo(i, slot, "tarifa", "Por tarifa")}
              {botonModo(i, slot, "existente", "Del catálogo")}
              {botonModo(i, slot, "nueva", "Alta manual")}
            </div>

            {slot.modo === "tarifa" && (
              <div>
                {tablas.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: C.garnet }}>No se pudieron cargar las tarifas. Usa “Del catálogo” o “Alta manual”.</div>
                ) : (
                  <>
                    {tablas.length > 1 && (
                      <>
                        <label style={labelStyle}>Tabla de tarifas</label>
                        <select value={tablaId} onChange={(e) => cambiarTarifa(i, "tablaId", e.target.value)} style={{ ...inputStyle, appearance: "none", marginBottom: 8 }}>
                          {tablas.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                        </select>
                      </>
                    )}
                    <div style={{ display: "flex", gap: 8 }}>
                      <div style={{ flex: 1 }}>
                        <label style={labelStyle}>{maxRutas > 1 ? (i === 0 ? "Punto A (origen)" : "Punto B (origen)") : "Origen"}</label>
                        <select value={slot.origen} onChange={(e) => cambiarTarifa(i, "origen", e.target.value)} style={{ ...inputStyle, appearance: "none" }}>
                          <option value="">Elige…</option>
                          {(tabla?.comunidades || []).map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={labelStyle}>{maxRutas > 1 ? (i === 0 ? "Punto B (destino)" : "Punto C (destino)") : "Destino"}</label>
                        <select value={slot.destino} onChange={(e) => cambiarTarifa(i, "destino", e.target.value)} style={{ ...inputStyle, appearance: "none" }}>
                          <option value="">Elige…</option>
                          {(tabla?.comunidades || []).filter((c) => c !== slot.origen).map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                    </div>
                    {info && info.tarifa != null && (
                      <div style={{ fontSize: 11.5, color: "#1f7a4d", marginTop: 8, fontWeight: 600 }}>
                        Tarifa publicada: ${info.tarifa}
                        {info.inversa != null && info.inversa !== info.tarifa && (
                          <span style={{ color: "#8a6d1f", fontWeight: 500 }}> · en sentido contrario la hoja dice ${info.inversa}</span>
                        )}
                      </div>
                    )}
                    {info && info.tarifa == null && (
                      <div style={{ fontSize: 11.5, color: "#8a6d1f", marginTop: 8 }}>
                        La hoja no trae tarifa directa para este tramo (aparece “=”). Captura el precio que corresponda.
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {slot.modo === "existente" && (
              <select
                value={slot.rutaId}
                onChange={(e) => {
                  const id = e.target.value;
                  const r = rutasCatalogo.find((x) => String(x.id) === String(id));
                  const costoRuta = r && Number(r.costo_por_viaje) > 0 ? Number(r.costo_por_viaje) : null;
                  setSlot(i, {
                    rutaId: id,
                    tarifaSugerida: null,
                    // Si el catálogo trae $0 no se inventa un precio: Desarrollo Social lo captura
                    costo: costoRuta != null ? String(costoRuta) : slot.costo,
                    descuento: r ? String(r.descuento_pct ?? 60) : slot.descuento,
                  });
                }}
                style={{ ...inputStyle, appearance: "none" }}
              >
                <option value="">Selecciona una ruta…</option>
                {rutasCatalogo.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.codigo ? `${r.codigo} · ` : ""}{r.nombre} · ${r.costo_por_viaje}/viaje · -{r.descuento_pct}%
                  </option>
                ))}
              </select>
            )}

            {slot.modo === "nueva" && (
              <div>
                <label style={labelStyle}>Nombre oficial de la ruta</label>
                <input
                  style={inputStyle}
                  value={slot.nombreNuevo}
                  onChange={(e) => setSlot(i, { nombreNuevo: e.target.value, tarifaSugerida: null })}
                  placeholder="Ej. Calvillo Centro → Los Patos"
                />
                <label style={{ ...labelStyle, marginTop: 8 }}>Código (opcional)</label>
                <input
                  style={inputStyle}
                  value={slot.codigoNuevo || ""}
                  onChange={(e) => setSlot(i, { codigoNuevo: e.target.value })}
                  placeholder="Ej. R001"
                />
              </div>
            )}

            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <div style={{ flex: 1 }}>
                <label style={labelStyle}>Precio por viaje ($) *</label>
                <input
                  style={inputStyle}
                  type="number"
                  min="1"
                  value={slot.costo}
                  onChange={(e) => setSlot(i, { costo: e.target.value })}
                  placeholder="Obligatorio"
                />
              </div>
              <div style={{ flex: 1 }}>
                <label style={labelStyle}>Descuento (%)</label>
                <input
                  style={inputStyle}
                  type="number"
                  min="0"
                  max="100"
                  value={slot.descuento}
                  onChange={(e) => setSlot(i, { descuento: e.target.value })}
                />
              </div>
            </div>
            {slot.tarifaSugerida != null && Number.isFinite(costo) && costo > 0 && costo !== slot.tarifaSugerida && (
              <p style={{ fontSize: 11, color: "#8a6d1f", margin: "6px 0 0" }}>
                Distinto a la tarifa publicada (${slot.tarifaSugerida}). Quedará registrado.
              </p>
            )}
            <p style={{ fontSize: 10, color: "#8993A1", margin: "6px 0 0" }}>
              El precio se guarda en la ruta: si ya existía con otro precio, cambia para todos sus estudiantes.
            </p>
          </div>
        );
      })}

      {asignaciones.length < maxRutas && (
        <button
          type="button"
          onClick={agregarSlot}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
            width: "100%", padding: "8px 0", borderRadius: 9, border: `1px dashed ${C.busBlue}`,
            background: "none", color: C.busBlue, fontSize: 11.5, fontWeight: 600, cursor: "pointer", marginBottom: 10,
          }}
        >
          <Plus size={14} /> Agregar el segundo tramo (de B a C)
        </button>
      )}

      <div style={{ background: "#FFF8E7", border: `1px solid ${C.gold}`, borderRadius: 10, padding: 12 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: C.navy, marginBottom: 6 }}>Resumen para tu visto bueno</div>
        {asignaciones.map((sl, i) => {
          const c = Number(sl.costo);
          const ok = Number.isFinite(c) && c > 0;
          return (
            <div key={i} style={{ fontSize: 12, color: C.ink, marginBottom: 4, lineHeight: 1.4 }}>
              <strong>{maxRutas > 1 ? `Tramo ${i + 1}` : "Ruta"}:</strong> {nombreDe(sl) || "—"} ·{" "}
              {ok ? <>boleto ${c} · <strong>el estudiante paga ${cobroEstudiante(c)} por viaje</strong> (40%)</> : "falta el precio"}
            </div>
          );
        })}
        <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12, color: C.navy, fontWeight: 600, marginTop: 8, cursor: "pointer" }}>
          <input type="checkbox" checked={vistoBueno} onChange={(e) => setVistoBueno(e.target.checked)} style={{ marginTop: 2 }} />
          Doy mi visto bueno a las rutas y a los precios de este resumen.
        </label>
      </div>
    </div>
  );
}

function construirRutasAsignadas(asignaciones) {
  return asignaciones.map((slot) => {
    const costo = Number(slot.costo);
    const descuento = Number(slot.descuento);
    const comunes = {
      costo_por_viaje: costo,
      descuento_pct: Number.isFinite(descuento) && descuento >= 0 ? descuento : undefined,
      tarifa_sugerida: slot.tarifaSugerida != null ? slot.tarifaSugerida : undefined,
    };
    if (slot.modo === "existente") return { rutaId: Number(slot.rutaId), ...comunes };
    return { nombre: (slot.nombreNuevo || "").trim(), codigo: (slot.codigoNuevo || "").trim() || undefined, ...comunes };
  });
}

function validarAsignaciones(asignaciones, vistoBueno) {
  for (let i = 0; i < asignaciones.length; i++) {
    const s = asignaciones[i];
    if (s.modo === "existente" && !s.rutaId) return `Elige una ruta del catálogo para la ruta ${i + 1}.`;
    if (s.modo === "tarifa" && (!s.origen || !s.destino)) return `Elige el origen y el destino de la ruta ${i + 1}.`;
    if ((s.modo === "nueva" || s.modo === "tarifa") && !(s.nombreNuevo || "").trim()) return `Falta el nombre de la ruta ${i + 1}.`;
    const costo = Number(s.costo);
    if (!Number.isFinite(costo) || costo <= 0) return `Indica el precio por viaje ($) de la ruta ${i + 1}.`;
  }
  if (!vistoBueno) return "Marca tu visto bueno a los precios para poder aprobar.";
  return null;
}

// Los tres botones comparten medidas: mismo alto, texto en una línea y se acomodan en 2 filas si no caben.
const btnAccion = {
  flex: "1 1 130px", minHeight: 46, padding: "0 12px", borderRadius: 10,
  display: "flex", alignItems: "center", justifyContent: "center", gap: 7,
  fontSize: 13, fontWeight: 700, lineHeight: 1.2, whiteSpace: "nowrap", cursor: "pointer", boxSizing: "border-box",
};

function DetalleSolicitud({ solicitud, token, onBack, onActualizado }) {
  const [modo, setModo] = useState(null);
  const [motivo, setMotivo] = useState("");
  const [credenciales, setCredenciales] = useState(null);
  const [error, setError] = useState("");
  const [procesando, setProcesando] = useState(false);
  const [verFormulario, setVerFormulario] = useState(false);
  const [rutasCatalogo, setRutasCatalogo] = useState([]);
  const [tablas, setTablas] = useState([]);
  const [vistoBueno, setVistoBueno] = useState(false);
  const [asignaciones, setAsignaciones] = useState([slotVacio()]);
  // Cuántas rutas puede asignar: las que pidió el estudiante (1, o 2 para A→B y B→C)
  const maxRutas = Math.max(1, Math.min(2, (solicitud?.trayectos || []).length || 1));

  useEffect(() => {
    setModo(null);
    setMotivo("");
    setCredenciales(null);
    setError("");
    setVerFormulario(false);
    // Un tramo por cada trayecto que pidió el estudiante (máximo 2), sin precio por omisión
    setAsignaciones(Array.from({ length: maxRutas }, () => slotVacio()));
    setVistoBueno(false);
  }, [solicitud?.folio]);

  // Cualquier cambio en rutas o precios obliga a dar de nuevo el visto bueno
  const firma = JSON.stringify(asignaciones.map((a) => [a.modo, a.rutaId, a.nombreNuevo, a.costo]));
  useEffect(() => { setVistoBueno(false); }, [firma]);

  useEffect(() => {
    if (modo === "aprobar") {
      api.rutas().then(setRutasCatalogo).catch(() => setRutasCatalogo([]));
      api.tarifas(token).then((d) => setTablas(d.tablas || [])).catch(() => setTablas([]));
    }
  }, [modo]);

  async function confirmarRechazo() {
    if (!motivo.trim()) return;
    setProcesando(true);
    setError("");
    try {
      await api.rechazarSolicitud(solicitud.folio, motivo, token);
      setModo("rechazada-ok");
      onActualizado();
    } catch (err) {
      setError(err.message);
    } finally {
      setProcesando(false);
    }
  }

  async function confirmarCorreccion() {
    if (!motivo.trim()) return;
    setProcesando(true);
    setError("");
    try {
      const resp = await api.corregirSolicitud(solicitud.folio, motivo, token);
      setCredenciales(resp);
      setModo("correccion-enviada");
      onActualizado();
    } catch (err) {
      setError(err.message);
    } finally {
      setProcesando(false);
    }
  }

  async function confirmarAprobacion() {
    const errValid = validarAsignaciones(asignaciones, vistoBueno);
    if (errValid) {
      setError(errValid);
      return;
    }
    setProcesando(true);
    setError("");
    try {
      const rutasAsignadas = construirRutasAsignadas(asignaciones);
      const cred = await api.aprobarSolicitud(solicitud.folio, rutasAsignadas, token);
      setCredenciales(cred);
      setModo("aprobada");
      onActualizado();
    } catch (err) {
      setError(err.message);
    } finally {
      setProcesando(false);
    }
  }

  const trayectos = solicitud.trayectos?.length
    ? solicitud.trayectos
    : (solicitud.rutas || []);

  return (
    <div style={{ padding: 16 }}>
      {verFormulario && <FormularioSolicitud solicitud={solicitud} token={token} onCerrar={() => setVerFormulario(false)} />}
      {onBack && (
        <button onClick={onBack} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", color: C.navy, fontSize: 12.5, fontWeight: 600, cursor: "pointer", padding: 0, marginBottom: 14 }}>
          <ArrowLeft size={15} /> Volver a solicitudes
        </button>
      )}

      {modo === "aprobada" ? (
        <div style={{ textAlign: "center", padding: "20px 6px" }}>
          <div style={{ width: 54, height: 54, borderRadius: "50%", background: `${C.mint}33`, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}>
            <CheckCircle2 size={26} color="#1F7A56" />
          </div>
          <div className="f-display" style={{ fontSize: 15.5, fontWeight: 700, color: C.navy }}>Solicitud aprobada</div>
          <p style={{ fontSize: 12, color: "#5B6675", marginTop: 6 }}>
            Se creó la cuenta del alumno{credenciales?.correoEnviado ? <> y se envió un correo con sus datos de acceso a <strong>{credenciales?.correo}</strong></> : <> — el correo con sus datos de acceso <strong>no se pudo enviar</strong>, avísale por otro medio</>}.
          </p>
          <div style={{ marginTop: 16, background: C.navy, borderRadius: 12, padding: 16, textAlign: "left" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}><KeyRound size={13} color={C.gold} /><span style={{ fontSize: 10.5, color: C.skyBlue, letterSpacing: 0.5 }}>CREDENCIALES (copia de respaldo)</span></div>
            <div style={{ fontSize: 11, color: C.skyBlue, marginBottom: 2 }}>Usuario</div>
            <div className="f-mono" style={{ fontSize: 14, color: "#fff", fontWeight: 600, marginBottom: 10 }}>{credenciales?.usuario}</div>
            <div style={{ fontSize: 11, color: C.skyBlue, marginBottom: 2 }}>Contraseña temporal</div>
            <div className="f-mono" style={{ fontSize: 14, color: C.gold, fontWeight: 600 }}>{credenciales?.password}</div>
          </div>
        </div>
      ) : modo === "correccion-enviada" ? (
        <div style={{ textAlign: "center", padding: "20px 6px" }}>
          <div style={{ width: 54, height: 54, borderRadius: "50%", background: `${C.gold}26`, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}>
            <Send size={24} color="#8A6114" />
          </div>
          <div className="f-display" style={{ fontSize: 15.5, fontWeight: 700, color: C.navy }}>Corrección solicitada</div>
          <p style={{ fontSize: 12, color: "#5B6675", marginTop: 6, lineHeight: 1.6 }}>
            {credenciales?.correoEnviado
              ? "Se envió un correo explicando qué corregir. La solicitud sigue activa para que la vuelvan a enviar — no se eliminó."
              : "El correo no se pudo enviar — avísale al estudiante por otro medio. La solicitud sigue activa para que la vuelvan a enviar — no se eliminó."}
          </p>
        </div>
      ) : modo === "rechazada-ok" ? (
        <div style={{ textAlign: "center", padding: "20px 6px" }}>
          <div style={{ width: 54, height: 54, borderRadius: "50%", background: `${C.garnet}18`, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}>
            <Ban size={24} color={C.garnet} />
          </div>
          <div className="f-display" style={{ fontSize: 15.5, fontWeight: 700, color: C.navy }}>Solicitud rechazada</div>
          <p style={{ fontSize: 12, color: "#5B6675", marginTop: 6, lineHeight: 1.6 }}>
            Quedó registrado en el historial quién rechazó y el motivo. La solicitud ya no aparece en pendientes.
          </p>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 4 }}>
            {solicitud.foto_base64 && (
              <img src={solicitud.foto_base64} alt={solicitud.nombre} style={{ width: 46, height: 46, borderRadius: 10, objectFit: "cover", border: `1px solid ${C.paperDim}`, flexShrink: 0 }} />
            )}
            <div style={{ flex: 1, display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div className="f-display" style={{ fontSize: 16, fontWeight: 700, color: C.navy }}>{solicitud.nombre} {solicitud.apellidos}</div>
              <Badge estado={solicitud.estado} />
            </div>
          </div>
          <div className="f-mono" style={{ fontSize: 11, color: "#8993A1", marginBottom: 16 }}>{solicitud.folio} · recibida {formatFechaHora(solicitud.creado_en)}</div>

          {Array.isArray(solicitud.eventos) && solicitud.eventos.length > 0 && (
            <div style={{ background: C.paper, border: `1px solid ${C.paperDim}`, borderRadius: 12, padding: 12, marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                <History size={13} color={C.navy} />
                <span style={{ fontSize: 11.5, fontWeight: 700, color: C.navy }}>Historial de decisiones</span>
              </div>
              {solicitud.eventos.map((ev) => (
                <div key={ev.id} style={{ padding: "8px 0", borderTop: `1px solid ${C.paperDim}`, fontSize: 11.5 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontWeight: 700, color: C.navy, textTransform: "capitalize" }}>{ev.accion}</span>
                    <span className="f-mono" style={{ fontSize: 10, color: "#8993A1" }}>{formatFechaHora(ev.fecha)}</span>
                  </div>
                  <div style={{ color: "#5B6675", marginTop: 2 }}>Por: <strong>{ev.usuario}</strong></div>
                  {ev.comentario && <div style={{ color: "#6b7785", marginTop: 2, fontStyle: "italic" }}>{ev.comentario}</div>}
                </div>
              ))}
            </div>
          )}


          {solicitud.direccion && (
            <div style={{ fontSize: 12, color: "#5B6675", marginBottom: 8 }}>
              <strong>Dirección:</strong> {solicitud.direccion}
              {solicitud.colonia_localidad ? ` · ${solicitud.colonia_localidad}` : ""}
              {solicitud.celular ? ` · Cel. ${solicitud.celular}` : ""}
            </div>
          )}

          <button
            type="button"
            onClick={() => setVerFormulario(true)}
            style={{
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%",
              minHeight: 46, padding: "0 14px", borderRadius: 10, marginBottom: 14, cursor: "pointer",
              border: `1.5px solid ${C.navy}`, background: `${C.navy}0A`, color: C.navy, fontWeight: 700, fontSize: 13.5,
            }}
          >
            <FileText size={16} /> Ver formulario completo
          </button>

          {Array.isArray(solicitud.documentos) && solicitud.documentos.length > 0 && (
            <div style={{ background: C.paper, border: `1px solid ${C.paperDim}`, borderRadius: 12, padding: 12, marginBottom: 14 }}>
              <div style={{ fontWeight: 700, color: C.navy, marginBottom: 8, fontSize: 12 }}>Documentos PDF</div>
              {solicitud.documentos.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={async () => {
                    try {
                      const data = await api.descargarDocumentoSolicitud(solicitud.folio, d.id, token);
                      const a = document.createElement("a");
                      a.href = data.dataBase64;
                      a.download = data.nombreArchivo || `${d.tipo}.pdf`;
                      a.click();
                    } catch (err) {
                      setError(err.message);
                    }
                  }}
                  style={{
                    display: "block", width: "100%", textAlign: "left", marginBottom: 6,
                    padding: "8px 10px", borderRadius: 8, border: `1px solid ${C.paperDim}`,
                    background: "#fff", fontSize: 11.5, color: C.busBlue, fontWeight: 600, cursor: "pointer",
                  }}
                >
                  Descargar: {d.tipo.replace(/_/g, " ")} {d.nombre_archivo ? `(${d.nombre_archivo})` : ""}
                </button>
              ))}
            </div>
          )}

          {solicitud.estado === "corregir" && solicitud.motivo_correccion && (
            <div style={{ background: `${C.garnet}10`, border: `1px solid ${C.garnet}`, borderRadius: 10, padding: 12, marginBottom: 16, fontSize: 11.5, color: C.garnet }}>
              <strong>Corrección ya solicitada:</strong> {solicitud.motivo_correccion}
            </div>
          )}

          <div style={{ background: "#fff", border: `1px solid ${C.paperDim}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: C.busBlue, letterSpacing: 0.5, marginBottom: 10 }}>CONTACTO</div>
            <DetalleRow icon={Phone} label="Teléfono" value={solicitud.telefono} />
            <DetalleRow icon={Mail} label="Correo" value={solicitud.correo} />
          </div>

          <div style={{ background: "#fff", border: `1px solid ${C.paperDim}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: C.busBlue, letterSpacing: 0.5, marginBottom: 10 }}>ESCOLARES</div>
            <DetalleRow icon={GraduationCap} label="Escuela" value={solicitud.escuela} />
            <DetalleRow icon={GraduationCap} label="Carrera" value={solicitud.carrera} />
            <DetalleRow icon={GraduationCap} label="Grado" value={solicitud.grado} />
            <DetalleRow icon={User} label="No. estudiante" value={solicitud.matricula} />
          </div>

          <div style={{ background: "#fff", border: `1px solid ${C.paperDim}`, borderRadius: 12, padding: 14, marginBottom: 18 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: C.busBlue, letterSpacing: 0.5, marginBottom: 10 }}>TRAYECTO(S) QUE INDICÓ</div>
            {trayectos.length === 0 ? (
              <div style={{ fontSize: 12, color: "#8993A1" }}>Sin trayectos registrados.</div>
            ) : (
              trayectos.map((r, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: C.ink, marginBottom: i < trayectos.length - 1 ? 6 : 0 }}>
                  <Bus size={13} color={C.busBlue} /> {r}
                </div>
              ))
            )}
          </div>

          {error && (
            <div style={{ display: "flex", alignItems: "center", gap: 7, background: `${C.garnet}12`, border: `1px solid ${C.garnet}`, color: C.garnet, borderRadius: 9, padding: "10px 12px", fontSize: 11.5, marginBottom: 14 }}>
              <ShieldAlert size={13} /> {error}
            </div>
          )}

          {solicitud.estado === "aprobada" ? (
            <div style={{ fontSize: 12, color: "#8993A1", textAlign: "center", padding: "10px 0" }}>Esta solicitud ya fue aprobada.</div>
          ) : modo === "rechazar" ? (
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: C.navy, marginBottom: 8 }}>Motivo del rechazo (queda en el historial)</div>
              <textarea
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                rows={3}
                placeholder="Ej. No cumple requisitos de residencia / documentos incompletos…"
                style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${C.paperDim}`, borderRadius: 9, padding: 10, fontSize: 12.5, resize: "vertical", marginBottom: 10 }}
              />
              {error && <div style={{ fontSize: 11.5, color: C.garnet, marginBottom: 8 }}>{error}</div>}
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" onClick={() => { setModo(null); setMotivo(""); setError(""); }} style={{ flex: 1, padding: "9px 0", borderRadius: 9, border: `1px solid ${C.paperDim}`, background: "#fff", color: C.navy, fontSize: 12, cursor: "pointer" }}>Cancelar</button>
                <button type="button" onClick={confirmarRechazo} disabled={!motivo.trim() || procesando} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "9px 0", borderRadius: 9, border: "none", background: C.garnet, color: "#fff", fontSize: 12, fontWeight: 700, cursor: motivo.trim() ? "pointer" : "not-allowed", opacity: motivo.trim() ? 1 : 0.5 }}>
                  <Ban size={14} /> {procesando ? "Guardando…" : "Confirmar rechazo"}
                </button>
              </div>
            </div>
          ) : modo === "corregir" ? (
            <div style={{ background: C.paper, border: `1px solid ${C.paperDim}`, borderRadius: 12, padding: 14 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: C.navy, marginBottom: 8 }}>¿Qué debe corregir el estudiante?</div>
              <textarea
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Ej. El número de estudiante no coincide con el formato de la escuela (cbta/cbtis/utc…)."
                rows={3}
                style={{ width: "100%", border: `1px solid ${C.paperDim}`, borderRadius: 9, padding: 10, fontSize: 12.5, boxSizing: "border-box", resize: "none", outline: "none" }}
              />
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button onClick={() => setModo(null)} disabled={procesando} style={{ flex: 1, padding: "9px 0", borderRadius: 9, border: `1px solid ${C.paperDim}`, background: "#fff", color: C.ink, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                  Cancelar
                </button>
                <button onClick={confirmarCorreccion} disabled={!motivo.trim() || procesando} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "9px 0", borderRadius: 9, border: "none", background: C.garnet, color: "#fff", fontSize: 12, fontWeight: 700, cursor: motivo.trim() ? "pointer" : "not-allowed", opacity: motivo.trim() ? 1 : 0.5 }}>
                  <Send size={13} /> {procesando ? "Enviando…" : "Enviar corrección"}
                </button>
              </div>
            </div>
          ) : modo === "aprobar" ? (
            <div>
              <AsignarRutas
                trayectos={trayectos}
                maxRutas={maxRutas}
                tablas={tablas}
                rutasCatalogo={rutasCatalogo}
                asignaciones={asignaciones}
                setAsignaciones={setAsignaciones}
                vistoBueno={vistoBueno}
                setVistoBueno={setVistoBueno}
              />
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => { setModo(null); setError(""); }} disabled={procesando} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: `1px solid ${C.paperDim}`, background: "#fff", color: C.ink, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
                  Cancelar
                </button>
                <button onClick={confirmarAprobacion} disabled={procesando || !vistoBueno} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "11px 0", borderRadius: 10, border: "none", background: C.busBlue, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: vistoBueno ? "pointer" : "not-allowed", opacity: vistoBueno ? 1 : 0.5 }}>
                  <CheckCircle2 size={14} /> {procesando ? "Procesando…" : "Confirmar aprobación"}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button type="button" onClick={() => setModo("rechazar")} disabled={procesando} style={{ ...btnAccion, border: `1px solid ${C.paperDim}`, background: "#fff", color: C.garnet }}>
                <Ban size={15} style={{ flexShrink: 0 }} /> Rechazar
              </button>
              <button type="button" onClick={() => setModo("corregir")} disabled={procesando} style={{ ...btnAccion, border: `1px solid ${C.garnet}`, background: "#fff", color: C.garnet }}>
                <Send size={15} style={{ flexShrink: 0 }} /> Pedir corrección
              </button>
              <button type="button" onClick={() => setModo("aprobar")} disabled={procesando} style={{ ...btnAccion, border: "none", background: C.busBlue, color: "#fff" }}>
                <CheckCircle2 size={15} style={{ flexShrink: 0 }} /> Aprobar
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ListaSolicitudes({ filtro, setFiltro, conteos, filtradas, cargando, seleccionada, onSelect, onRutas }) {
  return (
    <div>
      <div className="f-display" style={{ fontSize: 16, fontWeight: 700, color: C.navy, marginBottom: 3 }}>Solicitudes</div>
      <div style={{ fontSize: 11.5, color: "#6b7785", marginBottom: 14 }}>Revisa, aprueba o pide correcciones.</div>
      <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
        {[["pendiente", "Pendientes"], ["corregir", "En corrección"], ["aprobada", "Aprobadas"], ["rechazada", "Rechazadas"]].map(([key, label]) => (
          <button key={key} onClick={() => setFiltro(key)} style={{ flex: "1 1 90px", padding: "8px 4px", borderRadius: 9, fontSize: 11, fontWeight: 700, cursor: "pointer", border: `1px solid ${filtro === key ? C.busBlue : C.paperDim}`, background: filtro === key ? C.busBlue : "#fff", color: filtro === key ? "#fff" : C.ink }}>
            {label} ({conteos[key] ?? "…"})
          </button>
        ))}
        <button
          type="button"
          onClick={onRutas}
          title="Catálogo de rutas y costos"
          style={{
            flex: "0 0 auto", padding: "8px 12px", borderRadius: 9, fontSize: 11, fontWeight: 700, cursor: "pointer",
            border: `1px solid ${C.navy}`, background: C.navy, color: "#fff",
            display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap",
          }}
        >
          <Bus size={13} /> Rutas
        </button>
      </div>
      <div style={{ background: "#fff", borderRadius: 12, border: `1px solid ${C.paperDim}`, overflow: "hidden" }}>
        {cargando ? (
          <div style={{ padding: 20, textAlign: "center", fontSize: 12, color: "#8993A1" }}>Cargando…</div>
        ) : filtradas.length === 0 ? (
          <div style={{ padding: 20, textAlign: "center", fontSize: 12, color: "#8993A1" }}>No hay solicitudes en esta categoría.</div>
        ) : (
          filtradas.map((s, i) => (
            <button
              key={s.folio}
              onClick={() => onSelect(s)}
              style={{
                width: "100%", textAlign: "left", display: "flex", justifyContent: "space-between", alignItems: "center",
                padding: "12px 14px", border: "none", cursor: "pointer",
                background: seleccionada?.folio === s.folio ? `${C.busBlue}0F` : "#fff",
                borderBottom: i < filtradas.length - 1 ? `1px solid ${C.paperDim}` : "none",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                {s.foto_base64 && (
                  <img src={s.foto_base64} alt={s.nombre} style={{ width: 34, height: 34, borderRadius: 8, objectFit: "cover", flexShrink: 0 }} />
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 3 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: C.navy }}>{s.nombre} {s.apellidos}</span>
                    <Badge estado={s.estado} />
                  </div>
                  <div className="f-mono" style={{ fontSize: 10.5, color: "#8993A1" }}>{s.folio} · {formatFechaHora(s.creado_en)}</div>
                </div>
              </div>
              <ChevronRight size={15} color="#8993A1" />
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/** Estado del correo a estudiantes y periodo de inscripción (arriba de la lista de solicitudes). */
function PanelEstado({ token }) {
  const [correo, setCorreo] = useState(null);
  const [periodo, setPeriodo] = useState(null);
  const [abierto, setAbierto] = useState(null); // null | "correo" | "periodo"
  const [para, setPara] = useState("");
  const [abre, setAbre] = useState("");
  const [cierra, setCierra] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const cargar = useCallback(() => {
    api.correoEstado(token).then(setCorreo).catch(() => {});
    api.configPublica().then((d) => { setPeriodo(d.inscripciones); setAbre(d.inscripciones.abre || ""); setCierra(d.inscripciones.cierra || ""); }).catch(() => {});
  }, [token]);
  useEffect(() => { cargar(); }, [cargar]);

  const correoMal = correo && (!correo.configurado || (correo.ultimoEnvio && !correo.ultimoEnvio.ok));
  const chip = { display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, border: "none", cursor: "pointer", fontFamily: "inherit" };

  async function probar() {
    setBusy(true); setMsg("");
    try { const r = await api.correoPrueba(para, token); setMsg(r.mensaje); } catch (e) { setMsg(e.message); } finally { setBusy(false); cargar(); }
  }
  async function guardarPeriodo() {
    setBusy(true); setMsg("");
    try { const r = await api.guardarInscripciones(abre, cierra, token); setPeriodo(r.inscripciones); setMsg("Periodo guardado."); } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  }

  return (
    <div style={{ padding: "12px 20px 0" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {correo && (
          <button type="button" onClick={() => { setAbierto(abierto === "correo" ? null : "correo"); setMsg(""); }} style={{ ...chip, background: correoMal ? `${C.garnet}18` : `${C.mint}33`, color: correoMal ? C.garnet : "#1F7A56" }}>
            {correoMal ? <ShieldAlert size={14} /> : <CheckCircle2 size={14} />}
            {correoMal ? "Los correos a estudiantes NO se están enviando" : `Correo a estudiantes: activo (${correo.proveedor})`}
          </button>
        )}
        {periodo && (
          <button type="button" onClick={() => { setAbierto(abierto === "periodo" ? null : "periodo"); setMsg(""); }} style={{ ...chip, background: periodo.abierta ? `${C.skyBlue}40` : `${C.gold}30`, color: C.navy }}>
            Inscripciones: {periodo.abierta ? "abiertas" : periodo.estado === "proxima" ? `abren ${periodo.abre}` : `cerradas desde ${periodo.cierra}`}
            {periodo.abierta && periodo.cierra ? ` hasta ${periodo.cierra}` : ""}
          </button>
        )}
      </div>

      {abierto === "correo" && correo && (
        <div style={{ marginTop: 10, background: "#fff", border: `1px solid ${C.paperDim}`, borderRadius: 12, padding: 14, fontSize: 13, color: C.ink, lineHeight: 1.5 }}>
          <div>Proveedor: <strong>{correo.proveedor}</strong>{correo.remitente ? <> · remitente <span className="f-mono">{correo.remitente}</span></> : null}</div>
          {correo.ultimoEnvio && (
            <div>Último envío: {correo.ultimoEnvio.ok ? "correcto" : "falló"} · {correo.ultimoEnvio.para}{correo.ultimoEnvio.error ? <> · <span style={{ color: C.garnet }}>{correo.ultimoEnvio.error}</span></> : null}</div>
          )}
          {(correo.avisos || []).map((a) => <div key={a} style={{ color: C.garnet, marginTop: 4 }}>{a}</div>)}
          <div style={{ marginTop: 8, color: "#5B6675" }}>Mientras el correo no funcione, al aprobar aparecen el usuario y la contraseña en pantalla para dárselos al estudiante en persona.</div>
          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <input value={para} onChange={(e) => setPara(e.target.value)} placeholder="tu.correo@ejemplo.com" style={{ flex: "1 1 220px", padding: "8px 10px", borderRadius: 8, border: `1px solid ${C.paperDim}`, fontSize: 13 }} />
            <button type="button" disabled={busy || !para} onClick={probar} style={{ ...chip, borderRadius: 8, background: C.navy, color: "#fff", opacity: busy || !para ? 0.6 : 1 }}>{busy ? "Enviando…" : "Enviar correo de prueba"}</button>
          </div>
        </div>
      )}

      {abierto === "periodo" && (
        <div style={{ marginTop: 10, background: "#fff", border: `1px solid ${C.paperDim}`, borderRadius: 12, padding: 14, fontSize: 13, color: C.ink }}>
          <div style={{ marginBottom: 8, color: "#5B6675" }}>Fechas en que el público puede enviar solicitudes. Déjalas vacías para tener las inscripciones abiertas siempre.</div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
            <label style={{ display: "grid", gap: 4 }}>Abren<input type="date" value={abre} onChange={(e) => setAbre(e.target.value)} style={{ padding: "7px 9px", borderRadius: 8, border: `1px solid ${C.paperDim}` }} /></label>
            <label style={{ display: "grid", gap: 4 }}>Cierran<input type="date" value={cierra} onChange={(e) => setCierra(e.target.value)} style={{ padding: "7px 9px", borderRadius: 8, border: `1px solid ${C.paperDim}` }} /></label>
            <button type="button" disabled={busy} onClick={guardarPeriodo} style={{ ...chip, borderRadius: 8, background: C.navy, color: "#fff" }}>Guardar</button>
            <button type="button" disabled={busy} onClick={() => { setAbre(""); setCierra(""); }} style={{ ...chip, borderRadius: 8, background: C.paper, color: C.navy }}>Quitar fechas</button>
          </div>
        </div>
      )}
      {msg && <div style={{ marginTop: 8, fontSize: 13, color: C.navy }}>{msg}</div>}
    </div>
  );
}

export default function AdminSolicitudes() {
  const navigate = useNavigate();
  const { staff, logout } = useStaffSesion();
  const isDesktop = useIsDesktop();
  const [solicitudes, setSolicitudes] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [seleccionada, setSeleccionada] = useState(null);
  const [filtro, setFiltro] = useState("pendiente");

  const cargar = useCallback(() => {
    setCargando(true);
    api.solicitudes(filtro, staff.token)
      .then(setSolicitudes)
      .catch(() => setSolicitudes([]))
      .finally(() => setCargando(false));
  }, [filtro, staff.token]);

  useEffect(() => { cargar(); setSeleccionada(null); }, [cargar]);

  function salir() {
    logout();
    navigate("/acceso");
  }

  const [conteos, setConteos] = useState({});
  useEffect(() => {
    let cancel = false;
    ["pendiente", "corregir", "aprobada", "rechazada"].forEach((estado) => {
      api.solicitudes(estado, staff.token)
        .then((lista) => { if (!cancel) setConteos((c) => ({ ...c, [estado]: lista.length })); })
        .catch(() => {});
    });
    return () => { cancel = true; };
  }, [staff.token, solicitudes]);
  const solicitudActual = solicitudes.find((s) => s.folio === seleccionada?.folio) || seleccionada;

  return (
    <StaffLayout
        title="Solicitudes"
        variant="desarrollo"
        userLabel={staff?.nombre}
        onLogout={() => { logout(); navigate("/acceso"); }}
        maxWidth={1200}>

      <PanelEstado token={staff.token} />

      {isDesktop ? (
        <div className="split-layout" style={{ padding: 20 }}>
          <div className="split-left">
            <ListaSolicitudes filtro={filtro} setFiltro={setFiltro} conteos={conteos} filtradas={solicitudes} cargando={cargando} seleccionada={solicitudActual} onRutas={() => navigate("/admin/rutas")} onSelect={async (s) => {
            setSeleccionada(s);
            try {
              const det = await api.solicitudDetalle(s.folio, staff.token);
              setSeleccionada(det);
            } catch (_) {}
          }} />
          </div>
          <div className="split-right">
            <div style={{ background: "#fff", border: `1px solid ${C.paperDim}`, borderRadius: 14, minHeight: 300 }}>
              {solicitudActual ? (
                <DetalleSolicitud solicitud={solicitudActual} token={staff.token} onActualizado={cargar} />
              ) : (
                <div style={{ padding: 40, textAlign: "center", color: "#8993A1" }}>
                  <Inbox size={30} style={{ marginBottom: 10, opacity: 0.5 }} />
                  <div style={{ fontSize: 12.5 }}>Selecciona una solicitud de la lista para ver el detalle.</div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : seleccionada ? (
        <DetalleSolicitud solicitud={solicitudActual} token={staff.token} onBack={() => setSeleccionada(null)} onActualizado={cargar} />
      ) : (
        <div style={{ padding: 16 }}>
          <ListaSolicitudes filtro={filtro} setFiltro={setFiltro} conteos={conteos} filtradas={solicitudes} cargando={cargando} seleccionada={null} onRutas={() => navigate("/admin/rutas")} onSelect={async (s) => {
            setSeleccionada(s);
            try {
              const det = await api.solicitudDetalle(s.folio, staff.token);
              setSeleccionada(det);
            } catch (_) {}
          }} />
        </div>
      )}
    </StaffLayout>
  );
}

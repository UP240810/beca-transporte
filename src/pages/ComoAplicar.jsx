import React from "react";
import { Link } from "react-router-dom";
import { FileText, ClipboardCheck, Mail, Wallet, QrCode, Smartphone, ChevronRight, HelpCircle, PlayCircle } from "lucide-react";
import { C } from "../theme";
import { GovHeader, GovFooter, A11yWidget, Btn } from "../components/GovShell";
import { abrirVideoInstalar } from "../components/VideoInstalar";

const PASOS = [
  { icon: FileText, t: "Llena tu solicitud", d: "Captura tus datos, tu escuela, de dónde a dónde viajas y el estudio socioeconómico. Adjunta tus documentos en PDF." },
  { icon: ClipboardCheck, t: "Revisión municipal", d: "Desarrollo Social revisa tu solicitud y te asigna la ruta y el precio del boleto. Si falta algo, te pedirán una corrección." },
  { icon: Mail, t: "Recibe tu acceso", d: "Te llega un correo con tu usuario y contraseña. Revisa también la carpeta de spam. Si no te llega, acude a la ventanilla." },
  { icon: Wallet, t: "Recarga en ventanilla", d: "Paga en efectivo en la Presidencia Municipal. Tú pagas el 40% del boleto y la recarga se acredita al momento." },
  { icon: QrCode, t: "Viaja con tu pase QR", d: "Abre tu pase en el celular y muéstralo al chofer. Cada código sirve para un solo viaje y se renueva solo." },
];

const DOCUMENTOS = [
  "Acta de nacimiento (PDF)",
  "CURP (PDF)",
  "Credencial del papá o del solicitante, si eres mayor de edad (PDF)",
  "Constancia de estudios (PDF)",
  "Comprobante de domicilio (PDF)",
  "Foto del estudiante (opcional)",
];

const DATOS = [
  "Nombre completo, celular y un correo que sí revises (ahí llegan tu usuario y contraseña)",
  "Escuela, carrera o especialidad, grado y matrícula",
  "Domicilio y colonia o localidad",
  "Trayecto: de dónde a dónde viajas",
  "Estudio socioeconómico (vivienda, familiares, ingresos y egresos)",
];

function Bloque({ titulo, children }) {
  return (
    <section style={{ marginBottom: 36 }}>
      <h2 style={{ fontSize: "clamp(22px, 3.4vw, 28px)", fontWeight: 800, color: C.navy, margin: "0 0 14px", letterSpacing: "-0.02em" }}>{titulo}</h2>
      {children}
    </section>
  );
}

function Lista({ items }) {
  return (
    <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 10 }}>
      {items.map((x) => (
        <li key={x} style={{ display: "flex", gap: 12, fontSize: 17, lineHeight: 1.5, color: C.ink }}>
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: C.gold, marginTop: 10, flexShrink: 0 }} />
          {x}
        </li>
      ))}
    </ul>
  );
}

export default function ComoAplicar() {
  return (
    <div className="page-shell" style={{ background: "#fff", fontFamily: "var(--font-sans)", color: C.ink }}>
      <GovHeader compact />
      <main className="page-body" style={{ maxWidth: 880, margin: "0 auto", padding: "clamp(24px, 5vw, 48px) clamp(16px, 4vw, 24px) 48px" }}>
        <h1 style={{ fontSize: "clamp(30px, 5vw, 42px)", fontWeight: 800, color: C.navy, margin: "0 0 10px", letterSpacing: "-0.03em", lineHeight: 1.1 }}>
          Cómo aplicar a la beca de transporte
        </h1>
        <p style={{ fontSize: 18, color: "#5b6675", margin: "0 0 28px", lineHeight: 1.5 }}>
          Es para estudiantes de Calvillo. Todo el trámite es en línea; solo la recarga se paga en ventanilla.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 40 }}>
          <Link to="/solicitud" style={{ textDecoration: "none" }}><Btn>Llenar mi solicitud <ChevronRight size={18} style={{ verticalAlign: "middle" }} /></Btn></Link>
          <Link to="/ayuda" style={{ textDecoration: "none" }}><Btn variant="ghost"><HelpCircle size={18} style={{ verticalAlign: "middle", marginRight: 6 }} />Preguntas frecuentes</Btn></Link>
        </div>

        <Bloque titulo="Los pasos">
          <div style={{ display: "grid", gap: 14 }}>
            {PASOS.map(({ icon: Icon, t, d }, i) => (
              <div key={t} style={{ display: "flex", gap: 16, background: C.paper, borderRadius: 14, padding: "18px 20px", border: `1px solid ${C.paperDim}` }}>
                <div style={{ width: 46, height: 46, borderRadius: 12, background: `${C.busBlue}18`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <Icon size={22} color={C.busBlue} />
                </div>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 750, color: C.navy }}>{i + 1}. {t}</div>
                  <div style={{ fontSize: 16, color: "#5b6675", lineHeight: 1.5, marginTop: 4 }}>{d}</div>
                </div>
              </div>
            ))}
          </div>
        </Bloque>

        <Bloque titulo="Ten a la mano">
          <h3 style={{ fontSize: 18, color: C.navy, margin: "0 0 10px" }}>Tus datos</h3>
          <Lista items={DATOS} />
          <h3 style={{ fontSize: 18, color: C.navy, margin: "22px 0 10px" }}>Tus documentos</h3>
          <Lista items={DOCUMENTOS} />
          <p style={{ fontSize: 15.5, color: "#6b7785", marginTop: 14 }}>
            Los PDF deben estar legibles. Si algo no se lee bien, Desarrollo Social te pedirá corregirlo.
          </p>
        </Bloque>

        <Bloque titulo="Instala la app en tu celular">
          <div style={{ display: "flex", gap: 16, background: `${C.gold}22`, border: `1px solid ${C.gold}`, borderRadius: 14, padding: "18px 20px" }}>
            <Smartphone size={28} color={C.navy} style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ fontSize: 16.5, lineHeight: 1.6 }}>
              <strong>No se descarga de Play Store ni App Store.</strong> Abre el sitio en Chrome, toca el menú <strong>⋮</strong> y elige{" "}
              <strong>Instalar aplicación</strong> (o <strong>Añadir a la pantalla de inicio</strong>). En iPhone: Safari → Compartir →{" "}
              <strong>Añadir a pantalla de inicio</strong>. Así tienes tu pase con QR, tu saldo y tu historial como una app.
            </div>
          </div>
          <div style={{ marginTop: 14 }}>
            <Btn variant="gold" onClick={abrirVideoInstalar}><PlayCircle size={18} style={{ verticalAlign: "middle", marginRight: 6 }} />Ver el video de cómo instalarla</Btn>
          </div>
        </Bloque>

        <Bloque titulo="¿Dudas?">
          <p style={{ fontSize: 17, lineHeight: 1.6, margin: 0 }}>
            Revisa las <Link to="/ayuda" style={{ color: C.busBlue, fontWeight: 600 }}>preguntas frecuentes</Link>, o acude a Recaudación de la
            Propiedad Raíz, en la Presidencia Municipal (lun–vie 9:00–15:00).
          </p>
        </Bloque>
      </main>
      <GovFooter />
      <A11yWidget />
    </div>
  );
}

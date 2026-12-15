const { RESEND_API_KEY, EMAIL_FROM } = require("./config");

/**
 * Envío de correos. Orden de prioridad:
 *   1. Brevo  (BREVO_API_KEY)   — API por HTTPS. Funciona en Railway Hobby y basta con verificar
 *                                 UN correo remitente en Brevo (no hace falta dominio propio).
 *   2. Resend (RESEND_API_KEY)  — API por HTTPS. Para mandar a cualquier destinatario hay que
 *                                 verificar un dominio propio; con onboarding@resend.dev solo
 *                                 llega a la cuenta dueña de Resend.
 *   3. SMTP   (SMTP_HOST/USER/PASS) — OJO: Railway bloquea SMTP en los planes Free/Trial/Hobby.
 *   4. Simulado — no hay nada configurado: NO se envía nada (solo se imprime en la consola).
 *
 * Además se guarda el último resultado para que el personal vea en la app si el correo funciona.
 */

const TIMEOUT_MS = Number(process.env.EMAIL_TIMEOUT_MS) || 15000;

const estado = {
  ultimoEnvio: null, // { ok, via, para, error?, fecha }
};

function remitente() {
  const raw = process.env.BREVO_FROM || process.env.SMTP_FROM || EMAIL_FROM || "";
  const m = /^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/.exec(raw);
  if (m) return { name: m[1].replace(/^"|"$/g, "") || "Beca de Transporte Calvillo", email: m[2] };
  return { name: "Beca de Transporte Calvillo", email: raw.trim() };
}

function proveedor() {
  if (process.env.BREVO_API_KEY) return "brevo";
  if (RESEND_API_KEY) return "resend";
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) return "smtp";
  return "ninguno";
}

function conTiempoLimite(promesa, via) {
  let t;
  const limite = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Error(`${via}: el proveedor de correo no respondió en ${Math.round(TIMEOUT_MS / 1000)} s.`)), TIMEOUT_MS);
  });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(t));
}

let resend; // se crea al primer uso
function getResend() {
  if (resend === undefined) {
    const { Resend } = require("resend");
    resend = new Resend(RESEND_API_KEY);
  }
  return resend;
}

let smtp; // undefined = aún no se crea
function getSmtp() {
  if (smtp !== undefined) return smtp;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  const nodemailer = require("nodemailer");
  const port = Number(SMTP_PORT || 465);
  smtp = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    // Sin esto, un puerto bloqueado deja la aprobación "pensando" ~2 minutos
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  });
  return smtp;
}

async function enviarBrevo({ to, subject, html, text }) {
  const from = remitente();
  if (!from.email) throw new Error("Brevo: falta BREVO_FROM (o EMAIL_FROM) con el correo remitente verificado.");
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: from, to: [{ email: to }], subject, htmlContent: html, textContent: text }),
  });
  const cuerpo = await r.text();
  if (!r.ok) {
    let msg = cuerpo;
    try { msg = JSON.parse(cuerpo).message || cuerpo; } catch { /* texto */ }
    throw new Error(`Brevo rechazó el correo para ${to} (HTTP ${r.status}): ${msg}`);
  }
  let id = null;
  try { id = JSON.parse(cuerpo).messageId || null; } catch { /* sin id */ }
  return id;
}

/**
 * Devuelve { simulado, via, id? }.
 * - simulado: true  → NO se mandó nada (no hay proveedor configurado); quien llame
 *                      debe tratarlo como "no enviado".
 * - Si el proveedor falla, lanza un Error con el motivo real.
 */
async function enviarCorreo({ to, subject, html, text }) {
  const textoPlano = text || html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
  const via = proveedor();
  const registrar = (ok, extra = {}) => { estado.ultimoEnvio = { ok, via, para: to, fecha: new Date().toISOString(), ...extra }; };

  try {
    if (via === "brevo") {
      const id = await conTiempoLimite(enviarBrevo({ to, subject, html, text: textoPlano }), "Brevo");
      registrar(true);
      return { simulado: false, via, id };
    }
    if (via === "resend") {
      const { data, error } = await conTiempoLimite(getResend().emails.send({ from: EMAIL_FROM, to, subject, html, text: textoPlano }), "Resend");
      if (error) throw new Error(`Resend rechazó el correo para ${to}: ${error.message || JSON.stringify(error)}`);
      registrar(true);
      return { simulado: false, via, id: data?.id };
    }
    if (via === "smtp") {
      const from = process.env.SMTP_FROM || process.env.SMTP_USER;
      const info = await conTiempoLimite(getSmtp().sendMail({ from, to, subject, html, text: textoPlano }), "SMTP");
      registrar(true);
      return { simulado: false, via, id: info.messageId };
    }
  } catch (err) {
    registrar(false, { error: err.message });
    throw err;
  }

  // Sin proveedor configurado: solo se imprime en la consola del servidor.
  registrar(false, { error: "No hay proveedor de correo configurado (BREVO_API_KEY, RESEND_API_KEY o SMTP)." });
  console.warn("\n📧 [correo SIMULADO — no hay BREVO_API_KEY, RESEND_API_KEY ni SMTP configurados, NO se envió nada]");
  console.log(`   Para: ${to}`);
  console.log(`   Asunto: ${subject}`);
  console.log(`   ${textoPlano.slice(0, 300)}${textoPlano.length > 300 ? "…" : ""}`);
  console.log("");
  return { simulado: true, via: "ninguno" };
}

/** Diagnóstico para la app (sin secretos). */
function estadoCorreo() {
  const via = proveedor();
  const from = via === "resend" ? EMAIL_FROM : via === "smtp" ? (process.env.SMTP_FROM || process.env.SMTP_USER) : remitente().email;
  const avisos = [];
  if (via === "ninguno") avisos.push("No hay proveedor de correo configurado: los estudiantes NO reciben su usuario y contraseña. Configura BREVO_API_KEY y BREVO_FROM en Railway.");
  if (via === "resend" && /resend\.dev/i.test(String(EMAIL_FROM))) avisos.push("Resend con el remitente de prueba (resend.dev) solo entrega a la cuenta dueña de Resend. Verifica un dominio o usa Brevo.");
  if (via === "smtp") avisos.push("Railway bloquea SMTP en los planes Free/Trial/Hobby. Si los correos no llegan, usa Brevo (API por HTTPS).");
  return { proveedor: via, configurado: via !== "ninguno", remitente: from || null, avisos, ultimoEnvio: estado.ultimoEnvio };
}

function describirProveedor() {
  const e = estadoCorreo();
  return e.configurado ? `${e.proveedor} (remitente: ${e.remitente || "sin definir"})` : "NINGUNO — los correos no se envían";
}

module.exports = { enviarCorreo, estadoCorreo, describirProveedor };

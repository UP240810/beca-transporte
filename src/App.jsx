import React from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import ErrorBoundary from "./components/ErrorBoundary";
import { SesionProvider } from "./context/SesionContext";
import { StaffSesionProvider } from "./context/StaffSesionContext";
import ProtectedRoute from "./components/ProtectedRoute";
import ConsentModal from "./components/ConsentModal";
import VideoInstalar from "./components/VideoInstalar";
import BienvenidaVideo from "./components/BienvenidaVideo";
import PageLoader from "./components/PageLoader";

import Landing from "./pages/Landing";
import Acceso from "./pages/Acceso";
import AccesoRedirect from "./components/AccesoRedirect";
import ComoAplicar from "./pages/ComoAplicar";
import MiCuenta from "./pages/MiCuenta";
import { STAFF_BASE, staffSlug } from "./staffPaths";
import Solicitud from "./pages/Solicitud";
import StaffLogin from "./pages/StaffLogin";
import AdminSolicitudes from "./pages/AdminSolicitudes";
import AdminRutas from "./pages/AdminRutas";
import AdminAlumnos from "./pages/AdminAlumnos";
import AdminBugs from "./pages/AdminBugs";
import AlumnoLogin from "./pages/AlumnoLogin";
import AlumnoDashboard from "./pages/AlumnoDashboard";
import Recarga from "./pages/Recarga";
import Camionero from "./pages/Camionero";
import NotFound from "./pages/NotFound";
import BadRequest from "./pages/BadRequest";
import FAQ from "./pages/FAQ";
import Contabilidad from "./pages/Contabilidad";
import Recaudacion from "./pages/Recaudacion";
import Transportistas from "./pages/Transportistas";
import AdminPersonal from "./pages/AdminPersonal";
import RecuperarPassword from "./pages/RecuperarPassword";
import RestablecerPassword from "./pages/RestablecerPassword";
import Terminos from "./pages/Terminos";
import Privacidad from "./pages/Privacidad";
import Cookies from "./pages/Cookies";

export default function App() {
  return (
    <SesionProvider>
      <StaffSesionProvider>
        <BrowserRouter>
          <PageLoader />
          <BienvenidaVideo />
          <ConsentModal />
          <VideoInstalar />
          <ErrorBoundary>
          <Routes>
            {/* ---------- Público: estudiantes y dudas ---------- */}
            <Route path="/" element={<Landing />} />
            <Route path="/solicitud" element={<Solicitud />} />
            <Route path="/como-aplicar" element={<ComoAplicar />} />
            <Route path="/ayuda" element={<FAQ />} />
            <Route path="/faq" element={<FAQ />} />
            <Route path="/alumno/login" element={<AlumnoLogin />} />
            <Route path="/alumno" element={<AlumnoDashboard />} />
            <Route path="/recuperar" element={<RecuperarPassword />} />
            <Route path="/restablecer" element={<RestablecerPassword />} />
            <Route path="/terminos" element={<Terminos />} />
            <Route path="/privacidad" element={<Privacidad />} />
            <Route path="/cookies" element={<Cookies />} />
            <Route path="/400" element={<BadRequest />} />
            {/* /acceso ya no lista logins: lleva al login de estudiantes (o, en un dispositivo del personal, a su login) */}
            <Route path="/acceso" element={<AccesoRedirect />} />

            {/* ---------- Personal municipal: logins SOLO en la ruta secreta ---------- */}
            <Route path={`/${STAFF_BASE}`} element={<Acceso />} />
            {["desarrollo_social", "ventanilla", "recaudacion", "camionero", "admin_transportistas"].map((rol) => (
              <Route key={rol} path={`/${STAFF_BASE}/${staffSlug(rol)}`} element={<StaffLogin rol={rol} />} />
            ))}

            {/* ---------- Pantallas del personal (sin sesión se ven como 404) ---------- */}
            <Route path="/personal" element={<ProtectedRoute roles={["recaudacion", "ventanilla", "camionero", "desarrollo_social", "admin_transportistas"]}><AdminPersonal /></ProtectedRoute>} />
            <Route path="/cuenta" element={<ProtectedRoute roles={["recaudacion", "ventanilla", "camionero", "desarrollo_social", "admin_transportistas"]}><MiCuenta /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute rol="desarrollo_social"><AdminSolicitudes /></ProtectedRoute>} />
            <Route path="/admin/solicitudes" element={<ProtectedRoute rol="desarrollo_social"><AdminSolicitudes /></ProtectedRoute>} />
            <Route path="/admin/rutas" element={<ProtectedRoute roles={["desarrollo_social", "recaudacion"]}><AdminRutas /></ProtectedRoute>} />
            <Route path="/admin/alumnos" element={<ProtectedRoute roles={["desarrollo_social", "recaudacion"]}><AdminAlumnos /></ProtectedRoute>} />
            <Route path="/admin/bugs" element={<ProtectedRoute roles={["desarrollo_social", "recaudacion"]}><AdminBugs /></ProtectedRoute>} />
            <Route path="/recaudacion" element={<ProtectedRoute rol="recaudacion"><Recaudacion /></ProtectedRoute>} />
            <Route path="/contabilidad" element={<ProtectedRoute rol="recaudacion"><Recaudacion /></ProtectedRoute>} />
            <Route path="/transportistas" element={<ProtectedRoute rol="admin_transportistas"><Transportistas /></ProtectedRoute>} />
            <Route path="/recarga" element={<ProtectedRoute rol="ventanilla"><Recarga /></ProtectedRoute>} />
            <Route path="/camionero" element={<ProtectedRoute rol="camionero"><Camionero /></ProtectedRoute>} />

            {/* 404 (también para los antiguos /admin/login, /recarga/login, /camionero/login…) */}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </ErrorBoundary>
        </BrowserRouter>
      </StaffSesionProvider>
    </SesionProvider>
  );
}

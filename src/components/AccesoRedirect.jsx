import React from "react";
import { Navigate } from "react-router-dom";
import { loginPersonalGuardado } from "../staffPaths";

// /acceso ya no lista los logins. Al cerrar sesión, el personal regresa a su login
// (guardado en su dispositivo); cualquier otra persona va al acceso de estudiantes.
export default function AccesoRedirect() {
  return <Navigate to={loginPersonalGuardado() || "/alumno/login"} replace />;
}

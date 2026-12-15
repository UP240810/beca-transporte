import React, { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useStaffSesion } from "../context/StaffSesionContext";
import { loginPersonalGuardado } from "../staffPaths";
import NotFound from "../pages/NotFound";
import TutorialPrimerIngreso from "./TutorialPrimerIngreso";

/**
 * Protege las pantallas del personal.
 * - Con sesión y rol correcto → muestra la pantalla.
 * - Sin sesión en un dispositivo donde ya entró personal → manda a SU login (sesión vencida).
 * - Cualquier otro caso (desconocidos, rol equivocado) → página 404, para no revelar
 *   que esta ruta existe ni dónde está el login.
 */
export default function ProtectedRoute({ rol, roles, children }) {
  const navigate = useNavigate();
  const { staff } = useStaffSesion();
  const lista = roles || (rol ? [rol] : null);
  const autorizado = staff && (!lista || lista.includes(staff.rol));
  const guardado = loginPersonalGuardado();

  useEffect(() => {
    if (!staff && guardado) navigate(guardado, { replace: true });
  }, [staff, guardado, navigate]);

  if (autorizado) return <TutorialPrimerIngreso rol={staff.rol} token={staff.token}>{children}</TutorialPrimerIngreso>;
  return <NotFound />;
}

import { useEffect } from "react";

// Pide a los buscadores no indexar la página (se usa en las pantallas del personal).
export default function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
}

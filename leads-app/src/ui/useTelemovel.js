import { useEffect, useState } from "react";

const Q = "(max-width: 760px)";
export function useTelemovel() {
  const [v, setV] = useState(() => window.matchMedia(Q).matches);
  useEffect(() => {
    const m = window.matchMedia(Q), f = () => setV(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return v;
}

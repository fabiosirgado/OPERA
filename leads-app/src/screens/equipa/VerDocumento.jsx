import { comprovativoUrl } from "../../lib/equipaApi.js";
import { useAction } from "../../ui/feedback.jsx";

// Abre o ficheiro com um link privado que só dura um minuto. A janela abre logo, para o browser não a bloquear.
export function VerDocumento({ doc, texto = "Ver", onAberto }) {
  const [run, busy] = useAction();
  const abrir = async () => {
    const janela = window.open("", "_blank");
    const url = await run(() => comprovativoUrl(doc.path));
    if (!url) { janela?.close(); return; }
    if (janela) { janela.opener = null; janela.location.href = url; } else window.location.href = url;
    onAberto?.();
  };
  return <button type="button" className="link" disabled={busy} onClick={abrir} aria-label={`${texto} ${doc.titulo}`}>{texto}</button>;
}

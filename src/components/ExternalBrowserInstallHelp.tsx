import { useState } from "react";

export function getEmbeddedBrowser() {
  const preview = import.meta.env.DEV && new URLSearchParams(window.location.search).get("previewInApp");
  if (preview === "instagram" || /Instagram/i.test(navigator.userAgent)) return "Instagram";
  if (/FBAN|FBAV/i.test(navigator.userAgent)) return "Facebook";
  return null;
}

export function ExternalBrowserInstallHelp({ ios, titleId, onClose }: { ios: boolean; titleId: string; onClose: () => void }) {
  const [message, setMessage] = useState("");
  const browser = getEmbeddedBrowser() || "Instagram";
  const url = new URL(window.location.href);
  ["previewInApp", "previewInstallAndroid", "previewInstallIos"].forEach((key) => url.searchParams.delete(key));
  url.searchParams.set("installGuide", "1");
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url.href);
      setMessage(`Enlace copiado. Abrí ${ios ? "Safari" : "Chrome"}, pegalo en la barra de direcciones y entrá a la tienda.`);
    } catch {
      setMessage("No pudimos copiarlo. Mantené presionado el enlace de abajo para copiarlo y pegarlo en tu navegador.");
    }
  };

  return <>
    <div className="pwa-guide__head"><img src="/icon-192.png" alt="" width="56" height="56"/><div><h2 id={titleId}>Salí del navegador de {browser}</h2></div><button type="button" onClick={onClose} aria-label="Cerrar guía">×</button></div>
    <p className="pwa-guide__intro">Estás navegando dentro de {browser}. Para instalar JOMA, continuá en el navegador de tu teléfono.</p>
    <ol className="pwa-guide__steps">
      <li><b>1</b><span><strong>Abrí el menú de {browser}</strong><small>Buscá los tres puntos (•••) en la barra de {browser}, fuera de la tienda.</small></span><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></li>
      <li><b>2</b><span><strong>Elegí “Abrir en navegador externo”</strong><small>También puede aparecer como “Abrir en {ios ? "Safari" : "Chrome"}” o “Abrir en el navegador”.</small></span></li>
      <li><b>3</b><span><strong>Volvé a tocar “Instalar JOMA”</strong><small>La tienda se abrirá en el navegador. Ahí vas a encontrar la guía normal para agregar JOMA a tu pantalla de inicio.</small></span></li>
    </ol>
    <div className="pwa-guide__note">¿No aparece la opción? Copiá el enlace y pegalo en {ios ? "Safari" : "Chrome"}.</div>
    <button type="button" className="external-install-copy" onClick={() => void copyLink()}>Copiar enlace de la tienda</button>
    <p className="external-install-link">{url.href}</p>
    {message ? <p className="android-install-message" role="status">{message}</p> : null}
    <button type="button" className="android-install-later" onClick={onClose}>Seguir comprando acá</button>
  </>;
}

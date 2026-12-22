
export function getEmbeddedBrowser() {
  const preview = import.meta.env.DEV && new URLSearchParams(window.location.search).get("previewInApp");
  if (preview === "instagram" || /Instagram/i.test(navigator.userAgent)) return "Instagram";
  if (/FBAN|FBAV/i.test(navigator.userAgent)) return "Facebook";
  return null;
}

export function ExternalBrowserInstallHelp({ ios, titleId, onClose }: { ios: boolean; titleId: string; onClose: () => void }) {
  const browser = getEmbeddedBrowser() || "Instagram";

  return <>
    <div className="pwa-guide__head"><img src="/icon-192.png" alt="" width="56" height="56"/><div><h2 id={titleId}>Salí del navegador de {browser}</h2></div><button type="button" onClick={onClose} aria-label="Cerrar guía">×</button></div>
    <p className="pwa-guide__intro">Estás navegando dentro de {browser}. Para instalar JOMA, continuá en el navegador de tu teléfono.</p>
    <ol className="pwa-guide__steps">
      <li><b>1</b><span><strong>Abrí el menú de {browser}</strong><small>Buscá los tres puntos (•••) en la barra de {browser}, fuera de la tienda.</small></span><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></li>
      <li><b>2</b><span><strong>Elegí “Abrir en navegador externo”</strong><small>También puede aparecer como “Abrir en {ios ? "Safari" : "Chrome"}” o “Abrir en el navegador”.</small></span></li>
      <li><b>3</b><span><strong>Volvé a tocar “Instalar JOMA”</strong><small>La tienda se abrirá en el navegador. Ahí vas a encontrar la guía normal para agregar JOMA a tu pantalla de inicio.</small></span></li>
    </ol>
    <button type="button" className="pwa-guide__understood" onClick={onClose}>Entendido</button>
  </>;
}

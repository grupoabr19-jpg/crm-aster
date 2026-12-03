import { useMemo, type Ref } from "react";
import template from "../radar-reference/index.html?raw";
import app from "../radar-reference/app.js?raw";
import enhancements from "../radar-reference/route-enhancements.js?raw";
import styles from "../radar-reference/styles.css?raw";
import marketStyles from "../radar-reference/market-features.css?raw";
import logo from "../../public/branding/logo-laranja.png?url";

const leaflet = "https://unpkg.com/leaflet@1.9.4/dist/";
const radarApp = app
  .replace("from 'leaflet'", `from '${leaflet}leaflet-src.esm.js'`)
  .replace(/^import .*maplibre.*\r?\n/m, "")
  .replace(/    const baseLayer =?[^\n]*\n    baseLayer[^\n]*\n|    const baseLayer=.+\n    baseLayer.+\n/, `    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);\n`)
  .replace("fetch(url,options)", "fetch(url.replace(/^\\/api\\//, '/api/radar/'),options)")
  .replaceAll("window.location.replace('/login.html')", "window.parent.location.reload()")
  .replace("Bom dia, Thiago.", "Visão geral")
  .replace("state.view=view;", "state.view=view;window.parent.postMessage({type:'crm-radar-view',view},window.parent.location.origin);")
  .replaceAll("Google Sheets → Neon", "CRM Aster")
  .replaceAll("Territórios da aba Varejo", "Territórios comerciais")
  .replaceAll("clientes cadastrados no ERP", "clientes cadastrados no CRM")
  .replace(/`<button class="secondary-button" data-action="sync-sheet">Sincronizar planilha<\/button>/, "`");

const markup = template
  .replace(/<link rel="stylesheet" href="\/vendor\/leaflet\/leaflet.css">/, `<link rel="stylesheet" href="${leaflet}leaflet.css">`)
  .replace(/<link rel="stylesheet" href="(?:\/vendor\/maplibre\/[^"]+|styles.css|market-features.css[^"]*)">/g, "")
  .replace("assets/logo-grupo-abr-branca.svg", logo)
  .replace(/<script type="importmap">[\s\S]*?<\/script>/, "")
  .replace(/<script type="module" src="[^"]+"><\/script>/g, "")
  .replace("</head>", () => `<style>${styles}\n${marketStyles}\n.app-shell{display:block}.app-shell>.sidebar,.app-shell .mobile-menu{display:none}</style></head>`);

export default function RadarComercial({ frameRef, onLoad }: {
  frameRef: Ref<HTMLIFrameElement>;
  onLoad: () => void;
}) {
  const document = useMemo(() => {
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
    return markup
      .replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="script-src 'nonce-${nonce}' https://unpkg.com; object-src 'none'; base-uri 'none'">`)
      .replace("</body>", () => `<script type="module" nonce="${nonce}">${radarApp}</script><script type="module" nonce="${nonce}">${enhancements}</script></body>`);
  }, []);
  return <iframe
    ref={frameRef}
    onLoad={onLoad}
    title="Radar Comercial"
    allow="geolocation"
    srcDoc={document}
    className="crm-radar-frame"
  />;
}

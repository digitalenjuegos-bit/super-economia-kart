/* Entrada del docente con Google, para cuando las reglas de Firebase estén cerradas. Mismo archivo en la base y en el kart.
   - Con las reglas abiertas no cambia nada: se entra con la clave, como siempre.
   - Con las reglas cerradas, puerta() cambia la casilla de clave por ENTRAR CON GOOGLE. Quién es docente lo decide la regla
     de Firebase, no esta página. Los datos de abajo son públicos por diseño (identifican el proyecto, no dan permiso).
   - Los estudiantes nunca cargan esto: solo las páginas del docente llaman a puerta(). La sesión dura lo que la pestaña. */
import { FIREBASE_DB_URL, FIREBASE_ROOT } from './config.js';
const PROYECTO = { apiKey: 'AIzaSyD-iRwZ9AUya0F7tkU4uQUWE7eJbgeFZwM', authDomain: 'coevaluacionhistoria.firebaseapp.com', projectId: 'coevaluacionhistoria' }, SDK = 'https://www.gstatic.com/firebasejs/12.6.0/';
const MARCA = 'docente_google';
/* Pruebas en esta computadora (?db=): una cuenta imitada, sin Google */
const LOCAL = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('db');
const lee = k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, pon = (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) {} };
export const hayGoogle = () => !!lee(MARCA);

let firma = false, cargando = null;
function sdk() {
  if (!cargando) cargando = (async () => { const [A, U] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js')]);
    const auth = U.initializeAuth(A.initializeApp(PROYECTO), { persistence: U.browserSessionPersistence, popupRedirectResolver: U.browserPopupRedirectResolver }); await auth.authStateReady(); return { U, auth }; })().catch(e => { cargando = null; throw e; });
  return cargando;
}
/* Se pide en cada consulta: el permiso de Google vence en una hora y así se renueva solo a mitad de clase */
async function permisoGoogle() { if (LOCAL) return lee('prueba_cuenta'); const { auth } = await sdk(); return auth.currentUser ? auth.currentUser.getIdToken() : null; }
/* Añade la identidad del docente a una dirección de Firebase; en las páginas del estudiante la devuelve igual */
export async function firmar(url) { if (!firma) return url; const t = await permisoGoogle(); return t ? url + (url.includes('?') ? '&' : '?') + 'auth=' + encodeURIComponent(t) : url; }
/* Error de Firebase con .negado cuando falta permiso: no es lo mismo que quedarse sin internet */
export function errorDe(r, detalle) { const e = new Error('HTTP ' + r.status + (detalle ? ' · ' + detalle : '')); e.negado = r.status === 401 || r.status === 403; return e; }

/* true = tiene permiso · false = las reglas lo niegan · null = no se pudo saber */
async function probar() { try { const r = await fetch(await firmar(FIREBASE_DB_URL.replace(/\/+$/, '') + '/' + FIREBASE_ROOT + '/docente/acceso.json'), { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined }); return r.ok ? true : r.status === 401 || r.status === 403 ? false : null; } catch (e) { return null; } }
export async function salirGoogle() { const habia = hayGoogle(); pon(MARCA, null); pon('prueba_cuenta', null); firma = false; if (habia && !LOCAL) try { const { U, auth } = await sdk(); await U.signOut(auth); } catch (e) {} }

/* caja: donde está la casilla de clave · conClave: la entrada de siempre · entrar: abre la página */
export async function puerta({ caja, conClave, entrar }) {
  /* docente.html?google=1: comprobar que Google funciona ANTES de cerrar las reglas. Solo informa; no deja entrar */
  const ensayo = new URLSearchParams(location.search).get('google') === '1';
  if (!ensayo && hayGoogle()) { firma = true; if (await probar() !== false) return entrar(); await salirGoogle(); }
  if (!ensayo && await probar() !== false) return conClave();
  [...caja.children].forEach(x => { x.hidden = true; x.style.display = 'none'; }); caja.hidden = false;
  const d = document.createElement('div'); d.className = 'acceso-google'; d.style.cssText = 'display:grid;gap:12px;justify-items:center;text-align:center';
  d.innerHTML = '<p style="margin:0">' + (ensayo ? 'Prueba de la entrada con Google.' : 'Las notas están protegidas. Entra con tu cuenta de docente.') + '</p><button type="button" id="btnGoogle" style="font:700 15px system-ui,sans-serif;padding:12px 20px;border:1px solid #747775;border-radius:8px;background:#fff;color:#1f1f1f;cursor:pointer">Entrar con Google</button><p id="googleMsg" role="alert" style="margin:0;color:#b3261e;background:#fff;border-radius:6px;padding:0 6px"></p>';
  caja.append(d); const b = d.querySelector('button'), m = d.querySelector('#googleMsg'); if (!LOCAL) sdk().catch(() => {});   /* se carga antes del clic: si no, el navegador bloquea la ventana */
  b.addEventListener('click', async () => {
    b.disabled = true; m.textContent = ''; let correo = '';
    try {
      if (LOCAL) { correo = window.__cuenta || ''; pon('prueba_cuenta', correo); }
      else { const { U, auth } = await sdk(), p = new U.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); correo = (await U.signInWithPopup(auth, p)).user.email || ''; }
      if (ensayo) { if (!LOCAL) { const { U, auth } = await sdk(); await U.signOut(auth); } m.style.color = '#146c2e'; m.textContent = '✔ Funciona. Google respondió con la cuenta ' + correo + '.'; b.disabled = false; return; }
      firma = true; pon(MARCA, '1'); const v = await probar();
      if (v) { d.remove(); caja.hidden = true; return entrar(); }
      await salirGoogle(); m.textContent = v === false ? 'La cuenta ' + correo + ' no es la del docente. Elige la otra cuenta.' : 'No se pudo comprobar la cuenta. Revisa el internet.';
    } catch (e) {
      const c = String(e && e.code); m.textContent = /popup-closed|cancelled/.test(c) ? 'Se cerró la ventana de Google. Inténtalo otra vez.' : /popup-blocked/.test(c) ? 'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes de esta página.' : /unauthorized-domain/.test(c) ? 'Falta autorizar esta dirección en Firebase (paso 2 de la guía).' : /operation-not-allowed|configuration-not-found/.test(c) ? 'Falta activar Google en Firebase (paso 1 de la guía).' : 'No se pudo entrar con Google (' + (c !== 'undefined' ? c : e.message) + ').';
    }
    b.disabled = false;
  });
}

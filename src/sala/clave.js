/* Clave del docente: se compara la huella SHA-256 (la del servidor si el docente la
   cambió; si no, la de config.js). La clave escrita vive solo en esta pestaña. */
import { TEACHER_KEY_HASH, SESSION_KEY } from './config.js';
import * as Store from './store.js';
import { hayGoogle } from './acceso.js';

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export async function currentHash() {
  try { return (await Promise.race([Store.getTeacherHash(), new Promise(r => setTimeout(() => r(null), 5000))])) || TEACHER_KEY_HASH; }
  catch (e) { return TEACHER_KEY_HASH; }
}
export async function keyOk(key) { return !!key && (await sha256(key)) === await currentHash(); }
export function sessionKey() { try { return sessionStorage.getItem(SESSION_KEY); } catch (e) { return null; } }
export function setSessionKey(k) { try { k ? sessionStorage.setItem(SESSION_KEY, k) : sessionStorage.removeItem(SESSION_KEY); } catch (e) {} }
export async function sessionOk() { if (hayGoogle()) return true; const k = sessionKey(); return k ? keyOk(k) : false; }

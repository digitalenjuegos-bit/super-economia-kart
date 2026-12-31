/* Lo que la sala necesita del servidor: datos en juegos/super-economia-kart/sala (como los demás juegos) y lo propio del kart */
import { FIREBASE_DB_URL, FIREBASE_ROOT, EXAM_ID } from '../config.js';
import * as K from '../ui/store.js';
import { firmar, errorDe } from '../acceso.js';
import { JUEGO } from './config.js';
export const { studentKey, getEstado, activarJuego, cambiarSorteo, estaActivo, getActiveCourse, saveActiveCourse, getTeacherHash, getPistasLibres } = K;

const S = FIREBASE_DB_URL.replace(/\/+$/, '') + '/' + FIREBASE_ROOT + '/juegos/' + JUEGO.id + '/sala';
async function fb(ruta, method = 'GET', v) {
  const r = await fetch(await firmar(S + ruta + '.json' + (method === 'PUT' ? '?print=silent' : '')), { method, cache: 'no-store', headers: v !== undefined ? { 'Content-Type': 'application/json' } : undefined, body: v !== undefined ? JSON.stringify(v) : undefined });
  if (!r.ok) throw errorDe(r);
  return r.status === 204 ? null : r.json();
}
/* La sala que ya pide cada equipo trae también a quién mira la cámara del docente (viva/mira): no cuesta una consulta más */
let alMira = null; export const alMirar = f => { alMira = f; };
export const getSala = async () => { const v = await fb('/viva'); if (alMira) try { alMira(v && v.id ? v.mira || '' : ''); } catch (e) { /* solo adorno */ } return v; };
export const saveVista = v => fb('/vista', 'PUT', v);
export const getVista = () => fb('/vista');
/* TODOS: una imagen chica por jugador (en-vivo-todos.js) */
export const saveVistas = (jid, txt) => fb('/vistas/' + jid, 'PUT', txt);
export const borrarVistas = () => fb('/vistas', 'DELETE');
export function oirVistas(f) { const e = new EventSource(S + '/vistas.json'); e.addEventListener('put', m => { try { const d = JSON.parse(m.data), k = d.path.split('/').filter(Boolean); if (k.length === 1) f(k[0], d.data); else if (!k.length && d.data) for (const j in d.data) f(j, d.data[j]); } catch (err) {} }); return () => e.close(); }
export const getSalaId = () => fb('/viva/id');
export const getSalaQuien = () => fb('/quien');
export const abrirSala = viva => fb('', 'PUT', { viva });
export const cerrarSala = cierre => cierre ? fb('', 'PUT', { cierre }) : fb('', 'DELETE');
export const getSalaCierre = () => fb('/cierre');
export const borrarSalaCierre = () => fb('/cierre', 'DELETE');
export const saveSalaCampo = (campo, v) => fb('/viva/' + campo, 'PUT', v);
export const saveSalaPos = (jid, txt) => fb('/viva/p/' + jid, 'PUT', txt);
export const saveSalaQuien = (jid, txt) => fb('/quien/' + jid, 'PUT', txt);
export async function horaServidor() {
  const r = await fetch(await firmar(S.replace(/sala$/, 'hora') + '.json'), { method: 'PUT', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: '{".sv":"timestamp"}' });
  if (!r.ok) throw new Error('HTTP ' + r.status); return r.json();
}
export const deleteSalaJugador = async jid => { await fb('/viva/p/' + jid, 'DELETE'); await fb('/quien/' + jid, 'DELETE'); };

/* El banco original del kart también se puede jugar en sala */
export const getActive = async () => (await K.getActive()) || 'original';
export const saveActive = c => K.saveActive(c && c !== 'original' ? c : null);
export const listBanks = async () => (await K.listBanks()).concat({ code: 'original', level: '1BGU', title: 'Banco original del kart' });
export const getSettings = id => K.getSettings(id === 'ada-original' ? EXAM_ID : String(id).replace(/^ada-/, 'kart-'));

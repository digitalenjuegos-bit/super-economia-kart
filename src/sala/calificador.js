/* Conecta la sala con las notas del kart (la sala es común a todos los juegos; esto es solo del kart) */
import { crearCalificador } from '../cierre.js';
import { idJugador } from './sala.js';
import { listBanks } from './store.js';
import { getActivePeriod, getPeriod } from '../ui/store.js';
export function calificadorKart() {
  const titulos = new Map(); let periodo = '';
  const c = crearCalificador({ idJugador, nombreAda: a => titulos.get(a) || '' });
  return {
    async listar(s) { if (!titulos.size) { (await listBanks().catch(() => [])).forEach(b => titulos.set(b.code, b.title)); try { const k = await getActivePeriod(), p = k && await getPeriod(k); periodo = (p && p.label) || ''; } catch (e) {} } return c.listar(s); },
    registrar: (ada, x) => c.registrar(ada, x, periodo)
  };
}

/* Superpoderes del estudiante (solo el jugador): cada cierto tiempo, al azar, aparece un recuadro
   transparente con 3 poderes. El estudiante elige uno y cae sobre el rival más cercano.
   Nombres propios con temática económica; los rivales no los usan. */
export const POWERS = [
  { id: 'arancel',  name: 'ARANCEL',          icon: '🧱', desc: 'Frena a la mitad al rival durante 3 s' },
  { id: 'congelar', name: 'CONGELAR PRECIOS', icon: '❄️', desc: 'Lo deja inmóvil 2 s' },
  { id: 'impuesto', name: 'IMPUESTO',         icon: '💰', desc: 'Le cobras 3 monedas y son tuyas' },
  { id: 'burbuja',  name: 'BURBUJA',          icon: '🫧', desc: 'Su burbuja estalla y da un trompo' },
];
export const POWER_FIRST = [12, 20];   // s de carrera hasta la primera oferta
export const POWER_EVERY = [22, 38];   // s entre una oferta y la siguiente
export const POWER_TTL = 7;            // s para elegir antes de que el recuadro desaparezca
export const POWER_RANGE = Infinity;   // siempre el rival más próximo, esté donde esté

const rnd = (a, b) => a + Math.random() * (b - a);
export function nextPowerDelay(first) { return first ? rnd(...POWER_FIRST) : rnd(...POWER_EVERY); }
export function pickPowers(n = 3) {
  const a = POWERS.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}

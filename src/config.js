/* Configuración común (valores fijados en SPEC.md) */

/* Servidor donde se guardan notas, bancos y ajustes: 'firebase' o 'supabase'. */
export const BACKEND = 'firebase';
/* ?db=<url> solo se acepta en localhost, para pruebas con qa/fake-firebase.py */
const QA_DB = (typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) ? new URLSearchParams(location.search).get('db') : null;
export const FIREBASE_DB_URL = QA_DB || 'https://coevaluacionhistoria-default-rtdb.firebaseio.com';
export const FIREBASE_ROOT = 'kart_economia';
export const EXAM_ID = 'mario-bros-3d-economia-1bgu';
export const SUPABASE_URL = 'https://iitjrrnndfxqjzkggtog.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_90BfL8Ncg9WyceCdTE5Wzg_9kj14ubv';
/* Clave del panel docente: solo se guarda su huella SHA-256 (no la clave). Si el docente la cambia
   desde el panel, la nueva huella queda en el servidor y reemplaza a esta. */
export const TEACHER_KEY_HASH = '7e1d67c1260f8592ee80e0eac8535a2b2aee7c80a92f9be791b7d4acbda7b699';
export const LS_KEY = 'super_economia_bros_3d_v1';

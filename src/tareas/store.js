/* El banco original del kart no está en el servidor: aquí se ofrece como un banco más */
import * as K from '../ui/store.js';
import { EXAM_ID } from '../config.js';
import { QUESTION_BANK } from '../bank.js';
export const { studentKey, saveSettings, crearTarea, getTareaBanco, saveTareaCampo, quienes, listResults, listAvances, deleteResults, saveResult, reiniciarIntento, listCodigos, saveCodigo } = K;
export const ORIGINAL = { code: 'original', level: '1BGU', title: 'Introducción a la Economía (tema original)', questions: QUESTION_BANK.worlds.flatMap(w => w.questions) };
ORIGINAL.total = ORIGINAL.questions.length;
export const getBank = async c => c === 'original' ? ORIGINAL : K.getBank(c);
export const getSettings = id => K.getSettings(id === 'kart-original' ? EXAM_ID : id);

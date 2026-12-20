export async function loadNomina() { const m = await import('../rosterLive.js'); return { roster: m.ROSTER }; }

/* Aparte de ../exam.js, que al importarse carga la evaluación del estudiante */
export function gameBaseUrl() { return location.origin + location.pathname.replace(/[^/]*\.html$/, ''); }

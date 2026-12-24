// El dibujo de «Ruta»: coloca las paradas en un camino que baja de la montaña al mar y pinta el paisaje. Sin datos propios: todo sale de camino().
// Las medidas son de un lienzo de 360 de ancho; la pantalla lo estira entero.
const ANCHO = 360;
const SVG = 'http://www.w3.org/2000/svg';
const TERRENOS = ['monte', 'bosque', 'prado', 'campo', 'costa'];

function dibujo(etiqueta, atributos, ...hijos) {
  const e = document.createElementNS(SVG, etiqueta);
  for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v);
  e.append(...hijos);
  return e;
}
const forma = (clase, d) => dibujo('path', { class: clase, d });

const PIEZAS = {
  pico: () => [forma('roca', 'M0 0L34 -62 68 0Z'), forma('roca-sombra', 'M34 -62L68 0H40L30 -22Z'), forma('nieve', 'M34 -62L46 -40 38 -45 32 -36 25 -43 22 -40Z')],
  pino: () => [forma('tronco', 'M-2 0h4v-8h-4Z'), forma('pino', 'M-13 -6L0 -28 13 -6Z'), forma('pino', 'M-10 -17L0 -38 10 -17Z')],
  arbol: () => [forma('tronco', 'M-2 0h4v-13h-4Z'), forma('copa', 'M0 -34a11 11 0 0 1 9 17a9 9 0 0 1 -18 0a11 11 0 0 1 9 -17Z')],
  casa: () => [forma('pared', 'M-13 0V-15H13V0Z'), forma('tejado', 'M-17 -14L0 -28 17 -14Z'), forma('puerta', 'M-3 0v-9h6v9Z')],
  surcos: () => [forma('cultivo', 'M-34 0L-20 -30H30L40 0Z'), forma('surco', 'M-22 0L-11 -30M-8 0L0 -30M7 0L11 -30M22 0L22 -30')],
  palmera: () => [forma('palo', 'M0 0C2 -12 0 -22 5 -32'), forma('copa', 'M5 -32C-6 -42 -14 -34 -16 -26C-8 -32 0 -32 5 -32C-2 -24 -2 -20 0 -16C6 -20 6 -28 5 -32C12 -22 18 -22 22 -18C22 -30 14 -36 5 -32Z')],
  barco: () => [forma('casco', 'M-18 0H18L12 9H-12Z'), forma('vela', 'M0 -3V-34L17 -3Z'), forma('vela', 'M-3 -3V-26L-14 -3Z')],
  faro: () => [forma('pared', 'M-8 0L-5 -40H5L8 0Z'), forma('tejado', 'M-7 -14L-6 -24H6L7 -14Z'), forma('tejado', 'M-7 -40L0 -52 7 -40Z')],
};
const ADORNOS = { monte: ['pico', 'pino', 'pico'], bosque: ['pino', 'pino', 'arbol'], prado: ['arbol', 'casa', 'arbol'], campo: ['surcos', 'casa', 'surcos'], costa: ['palmera', 'casa', 'palmera'] };
const pieza = (nombre, x, y, escala = 1) => dibujo('g', { transform: `translate(${x} ${y}) scale(${escala})` }, ...PIEZAS[nombre]());

/** Un punto de la curva entre dos paradas; t va de 0 a 1. */
function enCurva(p, q, t) {
  const u = 1 - t, m = (p.y + q.y) / 2;
  return { x: u * u * u * p.x + 3 * u * u * t * p.x + 3 * u * t * t * q.x + t * t * t * q.x, y: u * u * u * p.y + 3 * u * u * t * m + 3 * u * t * t * m + t * t * t * q.y };
}
const curva = (l) => l.slice(1).reduce((d, q, i) => { const p = l[i], m = (p.y + q.y) / 2; return `${d}C${p.x} ${m} ${q.x} ${m} ${q.x} ${q.y}`; }, l.length ? `M${l[0].x} ${l[0].y}` : '');

/**
 * Devuelve { svg, alto, puntos }: el dibujo y dónde ha quedado cada parada, para poner encima sus rótulos.
 * claseDe(tarea) dice cómo se pinta la piedra de una tarea.
 */
export function paisaje(paradas, claseDe) {
  const lados = [92, 262, 104, 270, 84, 250];
  let y = 0;
  const puntos = paradas.map((p, i) => {
    y += i === 0 ? 84 : 92 + Math.min(72, Math.max(0, paradas[i - 1].piedras.length - 2) * 12);   // más tareas, más camino
    return { x: lados[i % lados.length], y, parada: p };
  });
  const fin = { x: 180, y: y + 96 };
  const alto = fin.y + 130;
  const g = dibujo('svg', { viewBox: `0 0 ${ANCHO} ${alto}`, 'aria-hidden': 'true', class: 'paisaje' });

  // Terreno: una franja por fase. La primera es monte y la última, costa.
  const cortes = puntos.filter((p) => p.parada.tipo === 'fase');
  const terreno = (i) => (cortes.length > 1 && i === cortes.length - 1 ? 'costa' : TERRENOS[Math.min(i, TERRENOS.length - 2)]);
  g.append(dibujo('rect', { class: 'suelo monte', x: 0, y: 0, width: ANCHO, height: alto }));
  cortes.forEach((c, i) => {
    if (!i) return;
    const a = c.y - 44;
    g.append(forma('suelo ' + terreno(i), `M0 ${a}C70 ${a - 26} 120 ${a + 18} 190 ${a}S310 ${a - 22} 360 ${a + 6}V${alto}H0Z`));
    if (terreno(i) === 'prado') g.append(forma('rio', `M-10 ${a}C70 ${a - 26} 120 ${a + 18} 190 ${a}S310 ${a - 22} 370 ${a + 8}`));
  });
  const mar = fin.y + 14;
  g.append(forma('arena', `M0 ${mar - 26}C80 ${mar - 44} 150 ${mar - 10} 220 ${mar - 24}S320 ${mar - 40} 360 ${mar - 22}V${alto}H0Z`));
  g.append(forma('mar', `M0 ${mar + 8}C70 ${mar - 12} 140 ${mar + 22} 210 ${mar + 6}S310 ${mar - 6} 360 ${mar + 12}V${alto}H0Z`));
  g.append(forma('ola', `M30 ${mar + 52}q12 -9 24 0t24 0M250 ${mar + 78}q12 -9 24 0t24 0M120 ${mar + 92}q12 -9 24 0t24 0`));

  // Adornos: en el hueco que deja libre cada curva, junto al borde contrario al rótulo.
  let franja = 0;
  puntos.forEach((p, i) => {
    if (p.parada.tipo === 'fase') franja = cortes.indexOf(p);
    const s = puntos[i + 1] || fin;
    const cual = ADORNOS[terreno(franja)][i % 3];
    const izquierda = p.x > 180;   // el rótulo de esta parada está a la izquierda
    const medio = (p.y + s.y) / 2 + 26;
    if (cual === 'pico') g.append(pieza('pico', izquierda ? 292 : 2, medio + 4, .92), pieza('pino', izquierda ? 286 : 80, medio + 8, .7));
    else g.append(pieza(cual, izquierda ? 330 : 30, medio, 1), pieza(cual === 'casa' || cual === 'surcos' ? 'arbol' : cual, izquierda ? 346 : 12, medio + 12, .8));
  });
  g.append(pieza('faro', 318, mar - 14, 1), pieza('barco', 86, mar + 44, 1));

  // El camino: hecho hasta «hoy», de puntos desde ahí.
  const hoy = puntos.findIndex((p) => p.parada.tipo === 'hoy');
  const inicio = { x: 180, y: -20 };
  const hecho = [inicio, ...puntos.slice(0, hoy + 1)], falta = [...puntos.slice(hoy), fin];
  g.append(forma('firme', curva([inicio, ...puntos, fin])), forma('hecho', curva(hecho)), forma('falta', curva(falta)));

  // Las piedras: una por tarea, repartidas en su tramo.
  puntos.forEach((p, i) => {
    const s = puntos[i + 1] || fin, n = p.parada.piedras.length;
    p.parada.piedras.forEach((t, k) => {
      const q = enCurva(p, s, .3 + .4 * (n === 1 ? .5 : k / (n - 1)));
      g.append(dibujo('circle', { class: 'piedra ' + claseDe(t), cx: q.x.toFixed(1), cy: q.y.toFixed(1), r: 6 }));
    });
  });
  return { svg: g, alto, puntos, fin };
}

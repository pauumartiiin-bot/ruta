// Hoja de cálculo simulada: solo lo que usa Preparar.gs. Un simulador prueba lo que imita, no Google.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Rango {
  constructor(p, f, c, nf, nc) { Object.assign(this, { p, f, c, nf, nc }); }
  recorrer(fn) {
    return Array.from({ length: this.nf }, (_, i) => Array.from({ length: this.nc }, (_, j) => fn(this.f + i, this.c + j, i, j)));
  }
  getDisplayValues() { return this.recorrer((f, c) => String(this.p.celdas.get(f + ',' + c) ?? '')); }
  setValues(v) {
    if (v.length !== this.nf || v.some((fila) => fila.length !== this.nc)) throw new Error('Tamaño de rango incorrecto');
    this.recorrer((f, c, i, j) => this.p.celdas.set(f + ',' + c, v[i][j]));
    return this;
  }
  setValue(v) { this.p.celdas.set(this.f + ',' + this.c, v); return this; }
  setFontWeight() { return this; }
  setNumberFormat(x) { this.p.formatos.push([this.f, this.c, this.nf, this.nc, x]); return this; }
  setDataValidation(x) { this.p.validaciones.push([this.f, this.c, this.nf, this.nc, x]); return this; }
}

class Pestana {
  constructor(nombre, filas = []) {
    Object.assign(this, { nombre, celdas: new Map(), formatos: [], validaciones: [], fijas: 0 });
    filas.forEach((fila, i) => fila.forEach((v, j) => this.celdas.set((i + 1) + ',' + (j + 1), v)));
  }
  getRange(f, c, nf = 1, nc = 1) {
    if (nf < 1 || nc < 1) throw new Error('Rango vacío');
    return new Rango(this, f, c, nf, nc);
  }
  getLastRow() { return Math.max(0, ...[...this.celdas].filter(([, v]) => v !== '').map(([k]) => Number(k.split(',')[0]))); }
  getLastColumn() { return Math.max(0, ...[...this.celdas].filter(([, v]) => v !== '').map(([k]) => Number(k.split(',')[1]))); }
  getMaxRows() { return 1000; }
  getMaxColumns() { return 26; }
  setFrozenRows(n) { this.fijas = n; }
}

class Libro {
  constructor(pestanas, zona) { this.pestanas = pestanas; this.zona = zona; }
  getSheetByName(n) { return this.pestanas.find((p) => p.nombre === n) || null; }
  getNumSheets() { return this.pestanas.length; }
  insertSheet(n, i) { const p = new Pestana(n); this.pestanas.splice(i, 0, p); return p; }
  deleteSheet(p) { this.pestanas = this.pestanas.filter((x) => x !== p); }
  getSpreadsheetTimeZone() { return this.zona; }
  setSpreadsheetTimeZone(z) { this.zona = z; }
}

function validacion() {
  const v = {};
  const b = {
    requireValueInList: (l) => { v.lista = [...l]; return b; },
    requireValueInRange: (r) => { v.rango = [r.p.nombre, r.f, r.c]; return b; },
    setAllowInvalid: (x) => { v.invalidos = x; return b; },
    build: () => v,
  };
  return b;
}

function cargar(libro, alVaciar = () => {}) {
  const cerrojo = { abierto: 0, waitLock() { this.abierto++; }, releaseLock() { this.abierto--; } };
  const entorno = vm.createContext({
    console: { log() {} },
    LockService: { getDocumentLock: () => cerrojo },
    SpreadsheetApp: { getActiveSpreadsheet: () => libro, flush: alVaciar, newDataValidation: validacion },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../backend/Preparar.gs'), 'utf8'), entorno);
  return { prepararHoja: entorno.prepararHoja, cerrojo };
}

module.exports = { Libro, Pestana, cargar };

// test/utilidades/archivos-prueba.ts
//
// Archivos mínimos de cada tipo para las pruebas de carga. Los .docx y
// .xlsx son ZIP reales (sin compresión, con CRC correcto) con las partes
// mínimas que Word y Excel necesitan para abrirlos; así la prueba ejercita
// el mismo lector de directorio central que recibe los archivos de verdad.

import { crc32 } from 'node:zlib';

export interface EntradaZip {
  nombre: string;
  contenido: string | Buffer;
}

/** ZIP "stored" (método 0) con las entradas dadas, en orden. */
export function crearZip(entradas: EntradaZip[]): Buffer {
  const locales: Buffer[] = [];
  const centrales: Buffer[] = [];
  let desplazamiento = 0;

  for (const entrada of entradas) {
    const nombre = Buffer.from(entrada.nombre, 'utf8');
    const datos = Buffer.isBuffer(entrada.contenido)
      ? entrada.contenido
      : Buffer.from(entrada.contenido, 'utf8');
    const crc = crc32(datos);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(0, 10);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(datos.length, 18);
    local.writeUInt32LE(datos.length, 22);
    local.writeUInt16LE(nombre.length, 26);
    local.writeUInt16LE(0, 28);
    locales.push(local, nombre, datos);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(datos.length, 20);
    central.writeUInt32LE(datos.length, 24);
    central.writeUInt16LE(nombre.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(desplazamiento, 42);
    centrales.push(central, nombre);

    desplazamiento += local.length + nombre.length + datos.length;
  }

  const directorio = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(0, 4);
  fin.writeUInt16LE(0, 6);
  fin.writeUInt16LE(entradas.length, 8);
  fin.writeUInt16LE(entradas.length, 10);
  fin.writeUInt32LE(directorio.length, 12);
  fin.writeUInt32LE(desplazamiento, 16);
  fin.writeUInt16LE(0, 20);

  return Buffer.concat([...locales, directorio, fin]);
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

const RELACIONES_RAIZ = (destino: string, tipo: string): string =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${tipo}" Target="${destino}"/></Relationships>`;

const TIPO_DOCUMENTO_OFICINA =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';

export const ENTRADAS_DOCX: EntradaZip[] = [
  {
    nombre: '[Content_Types].xml',
    contenido: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  },
  {
    nombre: '_rels/.rels',
    contenido: RELACIONES_RAIZ('word/document.xml', TIPO_DOCUMENTO_OFICINA),
  },
  {
    nombre: 'word/document.xml',
    contenido: `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Documento de prueba de Muni Data</w:t></w:r></w:p></w:body></w:document>`,
  },
];

export const ENTRADAS_XLSX: EntradaZip[] = [
  {
    nombre: '[Content_Types].xml',
    contenido: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
  },
  {
    nombre: '_rels/.rels',
    contenido: RELACIONES_RAIZ('xl/workbook.xml', TIPO_DOCUMENTO_OFICINA),
  },
  {
    nombre: 'xl/workbook.xml',
    contenido: `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Hoja1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  },
  {
    nombre: 'xl/_rels/workbook.xml.rels',
    contenido: RELACIONES_RAIZ(
      'worksheets/sheet1.xml',
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet',
    ),
  },
  {
    nombre: 'xl/worksheets/sheet1.xml',
    contenido: `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Libro de prueba</t></is></c><c r="B1"><v>42</v></c></row></sheetData></worksheet>`,
  },
];

export const CONTENIDO_DOCX = crearZip(ENTRADAS_DOCX);
export const CONTENIDO_XLSX = crearZip(ENTRADAS_XLSX);

/** PDF mínimo: lo que exige el validador es la firma `%PDF-`. */
export const CONTENIDO_PDF = Buffer.from(
  '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n',
  'latin1',
);

export const CONTENIDO_CSV_UTF8 = Buffer.from(
  'cantón;monto\nPalmares;1500\n',
  'utf8',
);
export const CONTENIDO_CSV_UTF8_BOM = Buffer.concat([
  Buffer.from([0xef, 0xbb, 0xbf]),
  CONTENIDO_CSV_UTF8,
]);
/** "cantón;año" en Windows-1252: ó = 0xF3, ñ = 0xF1. No es UTF-8 válido. */
export const CONTENIDO_CSV_WINDOWS_1252 = Buffer.from([
  0x63, 0x61, 0x6e, 0x74, 0xf3, 0x6e, 0x3b, 0x61, 0xf1, 0x6f, 0x0d, 0x0a, 0x50,
  0x61, 0x6c, 0x6d, 0x61, 0x72, 0x65, 0x73, 0x3b, 0x32, 0x30, 0x32, 0x36, 0x0d,
  0x0a,
]);

/** Cabecera de un ejecutable de Windows, con sus bytes nulos. */
export const CONTENIDO_EJECUTABLE = Buffer.concat([
  Buffer.from('MZ', 'latin1'),
  Buffer.from([0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00]),
  Buffer.from('This program cannot be run in DOS mode.', 'latin1'),
]);

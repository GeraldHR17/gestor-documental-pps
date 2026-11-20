// src/documentos/validador-archivos.ts
//
// Decide el tipo de un archivo cargado por su extensión Y por su contenido
// real, y exige que ambos coincidan. Ni la extensión ni el Content-Type que
// envía el cliente bastan: los dos se falsifican renombrando un archivo.
//
//   - PDF: las mismas comprobaciones de siempre (extensión, mime declarado,
//     vacío, tamaño y firma `%PDF-`), con los mismos mensajes.
//   - DOCX / XLSX: firma ZIP y lectura SOLO del directorio central del ZIP
//     (la lista de entradas que el formato guarda al final del archivo).
//     No se descomprime nada: basta con los nombres para saber si es un
//     documento de Word, un libro de Excel o algo con macros.
//   - CSV: texto sin bytes nulos, en UTF-8 (con o sin BOM) o Windows-1252.
//     Su contenido no se interpreta ni se modifica.
//
// Es código propio y no una dependencia: leer el directorio central son
// unas decenas de líneas sobre el Buffer que Multer ya tiene en memoria.

import { extname } from 'node:path';

import {
  ArchivoDemasiadoGrandeException,
  ArchivoInvalidoException,
} from '../comun/excepciones/excepciones-documentos';
import {
  DESCRIPCION_TIPOS_PERMITIDOS,
  EXTENSIONES_RECHAZADAS,
  MIME_TYPE_PDF,
  TAMANO_MAXIMO_BYTES,
  TAMANO_MAXIMO_MB,
  TIPOS_ARCHIVO_PERMITIDOS,
  tipoDesdeExtension,
  type DefinicionTipoArchivo,
  type TipoArchivo,
} from './tipos-archivo';

/** Lo mínimo que se lee del archivo de Multer. */
export interface ArchivoParaValidar {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

/** Todo PDF válido empieza con estos 5 bytes; ver `%PDF-1.x` en la spec. */
const FIRMA_PDF = Buffer.from('%PDF-', 'latin1');
/** Cabecera local de la primera entrada de un ZIP. */
const FIRMA_ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
/** Formato compuesto de Office 97-2003; también el de un .docx/.xlsx cifrado. */
const FIRMA_OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
/** Ejecutables de Windows. */
const FIRMA_EJECUTABLE = Buffer.from('MZ', 'latin1');

const FIRMA_FIN_DIRECTORIO_CENTRAL = 0x06054b50;
const FIRMA_ENTRADA_DIRECTORIO_CENTRAL = 0x02014b50;
const LARGO_FIN_DIRECTORIO_CENTRAL = 22;
const LARGO_CABECERA_ENTRADA_CENTRAL = 46;
const LARGO_MAXIMO_COMENTARIO_ZIP = 0xffff;

/**
 * Topes del directorio central. Un .docx o .xlsx real tiene decenas o unos
 * cientos de entradas; 10 000 deja margen para libros con muchas hojas e
 * imágenes y corta un ZIP fabricado para agotar memoria. El tope de lo
 * descomprimido es lo que el propio ZIP DECLARA (no se descomprime nada)
 * y protege a quien lo abra después de una bomba de compresión.
 */
const MAXIMO_ENTRADAS_ZIP = 10_000;
const MAXIMO_DESCOMPRIMIDO_BYTES = 2 * 1024 * 1024 * 1024;

const ENTRADA_TIPOS_CONTENIDO = '[content_types].xml';
const PREFIJO_WORD = 'word/';
const PREFIJO_EXCEL = 'xl/';

/** Proyectos VBA y hojas de macros de Excel 4, en cualquier carpeta. */
const PATRON_ENTRADA_CON_MACROS = /(^|\/)(vba[^/]*\.(bin|xml)|macrosheets\/)/i;

/** Bytes que Windows-1252 no define. Un CSV de Excel nunca los contiene. */
const BYTES_NO_DEFINIDOS_WINDOWS_1252 = new Set([0x81, 0x8d, 0x8f, 0x90, 0x9d]);

/**
 * Valida el archivo y devuelve su tipo según la tabla. Lanza
 * `ArchivoInvalidoException` o `ArchivoDemasiadoGrandeException` con un
 * mensaje pensado para leerse tal cual en el frontend.
 */
export function validarArchivoDocumento(
  archivo: ArchivoParaValidar | undefined,
): DefinicionTipoArchivo {
  if (!archivo) {
    throw new ArchivoInvalidoException(
      `Debe adjuntar un archivo (${DESCRIPCION_TIPOS_PERMITIDOS})`,
    );
  }

  const extension = extname(archivo.originalname).toLowerCase();

  const motivoRechazo = EXTENSIONES_RECHAZADAS[extension];
  if (motivoRechazo) {
    throw new ArchivoInvalidoException(motivoRechazo);
  }

  const definicion = tipoDesdeExtension(extension);
  if (!definicion) {
    throw new ArchivoInvalidoException(
      `El archivo debe ser ${DESCRIPCION_TIPOS_PERMITIDOS}`,
    );
  }

  // Comprobación histórica del PDF, que se conserva tal cual. En los otros
  // tipos el mime declarado no se mira: cada navegador y sistema informa
  // uno distinto (un CSV llega a menudo como application/vnd.ms-excel) y
  // el que se guarda sale siempre de la tabla.
  if (definicion.tipo === 'pdf' && archivo.mimetype !== MIME_TYPE_PDF) {
    throw new ArchivoInvalidoException(
      'El archivo debe ser de tipo application/pdf',
    );
  }

  const contenido = archivo.buffer;

  if (!contenido || contenido.length === 0) {
    throw new ArchivoInvalidoException('El archivo está vacío');
  }

  if (contenido.length > TAMANO_MAXIMO_BYTES) {
    throw new ArchivoDemasiadoGrandeException(TAMANO_MAXIMO_MB);
  }

  switch (definicion.tipo) {
    case 'pdf':
      validarPdf(contenido);
      break;
    case 'docx':
    case 'xlsx':
      validarOfficeAbierto(contenido, definicion);
      break;
    case 'csv':
      validarCsv(contenido);
      break;
  }

  return definicion;
}

function empiezaCon(contenido: Buffer, firma: Buffer): boolean {
  return (
    contenido.length >= firma.length &&
    contenido.subarray(0, firma.length).equals(firma)
  );
}

function mensajeNoCoincide(
  esperado: DefinicionTipoArchivo,
  detectado: string,
): string {
  return `La extensión ${esperado.extension} no coincide con el contenido del archivo, que parece ${detectado}`;
}

/** Describe lo que realmente es el archivo, para el mensaje de discrepancia. */
function describirContenido(contenido: Buffer): string | null {
  if (empiezaCon(contenido, FIRMA_PDF)) return 'un PDF';
  if (empiezaCon(contenido, FIRMA_EJECUTABLE)) return 'un programa ejecutable';
  if (empiezaCon(contenido, FIRMA_OLE)) {
    return 'un archivo de Office 97-2003 o protegido con contraseña';
  }
  if (empiezaCon(contenido, FIRMA_ZIP)) return 'un archivo comprimido';
  return null;
}

// ---------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------

function validarPdf(contenido: Buffer): void {
  if (!empiezaCon(contenido, FIRMA_PDF)) {
    throw new ArchivoInvalidoException(
      'El contenido del archivo no corresponde a un PDF válido',
    );
  }
}

// ---------------------------------------------------------------------
// Word y Excel (Office Open XML)
// ---------------------------------------------------------------------

function validarOfficeAbierto(
  contenido: Buffer,
  definicion: DefinicionTipoArchivo,
): void {
  const nombreFormato = `${definicion.etiqueta} (${definicion.extension})`;

  if (!empiezaCon(contenido, FIRMA_ZIP)) {
    if (empiezaCon(contenido, FIRMA_OLE)) {
      throw new ArchivoInvalidoException(
        `El archivo está en el formato antiguo de Office o protegido con contraseña. Guárdelo como ${nombreFormato} sin contraseña y vuelva a cargarlo.`,
      );
    }
    const detectado = describirContenido(contenido);
    throw new ArchivoInvalidoException(
      detectado
        ? mensajeNoCoincide(definicion, detectado)
        : `El contenido del archivo no corresponde a un documento ${nombreFormato} válido`,
    );
  }

  const entradas = leerEntradasZip(contenido);
  if (!entradas) {
    throw new ArchivoInvalidoException(
      `El archivo ${nombreFormato} está dañado o incompleto`,
    );
  }

  if (entradas.some((nombre) => PATRON_ENTRADA_CON_MACROS.test(nombre))) {
    throw new ArchivoInvalidoException(
      `El archivo contiene macros, que no se admiten. Guárdelo como ${nombreFormato} sin macros y vuelva a cargarlo.`,
    );
  }

  const enMinusculas = entradas.map((nombre) => nombre.toLowerCase());
  const tieneTiposContenido = enMinusculas.includes(ENTRADA_TIPOS_CONTENIDO);
  const tieneWord = enMinusculas.some((nombre) =>
    nombre.startsWith(PREFIJO_WORD),
  );
  const tieneExcel = enMinusculas.some((nombre) =>
    nombre.startsWith(PREFIJO_EXCEL),
  );

  const detectado: TipoArchivo | null = !tieneTiposContenido
    ? null
    : tieneWord && !tieneExcel
      ? 'docx'
      : tieneExcel && !tieneWord
        ? 'xlsx'
        : null;

  if (detectado === definicion.tipo) return;

  if (detectado) {
    const otro = TIPOS_ARCHIVO_PERMITIDOS[detectado];
    throw new ArchivoInvalidoException(
      mensajeNoCoincide(
        definicion,
        `un archivo de ${otro.etiqueta} (${otro.extension})`,
      ),
    );
  }

  throw new ArchivoInvalidoException(
    `El contenido del archivo no corresponde a un documento ${nombreFormato} válido`,
  );
}

/**
 * Nombres de las entradas del ZIP, leídos de su directorio central. Devuelve
 * `null` si la estructura no es coherente (ZIP truncado, desplazamientos
 * fuera del archivo, ZIP64, multivolumen o más entradas que el tope).
 */
export function leerEntradasZip(contenido: Buffer): string[] | null {
  const fin = buscarFinDirectorioCentral(contenido);
  if (fin < 0) return null;

  const discoActual = contenido.readUInt16LE(fin + 4);
  const discoDirectorio = contenido.readUInt16LE(fin + 6);
  const entradasEnDisco = contenido.readUInt16LE(fin + 8);
  const totalEntradas = contenido.readUInt16LE(fin + 10);
  const tamanoDirectorio = contenido.readUInt32LE(fin + 12);
  const inicioDirectorio = contenido.readUInt32LE(fin + 16);

  if (discoActual !== 0 || discoDirectorio !== 0) return null;
  if (entradasEnDisco !== totalEntradas) return null;
  // 0xFFFF / 0xFFFFFFFF marcan ZIP64: un documento de 40 MB no lo necesita.
  if (totalEntradas === 0 || totalEntradas === 0xffff) return null;
  if (totalEntradas > MAXIMO_ENTRADAS_ZIP) return null;
  if (inicioDirectorio + tamanoDirectorio > fin) return null;

  const entradas: string[] = [];
  let posicion = inicioDirectorio;
  let descomprimidoDeclarado = 0;

  for (let i = 0; i < totalEntradas; i += 1) {
    if (posicion + LARGO_CABECERA_ENTRADA_CENTRAL > fin) return null;
    if (contenido.readUInt32LE(posicion) !== FIRMA_ENTRADA_DIRECTORIO_CENTRAL) {
      return null;
    }

    const tamanoDescomprimido = contenido.readUInt32LE(posicion + 24);
    const largoNombre = contenido.readUInt16LE(posicion + 28);
    const largoExtra = contenido.readUInt16LE(posicion + 30);
    const largoComentario = contenido.readUInt16LE(posicion + 32);
    const desplazamientoLocal = contenido.readUInt32LE(posicion + 42);

    const inicioNombre = posicion + LARGO_CABECERA_ENTRADA_CENTRAL;
    const siguiente = inicioNombre + largoNombre + largoExtra + largoComentario;
    if (largoNombre === 0 || siguiente > fin) return null;
    if (desplazamientoLocal >= inicioDirectorio) return null;

    descomprimidoDeclarado += tamanoDescomprimido;
    if (descomprimidoDeclarado > MAXIMO_DESCOMPRIMIDO_BYTES) return null;

    entradas.push(
      contenido.toString('utf8', inicioNombre, inicioNombre + largoNombre),
    );
    posicion = siguiente;
  }

  return entradas;
}

/** Posición del registro de fin del directorio central, o -1. */
function buscarFinDirectorioCentral(contenido: Buffer): number {
  const ultimoPosible = contenido.length - LARGO_FIN_DIRECTORIO_CENTRAL;
  const primeroPosible = Math.max(
    0,
    ultimoPosible - LARGO_MAXIMO_COMENTARIO_ZIP,
  );

  for (
    let posicion = ultimoPosible;
    posicion >= primeroPosible;
    posicion -= 1
  ) {
    if (contenido.readUInt32LE(posicion) !== FIRMA_FIN_DIRECTORIO_CENTRAL) {
      continue;
    }
    const largoComentario = contenido.readUInt16LE(posicion + 20);
    if (
      posicion + LARGO_FIN_DIRECTORIO_CENTRAL + largoComentario ===
      contenido.length
    ) {
      return posicion;
    }
  }

  return -1;
}

// ---------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------

function validarCsv(contenido: Buffer): void {
  const csv = TIPOS_ARCHIVO_PERMITIDOS.csv;
  const detectado = describirContenido(contenido);
  if (detectado) {
    throw new ArchivoInvalidoException(mensajeNoCoincide(csv, detectado));
  }

  if (contenido.includes(0x00)) {
    throw new ArchivoInvalidoException(
      'El archivo CSV contiene bytes nulos, así que no es texto. Si lo exportó como «Unicode», guárdelo como «CSV UTF-8 (delimitado por comas)» y vuelva a cargarlo.',
    );
  }

  if (esUtf8Valido(contenido)) return;

  if (contenido.some((byte) => BYTES_NO_DEFINIDOS_WINDOWS_1252.has(byte))) {
    throw new ArchivoInvalidoException(
      'No se reconoce la codificación del archivo CSV. Guárdelo como «CSV UTF-8 (delimitado por comas)» y vuelva a cargarlo.',
    );
  }
}

const DECODIFICADOR_UTF8_ESTRICTO = new TextDecoder('utf-8', { fatal: true });

function esUtf8Valido(contenido: Buffer): boolean {
  try {
    DECODIFICADOR_UTF8_ESTRICTO.decode(contenido);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------
// Nombre original
// ---------------------------------------------------------------------

const LARGO_MAXIMO_NOMBRE_ORIGINAL = 255;

/**
 * Multer (busboy) lee el nombre del archivo de la cabecera multipart como
 * latin1, aunque los navegadores lo envían en UTF-8: «sesión» llega como
 * «sesiÃ³n». Si el texto solo tiene caracteres latin1 y, reinterpretado
 * como UTF-8, es UTF-8 válido, se devuelve la versión decodificada; si no,
 * se deja como llegó (ya era Unicode, o era latin1 de verdad).
 */
export function decodificarNombreMultipart(nombre: string): string {
  // eslint-disable-next-line no-control-regex
  if (!/^[\u0000-ÿ]*$/.test(nombre) || !/[\u0080-ÿ]/.test(nombre)) {
    return nombre;
  }
  try {
    return DECODIFICADOR_UTF8_ESTRICTO.decode(Buffer.from(nombre, 'latin1'));
  } catch {
    return nombre;
  }
}

/**
 * Nombre que subió la persona, apto para guardarse en
 * `nombre_archivo_original` y para la cabecera de descarga: sin carpetas,
 * sin caracteres de control ni los que Windows no admite, y con la
 * extensión de la tabla. El nombre en disco no sale de aquí: lo genera el
 * sistema (UUID).
 */
export function sanearNombreOriginal(
  nombre: string,
  definicion: DefinicionTipoArchivo,
): string {
  const sinCarpetas =
    decodificarNombreMultipart(nombre).split(/[\\/]/).pop() ?? '';

  const base = sinCarpetas
    .slice(0, sinCarpetas.length - extname(sinCarpetas).length)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .trim();

  const largoBase = LARGO_MAXIMO_NOMBRE_ORIGINAL - definicion.extension.length;
  const recortado = base.slice(0, largoBase).trim();

  return `${recortado || 'documento'}${definicion.extension}`;
}

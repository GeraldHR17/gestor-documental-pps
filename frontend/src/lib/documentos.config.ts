// src/lib/documentos.config.ts
//
// Constantes de la gestión documental que comparten el formulario, el
// detalle y el listado.

/** 40 MB — el mismo tope que aplica la API y el CHECK de la base (VP-07). */
export const TAMANO_MAXIMO_ARCHIVO_BYTES = 41_943_040;
export const TAMANO_MAXIMO_ARCHIVO_MB = TAMANO_MAXIMO_ARCHIVO_BYTES / (1024 * 1024);

/**
 * Categoría raíz que NO clasifica documentos: es una sección informativa
 * del índice de transparencia, así que se excluye del select en cascada del
 * formulario. Sigue existiendo y administrándose con normalidad en el
 * catálogo de categorías ITSP (Fase 5): la exclusión es de este formulario,
 * no del catálogo.
 *
 * Se identifica por `codigo` y no por nombre porque el nombre es editable
 * desde el catálogo y una corrección de redacción rompería el filtro.
 */
export const CODIGO_CATEGORIA_RAIZ_EXCLUIDA = 'ITSP-03';

/**
 * Niveles que admite la jerarquía de categorías, contando la raíz. Es el
 * mismo tope que impone el backend (PROFUNDIDAD_MAXIMA_CATEGORIAS en
 * backend/src/comun/constantes/categorias-itsp.ts): si cambia allá, cambia
 * aquí. El formulario lo usa para no ofrecer un padre que lo superaría.
 */
export const PROFUNDIDAD_MAXIMA_CATEGORIAS = 10;

export const ETIQUETAS_ESTADO_DOCUMENTO = {
  BORRADOR: 'Borrador',
  PUBLICADO: 'Publicado',
  INACTIVO: 'Inactivo',
} as const;

// ---------------------------------------------------------------------
// Tipos de archivo admitidos
// ---------------------------------------------------------------------

/**
 * Espejo de `backend/src/documentos/tipos-archivo.ts`, que es la fuente
 * de verdad: si se agrega un tipo allá, se agrega aquí. El navegador solo
 * lo usa para avisar antes de subir y para rotular; quien decide es la API.
 */
export type TipoArchivo = 'pdf' | 'docx' | 'xlsx' | 'csv';

export interface DefinicionTipoArchivo {
  tipo: TipoArchivo;
  extension: string;
  mimeType: string;
  /** Texto de la insignia. */
  etiqueta: string;
  /** Material Symbols; acompaña al texto, nunca lo sustituye. */
  icono: string;
  /** Solo el PDF tiene visor y botón «Ver»; el resto se descarga. */
  visualizableEnNavegador: boolean;
}

export const TIPOS_ARCHIVO: Readonly<Record<TipoArchivo, DefinicionTipoArchivo>> = {
  pdf: {
    tipo: 'pdf',
    extension: '.pdf',
    mimeType: 'application/pdf',
    etiqueta: 'PDF',
    icono: 'picture_as_pdf',
    visualizableEnNavegador: true,
  },
  docx: {
    tipo: 'docx',
    extension: '.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    etiqueta: 'Word',
    icono: 'description',
    visualizableEnNavegador: false,
  },
  xlsx: {
    tipo: 'xlsx',
    extension: '.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    etiqueta: 'Excel',
    icono: 'table_chart',
    visualizableEnNavegador: false,
  },
  csv: {
    tipo: 'csv',
    extension: '.csv',
    mimeType: 'text/csv',
    etiqueta: 'CSV',
    icono: 'csv',
    visualizableEnNavegador: false,
  },
};

/** Texto de los tipos admitidos, para la zona de carga y los mensajes. */
export const DESCRIPCION_TIPOS_PERMITIDOS = 'PDF, Word (.docx), Excel (.xlsx) o CSV';

/** Valor del atributo `accept` del input de archivo. */
export const ACCEPT_TIPOS_PERMITIDOS = Object.values(TIPOS_ARCHIVO)
  .map((definicion) => definicion.extension)
  .join(',');

const SUGERENCIA_WORD = 'Guárdelo como documento de Word (.docx) y vuelva a cargarlo.';
const SUGERENCIA_EXCEL = 'Guárdelo como libro de Excel (.xlsx) y vuelva a cargarlo.';

/** Mismos rechazos con sugerencia que la API (`EXTENSIONES_RECHAZADAS`). */
const EXTENSIONES_RECHAZADAS: Readonly<Record<string, string>> = {
  '.doc': `El formato .doc (Word 97-2003) no se admite. ${SUGERENCIA_WORD}`,
  '.dot': `El formato .dot (plantilla de Word 97-2003) no se admite. ${SUGERENCIA_WORD}`,
  '.docm': `Los documentos de Word con macros (.docm) no se admiten. ${SUGERENCIA_WORD}`,
  '.dotm': `Las plantillas de Word con macros (.dotm) no se admiten. ${SUGERENCIA_WORD}`,
  '.dotx': `Las plantillas de Word (.dotx) no se admiten. ${SUGERENCIA_WORD}`,
  '.xls': `El formato .xls (Excel 97-2003) no se admite. ${SUGERENCIA_EXCEL}`,
  '.xlt': `El formato .xlt (plantilla de Excel 97-2003) no se admite. ${SUGERENCIA_EXCEL}`,
  '.xlsm': `Los libros de Excel con macros (.xlsm) no se admiten. ${SUGERENCIA_EXCEL}`,
  '.xltm': `Las plantillas de Excel con macros (.xltm) no se admiten. ${SUGERENCIA_EXCEL}`,
  '.xltx': `Las plantillas de Excel (.xltx) no se admiten. ${SUGERENCIA_EXCEL}`,
  '.xlsb': `Los libros binarios de Excel (.xlsb) no se admiten. ${SUGERENCIA_EXCEL}`,
  '.xlam': `Los complementos de Excel con macros (.xlam) no se admiten. ${SUGERENCIA_EXCEL}`,
};

function extensionDe(nombre: string): string {
  const punto = nombre.lastIndexOf('.');
  return punto > 0 ? nombre.slice(punto).toLowerCase() : '';
}

export function tipoArchivoDeNombre(nombre: string): DefinicionTipoArchivo | null {
  const extension = extensionDe(nombre);
  return Object.values(TIPOS_ARCHIVO).find((definicion) => definicion.extension === extension) ?? null;
}

/**
 * Tipo de una versión ya guardada. La API envía `tipoArchivo`; si falta
 * (respuesta de un backend anterior) se deduce del MIME, y si tampoco se
 * reconoce se trata como PDF, que es lo que eran todas las versiones
 * anteriores a este cambio.
 */
export function definicionTipoArchivo(
  tipo: TipoArchivo | null | undefined,
  mimeType?: string | null,
): DefinicionTipoArchivo {
  if (tipo && TIPOS_ARCHIVO[tipo]) return TIPOS_ARCHIVO[tipo];
  return (
    Object.values(TIPOS_ARCHIVO).find((definicion) => definicion.mimeType === mimeType) ??
    TIPOS_ARCHIVO.pdf
  );
}

/**
 * Validación del archivo en el navegador. Cubre los casos que se pueden
 * ver sin leer el contenido —extensión y tamaño— para avisar de inmediato
 * en vez de esperar el 400 del servidor. La comprobación real del
 * contenido la sigue haciendo la API: esto es comodidad, no seguridad.
 */
export function validarArchivoDocumento(archivo: File | null): string | null {
  if (!archivo) return `Debe adjuntar un archivo (${DESCRIPCION_TIPOS_PERMITIDOS}).`;

  const rechazo = EXTENSIONES_RECHAZADAS[extensionDe(archivo.name)];
  if (rechazo) return rechazo;

  if (!tipoArchivoDeNombre(archivo.name)) {
    return `El archivo debe ser ${DESCRIPCION_TIPOS_PERMITIDOS}.`;
  }

  if (archivo.size === 0) return 'El archivo está vacío.';

  if (archivo.size > TAMANO_MAXIMO_ARCHIVO_BYTES) {
    return `El archivo supera el tamaño máximo permitido de ${TAMANO_MAXIMO_ARCHIVO_MB} MB.`;
  }

  return null;
}

export function formatearTamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatearFecha(valor: string | null): string {
  if (!valor) return '—';
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? '—' : fecha.toLocaleString('es-CR');
}

// ---------------------------------------------------------------------
// Inspección del archivo (pulido de Fase 6, secciones C y D)
// ---------------------------------------------------------------------

/** Todo PDF válido empieza con estos 5 bytes. Misma regla que aplica la API. */
const FIRMA_PDF = '%PDF-';
/** Los .docx y .xlsx son ZIP: empiezan con `PK\x03\x04`. */
const FIRMA_ZIP = [0x50, 0x4b, 0x03, 0x04];

export interface ArchivoInspeccionado {
  archivo: File;
  tipo: DefinicionTipoArchivo;
  /**
   * Solo PDF: `null` si pdf-lib no pudo interpretar la estructura (dato
   * informativo) y siempre `null` en Word, Excel y CSV.
   */
  numeroPaginas: number | null;
}

/**
 * Único punto de validación del archivo en el navegador: lo usan por
 * igual la carga por clic y el arrastrar-y-soltar, así que no puede haber
 * dos criterios. Comprueba extensión y tamaño para todos los tipos; en el
 * PDF, además, el mime declarado y la firma `%PDF-` como hasta ahora, y
 * cuenta las páginas; en Word y Excel, la firma ZIP; en CSV, que no tenga
 * bytes nulos al principio.
 *
 * Es comodidad, no seguridad: la API vuelve a comprobar todo al recibir el
 * archivo (incluidas las macros y la estructura interna del ZIP). Lo que se
 * gana es avisar al instante sin esperar el 400.
 *
 * Devuelve `{ error }` con el motivo concreto, o `{ resultado }` si pasó.
 */
export async function inspeccionarArchivo(
  archivo: File | null,
): Promise<{ error: string; resultado?: undefined } | { error?: undefined; resultado: ArchivoInspeccionado }> {
  const errorBasico = validarArchivoDocumento(archivo);
  if (errorBasico) return { error: errorBasico };
  const valido = archivo as File;
  const tipo = tipoArchivoDeNombre(valido.name) as DefinicionTipoArchivo;

  const cabecera = new Uint8Array(await valido.slice(0, 512).arrayBuffer());

  if (tipo.tipo === 'pdf') {
    // El navegador deduce el mime por la extensión; un mime distinto con
    // extensión .pdf es raro pero posible (archivo renombrado a mano en
    // algunos sistemas) y la API lo rechazaría.
    if (valido.type && valido.type !== 'application/pdf') {
      return { error: 'El archivo debe ser de tipo application/pdf.' };
    }
    if (String.fromCharCode(...cabecera.subarray(0, FIRMA_PDF.length)) !== FIRMA_PDF) {
      return { error: 'El contenido del archivo no corresponde a un PDF válido.' };
    }
    return { resultado: { archivo: valido, tipo, numeroPaginas: await contarPaginasPdf(valido) } };
  }

  if (tipo.tipo === 'docx' || tipo.tipo === 'xlsx') {
    if (!FIRMA_ZIP.every((byte, indice) => cabecera[indice] === byte)) {
      return {
        error: `El contenido del archivo no corresponde a un documento ${tipo.etiqueta} (${tipo.extension}) válido.`,
      };
    }
  } else if (cabecera.includes(0)) {
    return {
      error:
        'El archivo CSV contiene bytes nulos, así que no es texto. Si lo exportó como «Unicode», guárdelo como «CSV UTF-8 (delimitado por comas)» y vuelva a cargarlo.',
    };
  }

  return { resultado: { archivo: valido, tipo, numeroPaginas: null } };
}

/**
 * pdf-lib se importa bajo demanda: pesa lo suyo y sólo hace falta en el
 * asistente de registro y al cargar una versión, no en el resto de la app.
 */
async function contarPaginasPdf(archivo: File): Promise<number | null> {
  try {
    const { PDFDocument } = await import('pdf-lib');
    const documento = await PDFDocument.load(await archivo.arrayBuffer(), {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    return documento.getPageCount();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------
// Portal público (sistema externo)
// ---------------------------------------------------------------------

/**
 * Portal de transparencia en WordPress: un sistema aparte, fuera del
 * alcance de este gestor y todavía no desplegado. Se toma de la variable
 * de entorno para no fijar en el código una dirección que aún no existe;
 * mientras esté vacía, quien la consume oculta el enlace en vez de
 * mostrar un botón que no lleva a ninguna parte.
 */
export const URL_PORTAL_PUBLICO: string = import.meta.env.VITE_URL_PORTAL_PUBLICO ?? '';

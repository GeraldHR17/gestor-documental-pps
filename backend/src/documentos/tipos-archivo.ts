// src/documentos/tipos-archivo.ts
//
// Fuente única de los tipos de archivo que admite la gestión documental.
// Validación, nombre en disco, MIME guardado y forma de entrega salen de
// esta tabla; agregar un tipo nuevo empieza (y casi termina) aquí. Su
// espejo en el frontend es `frontend/src/lib/documentos.config.ts`, y la
// lista de MIME permitidos se repite en el CHECK `chk_versiones_mime`
// (base-datos/scripts/init/11-tipos-archivo-documentos.sql).

/** 40 MB para todos los tipos — mismo valor que el CHECK de `versiones_documentos`. */
export const TAMANO_MAXIMO_BYTES = 41_943_040;
export const TAMANO_MAXIMO_MB = TAMANO_MAXIMO_BYTES / (1024 * 1024);

export type TipoArchivo = 'pdf' | 'docx' | 'xlsx' | 'csv';

export interface DefinicionTipoArchivo {
  tipo: TipoArchivo;
  /** Con punto y en minúsculas. Es también la extensión del nombre en disco. */
  extension: string;
  /** El que se guarda en `mime_type` y se envía al servir; nunca el del cliente. */
  mimeType: string;
  /** Nombre corto para mensajes e insignias. */
  etiqueta: string;
  /** Solo el PDF se muestra en el navegador; el resto se entrega siempre como descarga. */
  visualizableEnNavegador: boolean;
}

export const TIPOS_ARCHIVO_PERMITIDOS: Readonly<
  Record<TipoArchivo, DefinicionTipoArchivo>
> = {
  pdf: {
    tipo: 'pdf',
    extension: '.pdf',
    mimeType: 'application/pdf',
    etiqueta: 'PDF',
    visualizableEnNavegador: true,
  },
  docx: {
    tipo: 'docx',
    extension: '.docx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    etiqueta: 'Word',
    visualizableEnNavegador: false,
  },
  xlsx: {
    tipo: 'xlsx',
    extension: '.xlsx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    etiqueta: 'Excel',
    visualizableEnNavegador: false,
  },
  csv: {
    tipo: 'csv',
    extension: '.csv',
    mimeType: 'text/csv',
    etiqueta: 'CSV',
    visualizableEnNavegador: false,
  },
};

export const MIME_TYPE_PDF = TIPOS_ARCHIVO_PERMITIDOS.pdf.mimeType;

/** Texto de los tipos admitidos para los mensajes de error. */
export const DESCRIPCION_TIPOS_PERMITIDOS =
  'PDF, Word (.docx), Excel (.xlsx) o CSV';

/**
 * Extensiones que se rechazan con un mensaje propio en vez del genérico:
 * los formatos binarios antiguos de Office y los que admiten macros. La
 * sugerencia apunta al formato equivalente que sí se admite.
 */
const SUGERENCIA_WORD =
  'Guárdelo como documento de Word (.docx) y vuelva a cargarlo.';
const SUGERENCIA_EXCEL =
  'Guárdelo como libro de Excel (.xlsx) y vuelva a cargarlo.';

export const EXTENSIONES_RECHAZADAS: Readonly<Record<string, string>> = {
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

export function tipoDesdeExtension(
  extension: string,
): DefinicionTipoArchivo | null {
  const buscada = extension.toLowerCase();
  return (
    Object.values(TIPOS_ARCHIVO_PERMITIDOS).find(
      (definicion) => definicion.extension === buscada,
    ) ?? null
  );
}

/**
 * Tipo de una versión ya guardada a partir de su `mime_type`. Las filas
 * anteriores a este cambio son todas `application/pdf`; un valor que no
 * esté en la tabla (fila editada a mano) se trata como PDF para no romper
 * su entrega, que es como se trataba antes.
 */
export function tipoDesdeMime(
  mimeType: string | null | undefined,
): DefinicionTipoArchivo {
  return (
    Object.values(TIPOS_ARCHIVO_PERMITIDOS).find(
      (definicion) => definicion.mimeType === mimeType,
    ) ?? TIPOS_ARCHIVO_PERMITIDOS.pdf
  );
}

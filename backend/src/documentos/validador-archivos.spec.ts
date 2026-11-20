// src/documentos/validador-archivos.spec.ts
//
// Un caso por regla. Los .docx y .xlsx son ZIP reales construidos en la
// prueba (test/utilidades/archivos-prueba.ts), así que se ejercita el
// mismo lector del directorio central que reciben los archivos de verdad.

import {
  ArchivoDemasiadoGrandeException,
  ArchivoInvalidoException,
} from '../comun/excepciones/excepciones-documentos';
import {
  CONTENIDO_CSV_UTF8,
  CONTENIDO_CSV_UTF8_BOM,
  CONTENIDO_CSV_WINDOWS_1252,
  CONTENIDO_DOCX,
  CONTENIDO_EJECUTABLE,
  CONTENIDO_PDF,
  CONTENIDO_XLSX,
  ENTRADAS_DOCX,
  ENTRADAS_XLSX,
  crearZip,
} from '../../test/utilidades/archivos-prueba';
import { TAMANO_MAXIMO_BYTES, TIPOS_ARCHIVO_PERMITIDOS } from './tipos-archivo';
import {
  decodificarNombreMultipart,
  leerEntradasZip,
  sanearNombreOriginal,
  validarArchivoDocumento,
  type ArchivoParaValidar,
} from './validador-archivos';

function archivo(
  originalname: string,
  buffer: Buffer,
  mimetype = 'application/octet-stream',
): ArchivoParaValidar {
  return { originalname, buffer, mimetype };
}

function motivo(prueba: () => unknown): string {
  try {
    prueba();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('Se esperaba un rechazo y el archivo fue aceptado');
}

describe('validarArchivoDocumento', () => {
  describe('tipos válidos', () => {
    it('acepta un PDF', () => {
      expect(
        validarArchivoDocumento(
          archivo('informe.pdf', CONTENIDO_PDF, 'application/pdf'),
        ).tipo,
      ).toBe('pdf');
    });

    it('acepta un documento de Word (.docx)', () => {
      expect(
        validarArchivoDocumento(archivo('acta.docx', CONTENIDO_DOCX)).tipo,
      ).toBe('docx');
    });

    it('acepta un libro de Excel (.xlsx)', () => {
      expect(
        validarArchivoDocumento(archivo('presupuesto.xlsx', CONTENIDO_XLSX))
          .tipo,
      ).toBe('xlsx');
    });

    it('acepta un CSV en UTF-8 sin BOM', () => {
      expect(
        validarArchivoDocumento(archivo('datos.csv', CONTENIDO_CSV_UTF8)).tipo,
      ).toBe('csv');
    });

    it('acepta un CSV en UTF-8 con BOM', () => {
      expect(
        validarArchivoDocumento(archivo('datos.csv', CONTENIDO_CSV_UTF8_BOM))
          .tipo,
      ).toBe('csv');
    });

    it('acepta un CSV en Windows-1252, el que guarda Excel en español', () => {
      expect(
        validarArchivoDocumento(
          archivo('datos.csv', CONTENIDO_CSV_WINDOWS_1252),
        ).tipo,
      ).toBe('csv');
    });

    it('decide por la extensión en mayúsculas igual que en minúsculas', () => {
      expect(
        validarArchivoDocumento(archivo('ACTA.DOCX', CONTENIDO_DOCX)).tipo,
      ).toBe('docx');
    });

    // El MIME del cliente no cuenta fuera del PDF: Windows informa a menudo
    // un CSV como application/vnd.ms-excel, y se guarda el de la tabla.
    it('ignora el MIME que declara el cliente en los tipos que no son PDF', () => {
      const definicion = validarArchivoDocumento(
        archivo('datos.csv', CONTENIDO_CSV_UTF8, 'application/vnd.ms-excel'),
      );
      expect(definicion.mimeType).toBe('text/csv');
    });
  });

  describe('rechazos', () => {
    it('rechaza la ausencia de archivo', () => {
      expect(() => validarArchivoDocumento(undefined)).toThrow(
        ArchivoInvalidoException,
      );
    });

    it('rechaza una extensión fuera de la tabla', () => {
      expect(
        motivo(() =>
          validarArchivoDocumento(archivo('notas.txt', CONTENIDO_CSV_UTF8)),
        ),
      ).toBe('El archivo debe ser PDF, Word (.docx), Excel (.xlsx) o CSV');
    });

    it('rechaza una extensión que no coincide con el contenido (PDF con extensión .xlsx)', () => {
      expect(
        motivo(() =>
          validarArchivoDocumento(archivo('libro.xlsx', CONTENIDO_PDF)),
        ),
      ).toMatch(/extensión \.xlsx no coincide con el contenido.*un PDF/);
    });

    it('rechaza un Word con extensión de Excel', () => {
      expect(
        motivo(() =>
          validarArchivoDocumento(archivo('libro.xlsx', CONTENIDO_DOCX)),
        ),
      ).toMatch(/extensión \.xlsx no coincide.*Word \(\.docx\)/);
    });

    it('rechaza un .exe renombrado a .docx', () => {
      expect(
        motivo(() =>
          validarArchivoDocumento(archivo('acta.docx', CONTENIDO_EJECUTABLE)),
        ),
      ).toMatch(/no coincide con el contenido.*programa ejecutable/);
    });

    it('rechaza un .exe renombrado a .csv', () => {
      expect(
        motivo(() =>
          validarArchivoDocumento(archivo('datos.csv', CONTENIDO_EJECUTABLE)),
        ),
      ).toMatch(/programa ejecutable/);
    });

    it('rechaza un .exe renombrado a .pdf con el mensaje de siempre', () => {
      expect(
        motivo(() =>
          validarArchivoDocumento(
            archivo('informe.pdf', CONTENIDO_EJECUTABLE, 'application/pdf'),
          ),
        ),
      ).toBe('El contenido del archivo no corresponde a un PDF válido');
    });

    it.each(['informe.pdf', 'acta.docx', 'libro.xlsx', 'datos.csv'])(
      'rechaza %s vacío',
      (nombre) => {
        expect(
          motivo(() =>
            validarArchivoDocumento(
              archivo(nombre, Buffer.alloc(0), 'application/pdf'),
            ),
          ),
        ).toBe('El archivo está vacío');
      },
    );

    it.each([
      ['.docm', 'acta.docm', /Word con macros \(\.docm\).*\.docx/],
      ['.xlsm', 'libro.xlsm', /Excel con macros \(\.xlsm\).*\.xlsx/],
      ['.dotm', 'plantilla.dotm', /macros.*\.docx/],
      ['.xltm', 'plantilla.xltm', /macros.*\.xlsx/],
    ])('rechaza %s por admitir macros', (_extension, nombre, esperado) => {
      expect(
        motivo(() => validarArchivoDocumento(archivo(nombre, CONTENIDO_DOCX))),
      ).toMatch(esperado);
    });

    it('rechaza .doc y sugiere guardarlo como .docx', () => {
      expect(
        motivo(() =>
          validarArchivoDocumento(archivo('acta.doc', CONTENIDO_PDF)),
        ),
      ).toBe(
        'El formato .doc (Word 97-2003) no se admite. Guárdelo como documento de Word (.docx) y vuelva a cargarlo.',
      );
    });

    it('rechaza .xls y sugiere guardarlo como .xlsx', () => {
      expect(
        motivo(() =>
          validarArchivoDocumento(archivo('libro.xls', CONTENIDO_PDF)),
        ),
      ).toBe(
        'El formato .xls (Excel 97-2003) no se admite. Guárdelo como libro de Excel (.xlsx) y vuelva a cargarlo.',
      );
    });

    it('rechaza un ZIP sin [Content_Types].xml', () => {
      const sinTipos = crearZip(
        ENTRADAS_DOCX.filter((e) => e.nombre !== '[Content_Types].xml'),
      );
      expect(
        motivo(() => validarArchivoDocumento(archivo('acta.docx', sinTipos))),
      ).toBe(
        'El contenido del archivo no corresponde a un documento Word (.docx) válido',
      );
    });

    it('rechaza un ZIP con vbaProject.bin aunque tenga extensión .docx', () => {
      const conMacros = crearZip([
        ...ENTRADAS_DOCX,
        { nombre: 'word/vbaProject.bin', contenido: Buffer.from([1, 2, 3]) },
      ]);
      expect(
        motivo(() => validarArchivoDocumento(archivo('acta.docx', conMacros))),
      ).toMatch(/contiene macros/);
    });

    it('rechaza un .xlsx con hojas de macros de Excel 4', () => {
      const conMacros = crearZip([
        ...ENTRADAS_XLSX,
        { nombre: 'xl/macrosheets/sheet1.xml', contenido: '<x/>' },
      ]);
      expect(
        motivo(() => validarArchivoDocumento(archivo('libro.xlsx', conMacros))),
      ).toMatch(/contiene macros/);
    });

    it('rechaza un ZIP cualquiera con extensión .xlsx', () => {
      const zip = crearZip([{ nombre: 'foto.jpg', contenido: 'no es Excel' }]);
      expect(
        motivo(() => validarArchivoDocumento(archivo('libro.xlsx', zip))),
      ).toMatch(/no corresponde a un documento Excel \(\.xlsx\) válido/);
    });

    it('rechaza un .docx truncado (directorio central ausente)', () => {
      const truncado = CONTENIDO_DOCX.subarray(0, CONTENIDO_DOCX.length - 40);
      expect(
        motivo(() => validarArchivoDocumento(archivo('acta.docx', truncado))),
      ).toBe('El archivo Word (.docx) está dañado o incompleto');
    });

    it('rechaza un .xlsx en el formato antiguo de Office o cifrado', () => {
      const ole = Buffer.from([
        0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0,
      ]);
      expect(
        motivo(() => validarArchivoDocumento(archivo('libro.xlsx', ole))),
      ).toMatch(/formato antiguo de Office o protegido con contraseña.*\.xlsx/);
    });

    it('rechaza un CSV con bytes NUL', () => {
      const conNul = Buffer.from('a;b\n1;\u00002\n', 'utf8');
      expect(
        motivo(() => validarArchivoDocumento(archivo('datos.csv', conNul))),
      ).toMatch(/bytes nulos/);
    });

    it('rechaza un CSV con bytes que ni UTF-8 ni Windows-1252 definen', () => {
      const raro = Buffer.from([0x61, 0x3b, 0x81, 0x0a]);
      expect(
        motivo(() => validarArchivoDocumento(archivo('datos.csv', raro))),
      ).toMatch(/codificación/);
    });

    it.each([
      ['informe.pdf', CONTENIDO_PDF],
      ['acta.docx', CONTENIDO_DOCX],
      ['datos.csv', CONTENIDO_CSV_UTF8],
    ])('rechaza %s sobre 40 MB', (nombre, base) => {
      const enorme = Buffer.concat([base, Buffer.alloc(TAMANO_MAXIMO_BYTES)]);
      expect(() =>
        validarArchivoDocumento(archivo(nombre, enorme, 'application/pdf')),
      ).toThrow(ArchivoDemasiadoGrandeException);
    });

    it('conserva la comprobación del MIME declarado para el PDF', () => {
      expect(
        motivo(() =>
          validarArchivoDocumento(
            archivo('informe.pdf', CONTENIDO_PDF, 'text/plain'),
          ),
        ),
      ).toBe('El archivo debe ser de tipo application/pdf');
    });
  });
});

describe('leerEntradasZip', () => {
  it('lee los nombres del directorio central sin descomprimir', () => {
    expect(leerEntradasZip(CONTENIDO_XLSX)).toEqual(
      ENTRADAS_XLSX.map((e) => e.nombre),
    );
  });

  it('devuelve null si el directorio central apunta fuera del archivo', () => {
    const roto = Buffer.from(CONTENIDO_DOCX);
    roto.writeUInt32LE(0xffff0000, roto.length - 6);
    expect(leerEntradasZip(roto)).toBeNull();
  });

  it('devuelve null si declara más entradas que el tope', () => {
    const roto = Buffer.from(CONTENIDO_DOCX);
    roto.writeUInt16LE(20_000, roto.length - 14);
    roto.writeUInt16LE(20_000, roto.length - 12);
    expect(leerEntradasZip(roto)).toBeNull();
  });

  it('devuelve null si lo descomprimido declarado supera el tope (bomba)', () => {
    const roto = Buffer.from(CONTENIDO_DOCX);
    const inicioDirectorio = roto.readUInt32LE(roto.length - 6);
    roto.writeUInt32LE(0xffffffff, inicioDirectorio + 24);
    expect(leerEntradasZip(roto)).toBeNull();
  });
});

describe('sanearNombreOriginal', () => {
  const docx = TIPOS_ARCHIVO_PERMITIDOS.docx;

  it('quita carpetas de Windows y de Unix', () => {
    expect(sanearNombreOriginal('C:\\Users\\ana\\..\\acta.docx', docx)).toBe(
      'acta.docx',
    );
    expect(sanearNombreOriginal('../../etc/acta.docx', docx)).toBe('acta.docx');
  });

  it('quita controles y caracteres que Windows no admite, y conserva las tildes', () => {
    expect(sanearNombreOriginal('Acta\r\n "sesión" <1>|?.docx', docx)).toBe(
      'Acta sesión 1.docx',
    );
  });

  it('pone la extensión de la tabla en minúsculas', () => {
    expect(sanearNombreOriginal('ACTA.DOCX', docx)).toBe('ACTA.docx');
  });

  it('recurre a "documento" si no queda nada', () => {
    expect(sanearNombreOriginal('...docx', docx)).toBe('documento.docx');
  });

  it('limita el largo a 255 caracteres con la extensión incluida', () => {
    const nombre = sanearNombreOriginal(`${'a'.repeat(400)}.docx`, docx);
    expect(nombre).toHaveLength(255);
    expect(nombre.endsWith('.docx')).toBe(true);
  });
});

describe('decodificarNombreMultipart', () => {
  it('recupera las tildes que Multer entrega como latin1', () => {
    const comoLlega = Buffer.from('Acta de sesión año.docx', 'utf8').toString(
      'latin1',
    );
    expect(decodificarNombreMultipart(comoLlega)).toBe(
      'Acta de sesión año.docx',
    );
  });

  it('deja intacto un nombre ASCII', () => {
    expect(decodificarNombreMultipart('informe-2026.pdf')).toBe(
      'informe-2026.pdf',
    );
  });

  it('deja intacto un nombre que ya llega en Unicode', () => {
    expect(decodificarNombreMultipart('Acta de sesión – final.docx')).toBe(
      'Acta de sesión – final.docx',
    );
  });

  it('deja intacto un latin1 que no es UTF-8 válido', () => {
    expect(decodificarNombreMultipart('año.csv')).toBe('año.csv');
  });

  it('se aplica al sanear el nombre original', () => {
    const comoLlega = Buffer.from('Acta de sesión.docx', 'utf8').toString(
      'latin1',
    );
    expect(sanearNombreOriginal(comoLlega, TIPOS_ARCHIVO_PERMITIDOS.docx)).toBe(
      'Acta de sesión.docx',
    );
  });
});

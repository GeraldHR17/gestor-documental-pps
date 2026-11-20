// src/publico/portal-publico.controller.spec.ts
//
// Entrega pública según el tipo de archivo. Las reglas de visibilidad
// (solo PUBLICADO, versión vigente, cadena de categorías activa,
// Participación ciudadana excluida) viven en el servicio y se prueban en
// portal-publico.service.spec.ts; aquí se comprueba que el controlador las
// sigue aplicando ANTES de tocar el disco, para todos los tipos.

import { Readable } from 'node:stream';

import { RecursoPublicoNoDisponibleException } from '../comun/excepciones/excepciones-portal-publico';
import {
  TIPOS_ARCHIVO_PERMITIDOS,
  type TipoArchivo,
} from '../documentos/tipos-archivo';
import { PortalPublicoController } from './portal-publico.controller';

function montar(tipo: TipoArchivo, titulo = 'Presupuesto 2026') {
  const servicio = {
    resolverArchivoPublico: jest.fn().mockResolvedValue({
      tituloDocumento: titulo,
      hashArchivo: 'f'.repeat(64),
      nombreArchivoOriginal: `original${TIPOS_ARCHIVO_PERMITIDOS[tipo].extension}`,
      tamanoBytes: 9,
      mimeType: TIPOS_ARCHIVO_PERMITIDOS[tipo].mimeType,
      rutaArchivo: `documentos/x${TIPOS_ARCHIVO_PERMITIDOS[tipo].extension}`,
    }),
    abrirArchivo: jest.fn().mockResolvedValue(Readable.from(['contenido'])),
  };
  const controlador = new PortalPublicoController(servicio as never);
  const cabeceras: Record<string, unknown> = {};
  const respuesta = {
    setHeader: jest.fn((nombre: string, valor: unknown) => {
      cabeceras[nombre] = valor;
    }),
    status: jest.fn(),
  };
  const peticion = { headers: {} };
  return { controlador, servicio, respuesta, cabeceras, peticion };
}

describe('PortalPublicoController › entrega del archivo', () => {
  it('abre el PDF en el navegador desde visualizar, como antes', async () => {
    const { controlador, peticion, respuesta, cabeceras } = montar('pdf');

    await controlador.visualizar(1, peticion as never, respuesta as never);

    expect(cabeceras['Content-Type']).toBe('application/pdf');
    expect(cabeceras['Content-Disposition']).toMatch(
      /^inline; filename="Presupuesto 2026\.pdf"/,
    );
    expect(cabeceras['X-Content-Type-Options']).toBe('nosniff');
  });

  it.each(['docx', 'xlsx', 'csv'] as const)(
    'entrega un %s como descarga aun desde visualizar, con la extensión de la tabla',
    async (tipo) => {
      const { controlador, peticion, respuesta, cabeceras } = montar(tipo);
      const { extension, mimeType } = TIPOS_ARCHIVO_PERMITIDOS[tipo];

      await controlador.visualizar(1, peticion as never, respuesta as never);

      expect(cabeceras['Content-Type']).toBe(mimeType);
      expect(cabeceras['Content-Disposition']).toBe(
        `attachment; filename="Presupuesto 2026${extension}"; filename*=UTF-8''${encodeURIComponent(`Presupuesto 2026${extension}`)}`,
      );
      expect(cabeceras['X-Content-Type-Options']).toBe('nosniff');
    },
  );

  it.each(['pdf', 'docx', 'xlsx', 'csv'] as const)(
    'descarga un %s como attachment',
    async (tipo) => {
      const { controlador, peticion, respuesta, cabeceras } = montar(tipo);

      await controlador.descargar(1, peticion as never, respuesta as never);

      expect(cabeceras['Content-Disposition']).toMatch(/^attachment;/);
    },
  );

  it.each(['pdf', 'docx', 'xlsx', 'csv'] as const)(
    'no abre el disco si un %s no es público (404 único)',
    async (tipo) => {
      const { controlador, servicio, peticion, respuesta } = montar(tipo);
      servicio.resolverArchivoPublico.mockRejectedValueOnce(
        new RecursoPublicoNoDisponibleException(),
      );

      await expect(
        controlador.descargar(1, peticion as never, respuesta as never),
      ).rejects.toBeInstanceOf(RecursoPublicoNoDisponibleException);
      expect(servicio.abrirArchivo).not.toHaveBeenCalled();
    },
  );
});

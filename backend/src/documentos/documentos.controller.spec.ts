// src/documentos/documentos.controller.spec.ts
//
// Cabeceras de entrega del archivo según su tipo: el PDF se sigue
// mostrando en el navegador como antes; Word, Excel y CSV salen siempre
// como descarga, también cuando se pide `visualizar`, y con nosniff.

import { StreamableFile } from '@nestjs/common';
import { Readable } from 'node:stream';

import type { PayloadJwt } from '../autenticacion/estrategias/jwt.strategy';
import { DocumentosController } from './documentos.controller';
import { TIPOS_ARCHIVO_PERMITIDOS, type TipoArchivo } from './tipos-archivo';

const USUARIO: PayloadJwt = {
  idUsuario: 1,
  idRol: 2,
  nombreRol: 'Administrador',
  permisos: ['documentos.consultar'],
};

function montar(tipo: TipoArchivo, nombre: string) {
  const versionesService = {
    obtenerArchivo: jest.fn().mockResolvedValue({
      contenido: Readable.from(['contenido']),
      nombreArchivoOriginal: nombre,
      tamanoBytes: 9,
      mimeType: TIPOS_ARCHIVO_PERMITIDOS[tipo].mimeType,
      numeroVersion: 1,
    }),
  };
  const controlador = new DocumentosController(
    {} as never,
    versionesService as never,
  );
  const cabeceras: Record<string, unknown> = {};
  const respuesta = {
    setHeader: jest.fn((nombreCabecera: string, valor: unknown) => {
      cabeceras[nombreCabecera] = valor;
    }),
  };
  return { controlador, versionesService, respuesta, cabeceras };
}

describe('DocumentosController › entrega del archivo', () => {
  it('muestra el PDF en el navegador desde visualizar, como antes', async () => {
    const { controlador, respuesta, cabeceras } = montar('pdf', 'informe.pdf');

    const resultado = await controlador.visualizar(
      1,
      {},
      USUARIO,
      respuesta as never,
    );

    expect(resultado).toBeInstanceOf(StreamableFile);
    expect(cabeceras['Content-Type']).toBe('application/pdf');
    expect(cabeceras['Content-Disposition']).toMatch(
      /^inline; filename="informe\.pdf"/,
    );
    expect(cabeceras['X-Content-Type-Options']).toBe('nosniff');
    expect(cabeceras['Cache-Control']).toBe('private, no-store');
  });

  it('descarga el PDF desde descargar y registra la descarga', async () => {
    const { controlador, versionesService, respuesta, cabeceras } = montar(
      'pdf',
      'informe.pdf',
    );

    await controlador.descargar(1, {}, USUARIO, respuesta as never);

    expect(cabeceras['Content-Disposition']).toMatch(/^attachment;/);
    expect(versionesService.obtenerArchivo).toHaveBeenCalledWith(
      1,
      undefined,
      USUARIO,
      true,
    );
  });

  it.each([
    ['docx', 'Acta de sesión.docx'],
    ['xlsx', 'Presupuesto.xlsx'],
    ['csv', 'datos.csv'],
  ] as const)(
    'entrega un %s como descarga aun desde visualizar, con su MIME y nosniff',
    async (tipo, nombre) => {
      const { controlador, versionesService, respuesta, cabeceras } = montar(
        tipo,
        nombre,
      );

      await controlador.visualizar(1, {}, USUARIO, respuesta as never);

      expect(cabeceras['Content-Type']).toBe(
        TIPOS_ARCHIVO_PERMITIDOS[tipo].mimeType,
      );
      expect(cabeceras['Content-Disposition']).toMatch(
        /^attachment; filename="/,
      );
      expect(cabeceras['Content-Disposition']).toContain(
        `filename*=UTF-8''${encodeURIComponent(nombre)}`,
      );
      expect(cabeceras['X-Content-Type-Options']).toBe('nosniff');
      // El visor no audita: abrir la URL no cuenta como descarga registrada.
      expect(versionesService.obtenerArchivo).toHaveBeenCalledWith(
        1,
        undefined,
        USUARIO,
        false,
      );
    },
  );
});

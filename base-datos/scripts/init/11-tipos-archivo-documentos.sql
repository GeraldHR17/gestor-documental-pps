-- base-datos/scripts/init/11-tipos-archivo-documentos.sql
--
-- El cliente mysql del contenedor usa latin1 por defecto al ejecutar los
-- scripts de init; sin esta linea, todo texto acentuado queda con doble
-- codificacion en la base.
SET NAMES utf8mb4;
USE gestor_documental_pps;

-- ============================================================
-- 11-TIPOS-ARCHIVO-DOCUMENTOS.SQL
-- Desde esta version un documento admite PDF, Word (.docx), Excel
-- (.xlsx) y CSV. El tipo de cada version ya lo guarda la columna
-- versiones_documentos.mime_type (NOT NULL, por defecto
-- 'application/pdf'), asi que NO se agrega ninguna columna: el backend
-- deduce el tipo del MIME con la tabla de backend/src/documentos/
-- tipos-archivo.ts. Lo unico que impedia guardar los otros tipos era el
-- CHECK chk_versiones_mime de 01-esquema.sql, que solo aceptaba
-- 'application/pdf'. Esta migracion:
--
--   1. Reemplaza ese CHECK por uno que acepta los cuatro MIME de la
--      tabla, solo si el CHECK actual no los acepta ya.
--   2. No modifica ninguna fila: las versiones existentes son todas
--      'application/pdf' (el CHECK anterior no permitia otra cosa) y
--      siguen siendolo. Al final muestra el conteo por MIME para
--      comprobarlo.
--
-- Es idempotente: una segunda ejecucion encuentra el CHECK nuevo y no
-- ejecuta ningun ALTER. Las sentencias se arman con PREPARE porque el SQL
-- plano no tiene IF.
--
-- La aplica el usuario administrativo con preparar-base-datos.ps1
-- -SoloScripts: el usuario de la aplicacion no tiene privilegios DDL y
-- no los necesita despues.
--
-- Compatibilidad hacia atras: el CHECK nuevo acepta todo lo que aceptaba
-- el anterior, y la columna conserva su valor por defecto, asi que el
-- backend anterior sigue funcionando sobre la base migrada.
-- ============================================================

SET @migracion_11_mime_nuevos = (
    SELECT COUNT(*)
      FROM information_schema.TABLE_CONSTRAINTS t
      JOIN information_schema.CHECK_CONSTRAINTS c
        ON c.CONSTRAINT_SCHEMA = t.CONSTRAINT_SCHEMA
       AND c.CONSTRAINT_NAME = t.CONSTRAINT_NAME
     WHERE t.CONSTRAINT_SCHEMA = DATABASE()
       AND t.TABLE_NAME = 'versiones_documentos'
       AND t.CONSTRAINT_TYPE = 'CHECK'
       AND t.CONSTRAINT_NAME = 'chk_versiones_mime'
       AND c.CHECK_CLAUSE LIKE '%application/pdf%'
       AND c.CHECK_CLAUSE LIKE '%application/vnd.openxmlformats-officedocument.wordprocessingml.document%'
       AND c.CHECK_CLAUSE LIKE '%application/vnd.openxmlformats-officedocument.spreadsheetml.sheet%'
       AND c.CHECK_CLAUSE LIKE '%text/csv%'
);

SET @migracion_11_mime_existe = (
    SELECT COUNT(*)
      FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'versiones_documentos'
       AND CONSTRAINT_TYPE = 'CHECK'
       AND CONSTRAINT_NAME = 'chk_versiones_mime'
);

-- --------------------------------------------------------
-- 1. Quitar el CHECK anterior (solo si existe y no es el nuevo)
-- --------------------------------------------------------
SET @migracion_11_sentencia = IF(
    @migracion_11_mime_existe > 0 AND @migracion_11_mime_nuevos = 0,
    'ALTER TABLE versiones_documentos DROP CHECK chk_versiones_mime',
    'DO 0'
);
PREPARE sentencia_quitar_check FROM @migracion_11_sentencia;
EXECUTE sentencia_quitar_check;
DEALLOCATE PREPARE sentencia_quitar_check;

-- --------------------------------------------------------
-- 2. Crear el CHECK con los cuatro MIME (solo si falta)
-- --------------------------------------------------------
-- Misma lista que TIPOS_ARCHIVO_PERMITIDOS en
-- backend/src/documentos/tipos-archivo.ts. MySQL valida las filas
-- existentes al crearlo: si alguna tuviera otro MIME, el ALTER falla y
-- preparar-base-datos.ps1 no registra el script.
SET @migracion_11_sentencia = IF(
    @migracion_11_mime_nuevos = 0,
    'ALTER TABLE versiones_documentos ADD CONSTRAINT chk_versiones_mime CHECK (mime_type IN (''application/pdf'', ''application/vnd.openxmlformats-officedocument.wordprocessingml.document'', ''application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'', ''text/csv''))',
    'DO 0'
);
PREPARE sentencia_crear_check FROM @migracion_11_sentencia;
EXECUTE sentencia_crear_check;
DEALLOCATE PREPARE sentencia_crear_check;

-- --------------------------------------------------------
-- 3. Comprobacion (solo lectura)
-- --------------------------------------------------------
SELECT IF(@migracion_11_mime_nuevos > 0,
          'Migracion 11: el CHECK ya admitia los cuatro tipos; no se cambio nada.',
          'Migracion 11: CHECK chk_versiones_mime ampliado a PDF, Word, Excel y CSV.')
       AS resultado_migracion_11;

SELECT mime_type, COUNT(*) AS versiones
  FROM versiones_documentos
 GROUP BY mime_type;

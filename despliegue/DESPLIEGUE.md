# Guía de despliegue — Muni Data

Sistema Integral de Gestión Documental y Portal de Transparencia Municipal
de la Municipalidad de Palmares.

Esta guía describe el despliegue completo en la máquina virtual Windows que
ya ejecuta Apache con WordPress y otros sistemas municipales. Está escrita
para ejecutarse de principio a fin por sesión remota, sin asistencia de
terceros: cada comando se puede copiar y pegar tal como aparece.

**Arquitectura objetivo**

| Componente | Cómo corre |
| --- | --- |
| Frontend (Vue) | Archivos estáticos servidos por Apache en `/munipalmares/wp-munidata/` |
| Backend (NestJS) | Servicio de Windows `MuniData-API`, escuchando solo en `127.0.0.1:3100` |
| API pública | Apache hace proxy de `/munipalmares/wp-munidata/api/` hacia el backend |
| Base de datos | MySQL 8 como servicio de Windows en la misma máquina |
| HTTPS | Lo resuelve Apache; el backend nunca habla TLS |

El frontend y la API comparten origen. Eso no es un detalle: es lo que hace
que no haya CORS y que la cookie `httpOnly` del refresh token funcione sin
tratamiento de terceros.

> **Antes de empezar.** Todos los scripts aceptan `-Simular`, que imprime
> lo que harían sin ejecutar nada. Si alguna vez duda de qué va a pasar,
> agregue `-Simular` y léalo primero.

---

## 1. Requisitos previos

Ejecute primero la comprobación automática desde la carpeta del
repositorio:

```
powershell -ExecutionPolicy Bypass -File .\despliegue\verificar-requisitos.ps1
```

Si conoce la ruta de Apache, páselas para que también revise los módulos:

```
powershell -ExecutionPolicy Bypass -File .\despliegue\verificar-requisitos.ps1 -RutaHttpd "C:\Apache24\bin\httpd.exe"
```

El script informa cada requisito como **OK**, **AVISO** o **FALTA**, y
termina con código 1 si falta algo. No instala nada.

### 1.1 Node.js (versión LTS)

Descargue el instalador MSI de 64 bits de <https://nodejs.org/es> e
instálelo con las opciones por defecto. Se requiere la versión 22 o
superior: es lo que declaran los `package.json` del backend (`>=22`) y del
frontend (`^22.18.0` o `>=24.12.0`). `verificar-requisitos.ps1` da por buena
la 20: no se fíe de ese OK e instale la 22 o una posterior.

```
node --version
npm --version
```

### 1.2 Git para Windows

Desde <https://git-scm.com/download/win>, opciones por defecto.

```
git --version
```

### 1.3 NSSM

NSSM es lo que convierte el proceso de Node en un servicio de Windows. Es
la misma herramienta que ya usan los otros sistemas de la VM.

1. Descargue el ZIP de <https://nssm.cc/download>.
2. Copie `win64\nssm.exe` a una carpeta estable, por ejemplo
   `C:\herramientas\nssm.exe`.
3. Agregue esa carpeta al `PATH` del sistema, o pase `-RutaNssm` a los
   scripts que lo necesiten.

```
nssm version
```

### 1.4 MySQL 8

Si la VM ya tiene MySQL instalado, basta con comprobar que el servicio
corre y que las herramientas de línea de comandos están accesibles.

```
Get-Service | Where-Object { $_.Name -match 'mysql' }
mysql --version
mysqldump --version
```

Si `mysql` o `mysqldump` no se encuentran, agregue al `PATH` la carpeta
`bin` de MySQL (habitualmente `C:\Program Files\MySQL\MySQL Server 8.0\bin`).

Si MySQL no está instalado, use el instalador de
<https://dev.mysql.com/downloads/installer/>, elija *Server only*,
configúrelo como servicio de arranque automático y guarde la contraseña de
`root` en un lugar seguro: la necesitará una sola vez, en el paso 3.2.

---

## 2. Reconocimiento previo (solo lectura)

Antes de cambiar nada conviene mirar. **Ninguno de los comandos de esta
sección modifica el sistema**: todos leen. El objetivo es llegar al
despliegue sabiendo qué hay, en vez de descubrirlo a mitad de camino.

Esta VM no está vacía: Apache ya sirve WordPress y otros sistemas
municipales, y hay procesos escuchando en los puertos **3000, 3306, 7070,
8081, 8082, 9002 y 9090**. Muni Data usa el **3100** precisamente para no
chocar con ninguno.

> **Nada de lo que ya está configurado se modifica.** En particular, el
> servicio de MySQL escucha en `0.0.0.0:3306`, lo cual no es ideal pero lo
> dejó otro sistema que depende de ello: **no se cambia**. Muni Data se
> conecta por `127.0.0.1` y su usuario de base de datos solo existe para
> `localhost` y `127.0.0.1`, nunca para `%`, así que ese `0.0.0.0` no le
> añade exposición. Los puertos de los otros sistemas tampoco se tocan.

### 2.1 Módulos de Apache cargados

```
C:\Apache24\bin\httpd.exe -M
```

Deben aparecer `proxy_module`, `proxy_http_module`, `rewrite_module` y
`headers_module`. Anote cuáles faltan.

### 2.2 Qué dice la configuración actual

```
Select-String -Path C:\Apache24\conf\httpd.conf -Pattern '^\s*#?\s*LoadModule\s+(proxy|proxy_http|rewrite|headers)_module'
Select-String -Path C:\Apache24\conf\httpd.conf -Pattern '^\s*DocumentRoot'
Select-String -Path C:\Apache24\conf\*.conf, C:\Apache24\conf\extra\*.conf -Pattern 'ProxyPass|AllowOverride|Include ' -ErrorAction SilentlyContinue
```

La primera línea muestra si los `LoadModule` están comentados o activos.
La tercera dice si ya existe algún `ProxyPass` (para no duplicar rutas) y
con qué valor está `AllowOverride`, del que depende que el `.htaccess` del
frontend se aplique.

### 2.3 La carpeta de destino

```
Test-Path C:\Apache24\htdocs\munipalmares\wp-munidata
Get-ChildItem C:\Apache24\htdocs\munipalmares -ErrorAction SilentlyContinue
Get-ChildItem C:\Apache24\htdocs\munipalmares\wp-munidata -Force -ErrorAction SilentlyContinue
```

Lo que se busca saber es si la carpeta ya existe y qué contiene. `-Force`
es necesario para ver los archivos que empiezan por punto.

`desplegar.ps1` **se niega a publicar** si esa carpeta tiene contenido y
no lleva el archivo marcador `.munidata-despliegue`, precisamente para no
borrar la carpeta de otro sistema por una ruta mal escrita. Si contiene
algo que no es de Muni Data, no la fuerce: revise la ruta.

### 2.4 Puertos y servicios

```
Get-NetTCPConnection -State Listen | Sort-Object LocalPort | Select-Object LocalAddress, LocalPort, OwningProcess
Get-NetTCPConnection -LocalPort 3100 -State Listen -ErrorAction SilentlyContinue
Get-Service | Where-Object { $_.Name -match 'Apache|mysql|nssm' }
```

El puerto 3100 debe aparecer libre. Si estuviera ocupado, elija otro y
cámbielo en los tres sitios que indica la sección 10.4.

### 2.5 Comprobación automática

Todo lo anterior, más Node, Git, NSSM y el cliente de MySQL, lo revisa de
una vez:

```
powershell -ExecutionPolicy Bypass -File .\despliegue\verificar-requisitos.ps1 -RutaHttpd "C:\Apache24\bin\httpd.exe"
```

Ese script también **imprime la ruta exacta de `nssm.exe` y de
`mysql.exe` aunque no estén en el `PATH`**, lista para pasarla por
parámetro. En esta VM ambos están fuera del `PATH`, así que esa salida
ahorra buscarlos a mano.

### 2.6 Habilitar los módulos que falten

Solo si el paso 2.1 mostró alguno ausente.

**Primero, copia de seguridad.** Si Apache no arranca después del cambio,
esto es lo que permite volver atrás:

```
Copy-Item C:\Apache24\conf\httpd.conf "C:\Apache24\conf\httpd.conf.respaldo-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
```

Edite el archivo y quite el `#` del inicio de las líneas que falten:

```
notepad C:\Apache24\conf\httpd.conf
```

```
LoadModule proxy_module modules/mod_proxy.so
LoadModule proxy_http_module modules/mod_proxy_http.so
LoadModule rewrite_module modules/mod_rewrite.so
LoadModule headers_module modules/mod_headers.so
```

**Valide la sintaxis antes de reiniciar.** Este paso no es opcional: si
`httpd -t` falla y usted reinicia de todos modos, Apache no arranca y se
cae WordPress junto con todo lo demás que sirve esta VM.

```
C:\Apache24\bin\httpd.exe -t
```

Debe responder `Syntax OK`. **Solo entonces**:

```
Restart-Service -Name Apache2.4
```

Y confirme que quedaron cargados:

```
C:\Apache24\bin\httpd.exe -M
```

Si algo salió mal, restaure el respaldo, valide y reinicie:

```
Copy-Item "C:\Apache24\conf\httpd.conf.respaldo-<marca>" C:\Apache24\conf\httpd.conf -Force
C:\Apache24\bin\httpd.exe -t
Restart-Service -Name Apache2.4
```

---

## 3. Orden de ejecución el día del despliegue

Los pasos van en este orden porque cada uno depende del anterior. Anote la
hora de inicio: si algo sale mal, los registros de esa franja son lo
primero que hay que leer.

### 3.1 Obtener el código

```
New-Item -ItemType Directory -Path C:\munidata -Force
cd C:\munidata
git clone https://github.com/GeraldHR17/gestor-documental-pps.git
cd gestor-documental-pps
```

Si el repositorio ya está clonado:

```
cd C:\munidata\gestor-documental-pps
git pull
```

Cuando el repositorio sea privado, `git clone` y `git pull` pedirán
credenciales: vea la sección 12 antes del despliegue.

> El repositorio queda en `C:\munidata\gestor-documental-pps`, dentro de
> la carpeta de datos pero separado de ella: el repositorio es código
> fuente, y `C:\munidata\backend`, `C:\munidata\config`,
> `C:\munidata\storage`, `C:\munidata\registros` y
> `C:\munidata\respaldos` guardan lo que se ejecuta y los datos. Los
> scripts de despliegue no tocan nunca la carpeta del repositorio.

### 3.2 Preparar la base de datos

```
powershell -ExecutionPolicy Bypass -File .\despliegue\preparar-base-datos.ps1
```

Le pedirá, sin mostrar lo que escribe:

1. La contraseña de `root` en MySQL.
2. Una contraseña **nueva** para el usuario `munidata_app`, dos veces.
   Mínimo 12 caracteres, sin comillas simples ni barras invertidas.
   **Anótela**: la necesitará en el paso 3.4.

**Qué esperar.** El script crea la base `munidata` con `utf8mb4`, crea el
usuario `munidata_app` con privilegios `SELECT, INSERT, UPDATE, DELETE`
solo sobre esa base, y aplica los scripts SQL numerados. Al terminar
imprime un resumen parecido a:

```
  Scripts aplicados ahora : 9
  Roles                   : 3
  Permisos                : 10
  Categorias ITSP         : 17
  Tipos de documento      : 30
  Usuarios                : 0
```

**`Usuarios: 0` es lo correcto.** El script
`06-usuario-superadministrador.sql` se omite a propósito: crea una cuenta
con la contraseña publicada en el script 06. El administrador inicial se
crea en el paso 3.6 con una contraseña que solo usted conoce.

El script es idempotente. Lleva una tabla `scripts_aplicados` dentro de la
propia base, así que volver a ejecutarlo solo aplica los scripts nuevos.

### 3.3 Primera ejecución del despliegue

En esta VM, Apache está instalado en `C:\Apache24`, así que `htdocs` es
`C:\Apache24\htdocs`. Puede confirmarlo con:

```
Select-String -Path C:\Apache24\conf\httpd.conf -Pattern '^\s*DocumentRoot'
```

**En esta VM `nssm.exe` está instalado pero NO en el `PATH`**, así que hay
que pasar su ruta con `-RutaNssm`. La obtiene del paso 2.5: cuando
`verificar-requisitos.ps1` lo localiza, imprime el parámetro ya armado
(`-> pase: -RutaNssm "..."`). Si no lo localizó:

```
Get-ChildItem C:\ -Filter nssm.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
```

**Abra PowerShell como administrador** (crea un servicio y escribe en el
registro) y ejecute, con la ruta real de NSSM:

```
powershell -ExecutionPolicy Bypass -File .\despliegue\desplegar.ps1 -RutaHtdocs "C:\Apache24\htdocs" -RutaNssm "C:\tools\nssm.exe"
```

El script comprueba las herramientas **antes** de crear nada, así que si
falta `-RutaNssm` se detiene en el primer paso y no deja ningún archivo a
medias: no hay nada que limpiar, solo repita el comando completo.

La primera vez el script crea `C:\munidata\config\.env.produccion`, genera
los secretos JWT y **se detiene con código 2**, pidiéndole que complete el
resto. Eso es lo esperado, no un error.

### 3.4 Completar las variables de entorno

```
notepad C:\munidata\config\.env.produccion
```

Reemplace **todos** los valores que empiezan por `CAMBIEME`:

| Variable | Qué poner |
| --- | --- |
| `BD_CONTRASENA` | La contraseña de `munidata_app` del paso 3.2 |
| `FRONTEND_URL` | La URL pública real, con la subruta y **sin barra final** |
| `SMTP_USER` | La cuenta de Gmail del proyecto |
| `SMTP_PASS` | La contraseña de aplicación, **sin espacios** |
| `SMTP_FROM` | La misma dirección que `SMTP_USER` |

Los dos secretos `JWT_*` ya están generados; no los toque.

**Sobre `SMTP_PASS`:** Google muestra la contraseña de aplicación en cuatro
grupos de cuatro letras (`xxxx xxxx xxxx xxxx`). Escríbala como una sola
palabra de 16 letras minúsculas. Debe ser una contraseña de aplicación, no
la contraseña de la cuenta: con la contraseña normal, Gmail responde
`534-5.7.9` y no envía nada.

No use comillas alrededor de ningún valor: en un archivo `.env` las
comillas viajan como parte del valor.

### 3.5 Ejecutar el despliegue de verdad

El mismo comando del paso 3.3, con el mismo `-RutaNssm`:

```
powershell -ExecutionPolicy Bypass -File .\despliegue\desplegar.ps1 -RutaHtdocs "C:\Apache24\htdocs" -RutaNssm "C:\tools\nssm.exe"
```

Ahora sí recorre todo: valida las variables, respalda lo que haya
publicado, compila el backend y el frontend, publica ambos, registra el
servicio `MuniData-API`, carga sus variables de entorno, lo arranca y
ejecuta la verificación.

**Qué esperar.** Termina con `DESPLIEGUE COMPLETADO`. Las pruebas que pasan
por Apache fallarán todavía, porque Apache no está configurado: eso se hace
en la sección 4.

Si el servicio no arranca:

```
Get-Content C:\munidata\registros\api-error.log -Tail 40
```

### 3.6 Crear el administrador inicial

```
powershell -ExecutionPolicy Bypass -File .\despliegue\crear-administrador.ps1
```

Pide correo, nombre completo y contraseña (dos veces, sin mostrarla). La
contraseña debe tener al menos 12 caracteres, con mayúscula, minúscula y
número, la misma política que aplica la interfaz.

El script es idempotente: si ya existe un usuario con ese correo, no
modifica nada.

### 3.7 Programar los respaldos

```
powershell -ExecutionPolicy Bypass -File .\despliegue\respaldar.ps1 -RegistrarTarea
```

Crea la tarea `MuniData-Respaldo-Diario`, que corre todos los días a las
02:30 como `SYSTEM`. Pedirá una vez la contraseña de `munidata_app` para
guardarla en un archivo de opciones con permisos restringidos: una tarea
programada no puede escribirla cada noche.

El script resuelve la ruta absoluta de `mysqldump.exe` y la deja escrita en
la línea de comandos de la tarea. Esto importa: `SYSTEM` solo ve el PATH de
máquina, y en esta VM `C:\Program Files\MySQL\MySQL Server 8.0\bin` no está
en el PATH, así que una tarea que invocara `mysqldump.exe` a secas fallaría
todas las noches. Si no logra encontrarlo, el script se detiene y lo dice;
en ese caso pase la ruta a mano:

```
powershell -ExecutionPolicy Bypass -File .\despliegue\respaldar.ps1 -RegistrarTarea -RutaMysqldump "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe"
```

Compruebe que funciona ejecutándola ahora mismo:

```
Start-ScheduledTask -TaskName 'MuniData-Respaldo-Diario'
Get-ScheduledTaskInfo -TaskName 'MuniData-Respaldo-Diario'
Get-ChildItem C:\munidata\respaldos
```

---

## 4. Configuración de Apache

Este es el único paso que toca un servicio compartido con WordPress.
Hágalo con calma y valide antes de reiniciar.

### 4.1 Copiar el archivo de configuración

```
Copy-Item .\despliegue\apache\munidata.conf C:\Apache24\conf\extra\munidata.conf
```

### 4.2 Ajustar las dos rutas

```
notepad C:\Apache24\conf\extra\munidata.conf
```

Busque las líneas marcadas con `AJUSTAR`:

1. El bloque `<Directory "C:/Apache24/htdocs/munipalmares/wp-munidata">`
   debe apuntar a la carpeta real donde se publicó el frontend. Las rutas
   de Apache se escriben con `/` incluso en Windows.
2. El puerto del `ProxyPass` (3100 por defecto) debe coincidir con `PUERTO`
   de `.env.produccion`.

> Si `httpd.conf` ya define un `<Directory>` para `htdocs` con
> `AllowOverride All`, no hace falta tocar nada más: el bloque de
> `munidata.conf` es más específico y gana. **No reemplace el bloque
> existente**, que es el que usa WordPress.

### 4.3 Incluir el archivo

Edite la configuración de Apache y agregue la línea de `Include` **dentro
del `<VirtualHost *:443>` que ya sirve HTTPS**:

```
Include conf/extra/munidata.conf
```

> **Solo en el `<VirtualHost *:443>`.** El sistema funciona únicamente por
> HTTPS: el puerto 80 sigue sirviendo el frontend de WordPress y los
> archivos estáticos, pero no la API. Si el `Include` se pusiera también
> en el `<VirtualHost *:80>`, la aplicación cargaría por HTTP y el inicio
> de sesión fallaría sin mensaje claro, porque la cookie del refresh token
> sale con `secure` y el navegador no la devuelve sobre HTTP (véase 10.3).
> Use siempre `https://` en `FRONTEND_URL` y al abrir la aplicación.

### 4.4 Validar y reiniciar

```
C:\Apache24\bin\httpd.exe -t
```

Debe responder `Syntax OK`. **Si no lo hace, no reinicie**: corrija primero.

```
Restart-Service -Name Apache2.4
```

El nombre del servicio puede variar. Para averiguarlo:

```
Get-Service | Where-Object { $_.Name -match 'apache|httpd' }
```

### 4.5 Verificar

```
powershell -ExecutionPolicy Bypass -File .\despliegue\verificar-despliegue.ps1 -UrlPublica "https://<host>/munipalmares/wp-munidata"
```

> **`<host>` y `<su-dominio>` son marcadores, en toda esta guía.** Los
> corchetes angulares no forman parte de la dirección: hay que sustituir
> todo el marcador, corchetes incluidos, por el nombre real del servidor.
> Si se copia la línea tal cual, `verificar-despliegue.ps1` lo detecta,
> responde «Reemplace el texto de ejemplo por la dirección real de la VM»
> y **sale con código 2 sin ejecutar ninguna comprobación**, para que no
> parezca un problema de Apache lo que es una dirección mal escrita. Lo
> mismo si la dirección no empieza por `https://`: la API solo se publica
> por HTTPS (sección 4.3).

Reemplace `<host>` por la dirección real de la VM, la misma que puso en
`FRONTEND_URL`. Ahora deberían pasar las diez comprobaciones.

### 4.6 Revertir el cambio de Apache

Si algo se rompió, comente la línea del paso 4.3:

```
# Include conf/extra/munidata.conf
```

Valide y reinicie:

```
C:\Apache24\bin\httpd.exe -t
Restart-Service -Name Apache2.4
```

Muni Data queda inaccesible, pero WordPress y los demás sistemas vuelven
exactamente al estado anterior. El servicio `MuniData-API` sigue corriendo
y no afecta a nada: solo escucha en loopback.

---

## 5. Variables de entorno de producción

Viven en `C:\munidata\config\.env.produccion`, fuera del repositorio y
fuera de `htdocs`. Esto último es deliberado: ninguna configuración de
Apache, por errónea que sea, puede servir ese archivo por HTTP.

La plantilla con los comentarios completos está en
`despliegue\.env.produccion.ejemplo`.

| Variable | Propósito | Quién la define |
| --- | --- | --- |
| **`NODE_ENV`** | Debe valer exactamente `production`. Activa `logging: false` en TypeORM, `secure: true` en la cookie del refresh y evita que el correo caiga en la cuenta de pruebas | La plantilla |
| `PUERTO` | Puerto local del backend | `desplegar.ps1` |
| **`HOST_ESCUCHA`** | `127.0.0.1`. Deja el puerto accesible solo desde la propia VM, de modo que el único camino a la API es Apache. **No lo cambie a `0.0.0.0`** | La plantilla |
| `CONFIAR_EN_PROXY` | `true`. Hace que Express lea `X-Forwarded-For/Proto`; sin esto la limitación de tasa agruparía a todos los usuarios como uno solo | La plantilla |
| **`FRONTEND_URL`** | URL pública con la subruta y **sin barra final**. Construye los enlaces de los correos y deriva el origen de CORS. Si queda en `localhost`, los enlaces de recuperación de contraseña no funcionan para nadie | Gerald |
| `BD_HOST`, `BD_PUERTO`, `BD_NOMBRE` | Conexión a MySQL | La plantilla |
| `BD_USUARIO` | `munidata_app`, nunca `root` | `preparar-base-datos.ps1` |
| `BD_CONTRASENA` | La definida en el paso 3.2 | Gerald |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Firman los tokens. 64 bytes aleatorios. Cambiarlos invalida todas las sesiones activas | `desplegar.ps1`, automático |
| `JWT_ACCESS_EXPIRATION`, `JWT_REFRESH_EXPIRATION` | Vida de cada token. `JWT_REFRESH_EXPIRATION` es además el límite absoluto de la sesión, contado desde el inicio de sesión: renovar el token no lo extiende. La plantilla de producción usa `2h`; el valor por defecto del código y de desarrollo es `8h` | La plantilla |
| `BCRYPT_SALT_ROUNDS` | `12`. No lo baje: es el valor con el que se generaron los hash existentes | La plantilla |
| `LOGIN_MAX_INTENTOS`, `LOGIN_BLOQUEO_MINUTOS` | Bloqueo por intentos fallidos | La plantilla |
| `TOKEN_RECUPERACION_EXPIRACION_MIN`, `TOKEN_VERIFICACION_EXPIRACION_HORAS` | Vigencia de los enlaces de los correos | La plantilla |
| **`RUTA_ALMACENAMIENTO`** | `C:\munidata\storage\documentos`. Está fuera de `htdocs` a propósito: no debe existir forma de descargar un PDF sin pasar por la API, que verifica permisos y registra la descarga | `desplegar.ps1` |
| `BITACORA_RETENCION_MESES` | `3`. La purga corre el día 1 de cada mes y el borrado es **físico, sin respaldo previo** | La plantilla |
| `SMTP_HOST`, `SMTP_PORT` | `smtp.gmail.com` y `587` (STARTTLS) | La plantilla |
| `SMTP_USER`, `SMTP_FROM` | La cuenta de Gmail del proyecto. Deben coincidir: Gmail reescribe el remitente a la cuenta autenticada salvo alias verificado | Gerald |
| **`SMTP_PASS`** | Contraseña de aplicación de 16 letras, **SIN ESPACIOS** | Gerald |

Para cambiar cualquier variable después del despliegue, edite el archivo y
vuelva a ejecutar `desplegar.ps1`: las variables se releen y se reescriben
en el servicio. Editar el archivo sin redesplegar no surte efecto, porque
el servicio las toma del registro de Windows, no del archivo.

---

## 6. Actualizaciones posteriores

```
cd C:\munidata\gestor-documental-pps
git pull
powershell -ExecutionPolicy Bypass -File .\despliegue\desplegar.ps1 -RutaHtdocs "C:\Apache24\htdocs" -RutaNssm "C:\tools\nssm.exe"
```

Si el repositorio ya es privado, `git pull` necesita credenciales: vea la
sección 12.

`desplegar.ps1` respalda lo que hay publicado antes de reemplazarlo, así
que siempre existe una versión a la que volver. No hace falta tocar Apache
otra vez.

Si la actualización trae scripts SQL nuevos, aplíquelos **antes** de
`desplegar.ps1` y con `-SoloScripts`:

```
powershell -ExecutionPolicy Bypass -File .\despliegue\preparar-base-datos.ps1 -SoloScripts
```

Aplicará solo los que falten, según la tabla `scripts_aplicados`.
`-SoloScripts` es importante en una base que ya está en uso: sin él, el
script pide una contraseña **nueva** para `munidata_app` y la cambia, y si
no se escribe exactamente la de `.env.produccion` el backend deja de
conectar. Con `-SoloScripts` no la pide ni la toca.

Si la base ya tiene datos y la tabla `scripts_aplicados` falta, está vacía
o tiene huecos, el script se detiene **sin hacer ningún cambio**. Vea la
sección 6.1.

### 6.1 Actualización sobre datos reales

Es el procedimiento para cualquier actualización que traiga scripts SQL
nuevos sobre la base que ya está en uso. La primera fue la de los códigos
automáticos de categoría (`10-codigos-categorias-autogenerados.sql`). El
orden no se altera:

**respaldo → `git status` limpio → `git pull` → diagnóstico →
`preparar-base-datos.ps1 -SoloScripts` → `desplegar.ps1` → verificación**

> **Cuándo NO se migra.** Deténgase y consulte antes de seguir si:
>
> - **(a)** el **bloque 5** del diagnóstico («Grafia») muestra una raíz con
>   **prefijo ITPS**;
> - **(b)** el **bloque 1b** del diagnóstico («Tabla de control
>   scripts_aplicados») **no** muestra registrados `01` a `05` y `07` a `09`
>   (el `06` se omite siempre en producción);
> - **(c)** el diagnóstico termina en **DETENERSE**.
>
> Si `preparar-base-datos.ps1` se detiene con «Se detiene sin ejecutar
> nada», **no** se resuelve registrando scripts a mano en
> `scripts_aplicados`: hay que averiguar antes qué tiene aplicado la base
> de verdad.

1. **Respaldo previo.** Ejecute `respaldar.ps1` y compruebe que se creó la
   carpeta del día con `base-datos.sql.gz` y `documentos.zip`.
2. **`git status` limpio.** Si muestra cambios, deténgase: no haga
   `git pull` encima de cambios locales.
3. **`git pull`.** Antes, anote el commit actual con `git rev-parse HEAD`:
   es el que necesitará para volver atrás.
4. **Diagnóstico** (solo lectura, no cambia nada):
   `diagnosticar-codigos-categorias.ps1`. Pide la contraseña de `root` en
   MySQL. Revise:
   - el bloque 1b: deben figurar `01` a `05` y `07` a `09` como
     `REGISTRADO` y el `10` como `PENDIENTE`;
   - el bloque 4 (duplicados): debe estar vacío. Si no, la migración
     abortaría; corríjalos a mano con el PO antes de seguir;
   - el bloque 5 (grafía): ninguna raíz con prefijo `ITPS`;
   - el bloque 6: los códigos que se asignarán a las categorías que hoy no
     tienen;
   - el veredicto final: **CONTINUAR** (código de salida 0) o
     **DETENERSE** (código 2).

   Los códigos irregulares del bloque 3 no impiden seguir: se conservan
   tal cual. Anótelos.
5. **Migración.** `preparar-base-datos.ps1 -SoloScripts`. Debe mostrar
   `APLICANDO 10-codigos-categorias-autogenerados.sql` y terminar con
   «Base de datos preparada correctamente». No pide la contraseña de
   `munidata_app`.
6. **Despliegue.** `desplegar.ps1`, con los mismos parámetros de siempre.
7. **Verificación.** No cree categorías de prueba en la base real: no hay
   borrado físico y quedarían para siempre.
   - `verificar-despliegue.ps1 -UrlPublica ...` (las diez comprobaciones).
   - Repita el diagnóstico: el bloque 2 debe salir vacío, el resumen debe
     dar 0 nulos o vacíos, y el veredicto debe decir que el `10` ya está
     aplicado.
   - En el panel, abra **Catálogos → Categorías ITSP → Nueva**: el código
     debe decir «Se asignará automáticamente». Cancele **sin guardar**.
   - Abra **Editar** de una categoría existente: el código se ve en solo
     lectura. Cancele **sin guardar**.
   - Recorra la lista de categorías y la de documentos.
   - Abra `iframes/prueba-vista.html` por https y recorra las cuatro
     secciones: deben verse oscuras, sin destello blanco al cargar.
   - Si ya está desplegado el modo oscuro, altérnelo en la barra superior.

   La generación de códigos (crear, mover, colisiones) se probó en la base
   local; en la real solo se verifica sin escribir.

Comandos, en orden (en el paso 6, use la misma ruta de `nssm.exe` que en el
despliegue inicial):

```
cd C:\munidata\gestor-documental-pps
powershell -ExecutionPolicy Bypass -File .\despliegue\respaldar.ps1
git status
git rev-parse HEAD
git pull
powershell -ExecutionPolicy Bypass -File .\despliegue\diagnosticar-codigos-categorias.ps1
powershell -ExecutionPolicy Bypass -File .\despliegue\preparar-base-datos.ps1 -SoloScripts
powershell -ExecutionPolicy Bypass -File .\despliegue\desplegar.ps1 -RutaHtdocs "C:\Apache24\htdocs" -RutaNssm "C:\tools\nssm.exe"
powershell -ExecutionPolicy Bypass -File .\despliegue\verificar-despliegue.ps1 -UrlPublica "https://su-servidor-real/munipalmares/wp-munidata"
powershell -ExecutionPolicy Bypass -File .\despliegue\diagnosticar-codigos-categorias.ps1
```

**Si la migración aborta.** Termina con código 1 y no queda registrada, así
que se puede volver a ejecutar después de corregir la causa. Los datos no
cambian. Puede quedar creado un procedimiento almacenado temporal,
`migrar_codigos_categorias_10`, que no hace nada por sí solo: la siguiente
ejecución lo reemplaza.

**Reversión.**

1. `revertir.ps1` (sección 7) restaura el backend y el frontend anteriores.
2. Solo si el problema es la propia migración, restaure la base desde el
   `base-datos.sql.gz` del paso 1 (sección 8.2).
3. Deje el repositorio en el commit anotado en el paso 3, con
   `git checkout` seguido del hash completo que imprimió `git rev-parse HEAD`.
4. Cuando ya no necesite ese código, vuelva a la rama con:

   ```
   git checkout main
   ```

   Sin esto, el repositorio queda en "HEAD separado" y el siguiente
   `git pull` no actualiza nada.

El backend anterior funciona sobre la base migrada, con una excepción: su
formulario permitía crear una categoría sin código, y ahora la columna es
`NOT NULL`. Mientras esté revertido, al crear una categoría hay que escribir
el código a mano.

### 6.2 Actualización 2: estados con color, iframes sin migas y subniveles

Trae tres cambios (detalle en `documentacion/spec-ajustes-niveles-y-estados.md`):

- las insignias de estado con color: Activo en verde e Inactivo en rojo;
  en documentos, Publicado verde, Borrador amarillo e Inactivo rojo;
- las vistas públicas (iframes) sin la línea de migas de pan, y una URL
  `/vista/codigo` que abre cualquier categoría por su código;
- categorías a cualquier profundidad, hasta 10 niveles, y la posibilidad de
  mover una subcategoría con todo lo que cuelga de ella.

**No trae scripts SQL.** El esquema ya admitía N niveles: no se ejecuta
`preparar-base-datos.ps1` y no hay base que migrar ni que restaurar. Las
URL de las cuatro secciones y de sus subsecciones no cambian, así que no
hay que tocar nada en WordPress.

1. **Respaldo previo.** `respaldar.ps1`, y compruebe que se creó la carpeta
   del día con `base-datos.sql.gz` y `documentos.zip`.
2. **`git status` limpio.** Si muestra cambios, deténgase.
3. **Anote el commit actual** con `git rev-parse HEAD` y haga `git pull`.
4. **Comprobación de solo lectura.** `diagnosticar-codigos-categorias.ps1`:
   el veredicto debe decir que el `10` ya está aplicado y el bloque 4
   (duplicados) debe estar vacío. No cambia nada; si falla porque no
   encuentra `mysql.exe`, agregue la carpeta `bin` de MySQL al `PATH`
   **solo en esa consola**.
5. **Despliegue.** `desplegar.ps1`, con los mismos parámetros de siempre.
6. **Verificación automática.** `verificar-despliegue.ps1 -UrlPublica ...`.
7. **Verificación manual.** No cree categorías ni documentos de prueba en la
   base real (no hay borrado físico) salvo que el PO lo autorice.
   - **Estados.** En Usuarios, en los tres catálogos, en Categorías ITSP y en
     Documentos, «Activo» y «Publicado» se ven en verde, «Borrador» en
     amarillo e «Inactivo» en rojo, con su texto. Repita con el modo oscuro.
   - **Categorías.** La lista muestra «Raíz» o «Nivel N» y la sangría por
     nivel. Si una categoría cuelga de una inactiva, se ve «Inactivo» con
     «por una categoría superior». Abra **Nueva**: el selector de categoría
     padre busca por nombre o código y muestra la ruta completa; elija una
     subcategoría y compruebe que dice «Quedará en el nivel 3 de 10».
     Cancele **sin guardar**.
   - **Documentos.** En **Registrar documento**, paso 2, el campo «Categoría
     ITSP» es uno solo, con la ruta completa; Participación ciudadana y sus
     subcategorías aparecen deshabilitadas con el motivo. Salga sin guardar.
   - **Iframes.** Abra `iframes/prueba-vista.html` por https y recorra las
     cuatro secciones y una subsección: sin la línea de migas, con la
     píldora y el título, y con las mismas tarjetas que antes. Para volver
     se usan las flechas del navegador o la página de WordPress (nunca hubo
     botón «Volver» en el portal).
   - **Consola del navegador** (F12) sin errores en esas páginas.

Comandos, en orden:

```
cd C:\munidata\gestor-documental-pps
powershell -ExecutionPolicy Bypass -File .\despliegue\respaldar.ps1
git status
git rev-parse HEAD
git pull
powershell -ExecutionPolicy Bypass -File .\despliegue\diagnosticar-codigos-categorias.ps1
powershell -ExecutionPolicy Bypass -File .\despliegue\desplegar.ps1 -RutaHtdocs "C:\Apache24\htdocs" -RutaNssm "C:\tools\nssm.exe"
powershell -ExecutionPolicy Bypass -File .\despliegue\verificar-despliegue.ps1 -UrlPublica "https://su-servidor-real/munipalmares/wp-munidata"
```

**Mover una categoría cambia URL.** Al mover una subcategoría, cambian su
código y los de todo lo que cuelga de ella; el aviso previo dice cuántas
direcciones públicas cambian. Si alguna estaba enlazada desde WordPress,
hay que actualizar ese enlace (`documentacion/portal-publico/INTEGRACION-WORDPRESS.md`).
La bitácora guarda el código anterior y el nuevo.

**Reversión.**

1. `revertir.ps1` (sección 7) restaura el backend y el frontend anteriores.
   No hay base que restaurar: esta actualización no cambió el esquema.
2. Deje el repositorio en el commit anotado en el paso 3 con `git checkout`
   y el hash completo; cuando ya no lo necesite, `git checkout main`.

Si con el código nuevo se llegaron a crear categorías de nivel 3 o más, el
código anterior las lista pero sus selectores de documento solo saben de
dos niveles, y su portal no las muestra. No se pierde nada: los datos
siguen en la base y vuelven a verse al desplegar otra vez esta versión.

### 6.3 Actualización 3: documentos en Word, Excel y CSV

Además de PDF, un documento (y cada versión nueva) admite Word (`.docx`),
Excel (`.xlsx`) y CSV, hasta 40 MB. Se rechazan `.doc`, `.xls` y los
formatos con macros (`.docm`, `.xlsm`...), con un mensaje que sugiere
guardar como `.docx` o `.xlsx`. El visor del detalle y el botón «Ver» del
portal siguen siendo solo para PDF; Word, Excel y CSV se descargan.

**Trae un script SQL**, `11-tipos-archivo-documentos.sql`. No agrega
columnas ni cambia filas: el tipo de cada versión ya lo guarda
`versiones_documentos.mime_type`, y el script solo amplía la restricción
`chk_versiones_mime`, que aceptaba únicamente `application/pdf`, a los
cuatro tipos. Es idempotente y lo aplica `preparar-base-datos.ps1
-SoloScripts` con el usuario administrativo (`munidata_app` no tiene
permisos para cambiar el esquema). Las URL del portal no cambian: no hay
que tocar nada en WordPress.

1. **PATH de MySQL, solo en esta consola.** `preparar-base-datos.ps1` y
   `respaldar.ps1` necesitan `mysql.exe` y `mysqldump.exe`. Si no están en
   el `PATH`, agregue la carpeta `bin` de MySQL **solo para esta consola**
   (ajuste la ruta a la instalación real):

   ```
   $env:Path = "C:\ruta\a\MySQL\bin;" + $env:Path
   ```

2. **Respaldo previo.** `respaldar.ps1`, y compruebe que se creó la carpeta
   del día con `base-datos.sql.gz` y `documentos.zip`.
3. **`git status` limpio.** Si muestra cambios, deténgase.
4. **Anote el commit actual** con `git rev-parse HEAD` y haga `git pull`.
5. **Migración.** `preparar-base-datos.ps1 -SoloScripts`. Antes de aplicar
   nada, el script comprueba que la tabla de control no tenga huecos: con
   el estado de la VM (`01` a `05` y `07` a `10` registrados, sin el `06`)
   sigue adelante. Debe:
   - mostrar `YA ESTA` para `01` a `10`, `OMITIDO` para el `06` y
     `APLICANDO 11-tipos-archivo-documentos.sql` como **único** script
     aplicado («Scripts aplicados ahora : 1»);
   - **no** pedir ni cambiar la contraseña de `munidata_app` (dice
     «-SoloScripts: no se pide ni se cambia la contrasena de munidata_app»);
   - terminar con «Base de datos preparada correctamente».

   Si se detiene con «Se detiene sin ejecutar nada», no registre scripts a
   mano: vea la sección 6.1.
6. **Despliegue.** `desplegar.ps1`, con los mismos parámetros de siempre.
7. **Verificación automática.** `verificar-despliegue.ps1 -UrlPublica ...`.
8. **Verificación manual, sin guardar datos reales.** No hay borrado
   físico: un archivo de prueba subido en producción queda para siempre.
   - **Documentos existentes.** Abra el detalle de varios PDF: el visor se
     ve igual que antes, con su número de páginas, y la insignia «PDF» en el
     listado, en el detalle y en el historial. Descargue uno.
   - **Registrar documento**, paso 1: la zona de carga dice «PDF, Word
     (.docx), Excel (.xlsx) o CSV, hasta 40 MB», y al elegir un `.xls` o un
     `.doc` muestra el mensaje con la sugerencia. **Salga sin guardar.**
   - **Portal.** Abra `iframes/prueba-vista.html` por https: cada documento
     muestra su tipo, y los PDF conservan «Ver» y «Descargar» como antes.
     Pruebe en un teléfono o a 360 px de ancho.
   - **Consola del navegador** (F12) sin errores en esas páginas.
   - **Subir un archivo de cada tipo** solo si el supervisor lo autoriza
     y con un documento que de todas formas deba publicarse: en Word,
     Excel y CSV el detalle muestra una tarjeta con «Descargar» en lugar
     del visor, y en el portal solo aparece «Descargar».

Comandos, en orden:

```
cd C:\munidata\gestor-documental-pps
$env:Path = "C:\ruta\a\MySQL\bin;" + $env:Path
powershell -ExecutionPolicy Bypass -File .\despliegue\respaldar.ps1
git status
git rev-parse HEAD
git pull
powershell -ExecutionPolicy Bypass -File .\despliegue\preparar-base-datos.ps1 -SoloScripts
powershell -ExecutionPolicy Bypass -File .\despliegue\desplegar.ps1 -RutaHtdocs "C:\Apache24\htdocs" -RutaNssm "C:\tools\nssm.exe"
powershell -ExecutionPolicy Bypass -File .\despliegue\verificar-despliegue.ps1 -UrlPublica "https://su-servidor-real/munipalmares/wp-munidata"
```

**Archivos cercanos a 40 MB.** Apache limita el cuerpo de las peticiones a
la API a 40 MiB (`LimitRequestBody` en `apache\munidata.conf`), y ese
límite cuenta el formulario completo, no solo el archivo. Un archivo de
39,9 MB puede recibir un error 413 de Apache aunque la aplicación lo
admita. Ya pasaba con los PDF; esta actualización no lo cambia.

**Reversión.**

1. `revertir.ps1` (sección 7) restaura el backend y el frontend anteriores.
2. **No hace falta restaurar la base.** La restricción nueva acepta todo
   lo que aceptaba la anterior y `mime_type` conserva su valor por defecto,
   así que el backend anterior funciona sobre la base migrada.
3. Deje el repositorio en el commit anotado en el paso 4 con `git checkout`
   y el hash completo; cuando ya no lo necesite, `git checkout main`.

Si con la versión nueva se llegaron a subir archivos Word, Excel o CSV, el
backend anterior los sigue listando y descargando, pero su detalle intenta
mostrarlos en el visor, que no los presenta, y su portal les ofrece «Ver».
No se pierde nada: al desplegar otra vez esta versión vuelven a mostrarse
bien.

---

## 7. Rollback

Necesita el mismo `-RutaNssm` que el despliegue, porque también detiene y
arranca el servicio:

```
powershell -ExecutionPolicy Bypass -File .\despliegue\revertir.ps1 -RutaHtdocs "C:\Apache24\htdocs" -RutaNssm "C:\tools\nssm.exe"
```

Detiene el servicio, restaura el backend y el frontend del último respaldo
que contenga código, reinstala las dependencias de producción, arranca el
servicio y verifica.

Para volver a un respaldo concreto, páselo por su marca de tiempo:

```
powershell -ExecutionPolicy Bypass -File .\despliegue\revertir.ps1 -RutaHtdocs "C:\Apache24\htdocs" -RutaNssm "C:\tools\nssm.exe" -Respaldo "20261009-154234"
```

**La base de datos no se restaura automáticamente**, y es deliberado:
restaurar un volcado destruye todos los documentos, versiones, usuarios y
bitácora registrados después de esa fecha. Al terminar, el script imprime
el comando exacto para hacerlo a mano si de verdad hace falta.

---

## 8. Respaldos y restauración

### 8.1 Respaldo manual

```
powershell -ExecutionPolicy Bypass -File .\despliegue\respaldar.ps1
```

Genera en `C:\munidata\respaldos\<fecha-hora>`:

- `base-datos.sql.gz` — volcado con `mysqldump --single-transaction`,
  comprimido. Esa opción toma una instantánea coherente sin bloquear las
  tablas, así que el sistema sigue funcionando durante el respaldo.
- `documentos.zip` — copia comprimida de los archivos de los documentos
  (PDF, Word, Excel y CSV).

Conserva las 14 carpetas más recientes y borra las anteriores. **Ojo:** en
`C:\munidata\respaldos` también caen las carpetas que crea `desplegar.ps1`
antes de cada despliegue (solo traen `backend\` y `frontend\`, sin base de
datos ni documentos), y la rotación las cuenta junto con las diarias. Cada
despliegue deja, por tanto, un día menos de respaldos de datos. (La tarea
programada siempre usa el valor por defecto, 14: `-RespaldosAConservar` solo
se aplica en una ejecución a mano.)

Mientras se genera, la carpeta se llama `<fecha-hora>.parcial` y solo se
renombra cuando el respaldo termina bien. Si encuentra una carpeta con ese
sufijo, ese respaldo **falló**: mírelo, averigüe por qué y bórrelo. La
rotación no las cuenta a propósito, para que una racha de noches fallidas
no desplace a los respaldos que sí sirven.

Si `mysqldump.exe` no está en el PATH, pase su ruta con `-RutaMysqldump`
(véase 3.7).

### 8.2 Restaurar la base de datos y los documentos

> **Destruye** todo lo registrado después de la fecha del respaldo. No hay
> forma de recuperarlo luego.

**La restauración se hace con `root`, no con `munidata_app`.** El volcado
trae `DROP TABLE`, `CREATE TABLE` y los procedimientos almacenados
(`mysqldump --routines`), y `munidata_app` solo tiene `SELECT, INSERT,
UPDATE, DELETE` (lo concede así `preparar-base-datos.ps1`): con ese usuario
la carga se detiene en la primera tabla. El comando que imprimen
`respaldar.ps1` y `revertir.ps1` al terminar también usa `root`.

Base de datos y documentos se restauran **del mismo respaldo**. Si no,
habrá documentos registrados cuyo archivo no existe (la API responde un
error controlado) o archivos huérfanos en disco.

En los comandos, `<fecha-hora>` es el nombre de la carpeta del respaldo
elegido (por ejemplo `20261009-154234`): sustitúyalo entero, corchetes
incluidos.

**1. Respaldo del estado actual**, por si hay que deshacer la restauración:

```
cd C:\munidata\gestor-documental-pps
powershell -ExecutionPolicy Bypass -File .\despliegue\respaldar.ps1
```

**2. Detener el servicio**, para que nadie escriba durante la carga:

```
& "C:\tools\nssm.exe" stop MuniData-API
```

**3. Descomprimir el volcado:**

```
cd C:\munidata\respaldos\<fecha-hora>
node -e "const z=require('zlib'),f=require('fs');f.writeFileSync('restaurar.sql',z.gunzipSync(f.readFileSync('base-datos.sql.gz')))"
```

**4. Cargarlo con `root`** (pide la contraseña sin mostrarla):

```
cmd /c '"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p munidata < restaurar.sql'
```

Se pasa por `cmd` por dos motivos: PowerShell 5.1 no tiene el operador `<`
(responde que está reservado para un uso futuro), y `mysql.exe` no está en
el PATH de esta VM, igual que `mysqldump.exe` (véase 3.7). Las comillas
**simples** de fuera hacen que PowerShell entregue la línea a `cmd` sin
interpretarla.

**5. Restaurar los documentos:**

```
Expand-Archive -Path C:\munidata\respaldos\<fecha-hora>\documentos.zip -DestinationPath C:\munidata\storage\documentos -Force
```

El zip trae la subcarpeta `documentos\`, así que los PDF quedan en
`C:\munidata\storage\documentos\documentos\<uuid>.pdf`. Es lo correcto: la
base guarda rutas como `documentos/<uuid>.pdf`, relativas a
`RUTA_ALMACENAMIENTO` (`C:\munidata\storage\documentos`). No renombre nada.
`-Force` sobrescribe los archivos del respaldo, pero no borra los PDF
cargados después: esos quedan huérfanos en disco y no estorban.

**6. Limpiar, arrancar y verificar:**

```
del C:\munidata\respaldos\<fecha-hora>\restaurar.sql
& "C:\tools\nssm.exe" start MuniData-API
cd C:\munidata\gestor-documental-pps
powershell -ExecutionPolicy Bypass -File .\despliegue\verificar-despliegue.ps1 -UrlPublica "https://<host>/munipalmares/wp-munidata"
```

`restaurar.sql` contiene la base completa en claro: no lo deje en disco.

### 8.3 Probar la restauración sin tocar la base real

Un respaldo que nunca se restauró no está probado. Este procedimiento carga
el respaldo más reciente en una base **temporal** y la compara con la real;
no detiene el servicio ni modifica `munidata`. Conviene hacerlo justo
después de un respaldo, para que los conteos coincidan, y repetirlo de vez
en cuando.

**1. Respaldo nuevo y descompresión:**

```
cd C:\munidata\gestor-documental-pps
powershell -ExecutionPolicy Bypass -File .\despliegue\respaldar.ps1
$r = Get-ChildItem C:\munidata\respaldos -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' -and (Test-Path (Join-Path $_.FullName 'base-datos.sql.gz')) } | Sort-Object Name -Descending | Select-Object -First 1
$r.FullName
cd $r.FullName
node -e "const z=require('zlib'),f=require('fs');f.writeFileSync('restaurar.sql',z.gunzipSync(f.readFileSync('base-datos.sql.gz')))"
```

**2. Base temporal y carga** (cada línea pide la contraseña de `root`):

```
$mysql = 'C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe'
& $mysql -u root -p -e "CREATE DATABASE munidata_prueba_restauracion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
cmd /c '"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p munidata_prueba_restauracion < restaurar.sql'
```

La carga debe terminar sin ningún `ERROR`.

**3. Comparar conteos:** las dos filas deben dar los mismos números.

```
& $mysql -u root -p -e "SELECT 'real' AS base, (SELECT COUNT(*) FROM munidata.documentos) AS documentos, (SELECT COUNT(*) FROM munidata.versiones_documentos) AS versiones, (SELECT COUNT(*) FROM munidata.usuarios) AS usuarios, (SELECT COUNT(*) FROM munidata.categorias_itsp) AS categorias, (SELECT COUNT(*) FROM munidata.bitacora_logs) AS bitacora UNION ALL SELECT 'prueba', (SELECT COUNT(*) FROM munidata_prueba_restauracion.documentos), (SELECT COUNT(*) FROM munidata_prueba_restauracion.versiones_documentos), (SELECT COUNT(*) FROM munidata_prueba_restauracion.usuarios), (SELECT COUNT(*) FROM munidata_prueba_restauracion.categorias_itsp), (SELECT COUNT(*) FROM munidata_prueba_restauracion.bitacora_logs);"
```

La bitácora puede diferir en unas pocas filas si alguien usó el sistema
después del respaldo; el resto debe coincidir.

**4. Comprobar el zip de documentos:** debe abrirse y tener tantos archivos
como la carpeta real.

```
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead((Join-Path $r.FullName 'documentos.zip'))
($zip.Entries | Where-Object { $_.Name }).Count
$zip.Dispose()
(Get-ChildItem C:\munidata\storage\documentos -File -Recurse).Count
```

Si todavía no hay documentos cargados, el respaldo no trae `documentos.zip`
y este paso no aplica.

**5. Limpiar** (borra solo la base temporal y el `.sql` en claro):

```
& $mysql -u root -p -e "DROP DATABASE munidata_prueba_restauracion;"
del (Join-Path $r.FullName 'restaurar.sql')
```

Anote la fecha y el resultado de la prueba.

---

## 8.4 Portal público de transparencia

El portal es la parte del sistema que WordPress incrusta por iframe en la
portada ciudadana. No tiene pasos de despliegue propios: sale del mismo
`desplegar.ps1` que el resto del frontend.

**Qué se publica.** Además del SPA, la carpeta `iframes/` con los cuatro
snippets de WordPress y la página de verificación. Salen de
`frontend/public/`, así que Vite los copia a `dist/` y sobreviven al
reemplazo limpio de cada despliegue. **No los cree a mano en el
servidor:** el siguiente despliegue los borraría.

**Cabeceras.** El `.htaccess` publicado declara `X-Frame-Options:
SAMEORIGIN` y `Content-Security-Policy: frame-ancestors 'self'`. Las dos
dicen lo mismo —solo el propio sitio puede embeber estas páginas— en la
directiva antigua y en la que los navegadores actuales privilegian. No se
declara ninguna otra directiva de CSP.

**Comprobarlo después de desplegar:**

```
powershell -ExecutionPolicy Bypass -File .\despliegue\verificar-despliegue.ps1 -UrlPublica "https://servidor.ejemplo.go.cr/munipalmares/wp-munidata"
```

Son diez comprobaciones. Las tres del portal:

| # | Qué valida | Si falla |
|---|---|---|
| 8 | `GET /api/publico/secciones` devuelve las 4 secciones | 404: falta desplegar el backend nuevo. 401: al controlador le falta `@Publico()` |
| 9 | `GET /vista` devuelve el index del SPA | El `.htaccess` no aplica el fallback a las rutas del portal |
| 10 | `GET /iframes/prueba-vista.html` devuelve el **archivo**, no el index | La regla de archivos existentes del `.htaccess` no se aplica |

La 10 atrapa el fallo más difícil de ver a ojo: si el snippet se sirve
como `index.html`, dentro del bloque de WordPress aparece la aplicación
entera en vez del iframe, y nada parece roto.

**Prueba de humo, antes de tocar WordPress.** Abra en el navegador:

```
https://servidor.ejemplo.go.cr/munipalmares/wp-munidata/iframes/prueba-vista.html
```

Esa página pinta los cuatro iframes sobre el mismo fondo oscuro de la
portada real, así que permite enseñarle el resultado al PO y validar el
aspecto **sin que nadie haya creado todavía ninguna página de
WordPress**. Compruebe ahí los nueve puntos de la sección 9 de este
documento, y en particular abrir y descargar un PDF desde un iPhone y
desde un Android: el visor de PDF del sistema y el bloqueo de ventanas
emergentes se comportan distinto que en escritorio.

> **Siempre por `https://`.** Por el puerto 80 no existe el proxy de
> `/api` (sección 4.3): el portal carga pero sale sin datos, y el síntoma
> apunta al backend cuando el problema está en la dirección que se usó.

**Integración con WordPress.** La hace quien administre WordPress
siguiendo `documentacion/portal-publico/INTEGRACION-WORDPRESS.md`, que
está escrito para alguien sin conocimientos técnicos: cuatro páginas con
un bloque HTML personalizado y un menú. No requiere tocar Apache ni el
servidor.

---

## 9. Prueba de humo funcional

Después de la verificación automática, compruebe a mano estos nueve puntos
desde un navegador. Es la única forma de validar el comportamiento real.

1. **Inicio de sesión.** Abra
   `https://<host>/munipalmares/wp-munidata/` e inicie sesión con la cuenta
   creada en el paso 3.6. Debe llegar al panel de Inicio con los
   indicadores.

2. **Persistencia de la sesión.** Recargue la página con F5. **Debe seguir
   dentro.** Si lo devuelve al login, la cookie del refresh token no está
   persistiendo: vaya a la sección 10.3.

3. **Carga de un documento.** Registre un documento con el asistente de
   tres pasos y suba un PDF. Debe guardarse en estado `BORRADOR`.

4. **Visor y descarga.** Abra el documento y compruebe que el PDF se ve en
   el visor y que la descarga funciona.

5. **Cambio de estado.** Publique el documento. Debe pasar a `PUBLICADO`.

6. **Bitácora.** Entre a Bitácora y compruebe que aparecen las acciones
   anteriores, con su usuario y su fecha.

7. **Recuperación de contraseña.** Desde el login, pida recuperar la
   contraseña de una cuenta real. Compruebe que el correo **llega** y, sobre
   todo, que el enlace del correo **abre la ruta correcta** de la VM y no
   `localhost`. Si abre `localhost`, `FRONTEND_URL` está mal.

8. **Ruta profunda.** Copie la URL de un documento abierto, péguela en una
   pestaña nueva y recargue. Debe cargar la aplicación, no un 404.

9. **Limpieza.** Borre el documento de prueba (inactivándolo) para no dejar
   datos de prueba en producción.

> **Nota sobre los correos.** Crear un usuario desde la aplicación **no
> envía ningún correo**: la contraseña temporal se la debe entregar a cada
> persona por otro medio. Y el reenvío de verificación de correo
> (`POST /auth/verificar-correo/reenviar`) es hoy código inalcanzable: toda
> cuenta creada por un administrador nace con el correo ya verificado, y no
> existe registro público. El único correo que el sistema envía en la
> práctica es el de recuperación de contraseña.

---

## 10. Solución de problemas comunes

### 10.1 `502 Bad Gateway` de Apache

Apache no pudo hablar con el backend.

```
Get-Service MuniData-API
Get-NetTCPConnection -LocalPort 3100 -State Listen
Get-Content C:\munidata\registros\api-error.log -Tail 40
```

Causas, en orden de frecuencia:

- El servicio está detenido o reiniciándose en bucle. El log de errores
  dice por qué; lo más común es que no alcanza MySQL.
- El puerto del `ProxyPass` no coincide con `PUERTO` de `.env.produccion`.
- Falta `proxy_http_module`. Compruebe con `C:\Apache24\bin\httpd.exe -M`.

Si el log del backend no dice nada, el problema está del lado de Apache.
Sus registros están en `C:\Apache24\logs` y en esta VM se llaman
`error_log` y `access_log`, **sin punto ni extensión**, que no es el
nombre habitual de una instalación de Apache en Windows:

```
Get-Content C:\Apache24\logs\error_log -Tail 40
Get-Content C:\Apache24\logs\access_log -Tail 40
```

Son los registros compartidos con WordPress y los demás sistemas de la
VM, así que conviene filtrar por la ruta de Muni Data:

```
Select-String -Path C:\Apache24\logs\error_log -Pattern 'wp-munidata|munidata' | Select-Object -Last 20
```

### 10.2 `404` en rutas profundas

La aplicación carga en la raíz, pero recargar en `/documentos/7` da 404.
Apache no está aplicando el fallback del `.htaccess`.

- Falta `AllowOverride All` en el `<Directory>` de la carpeta. Sin eso,
  Apache ignora el `.htaccess` por completo.
- Falta `rewrite_module`.
- El `RewriteBase` del `.htaccess` no coincide con la ruta pública real.
  Compruébelo:

  ```
  Get-Content C:\Apache24\htdocs\munipalmares\wp-munidata\.htaccess | Select-String RewriteBase
  ```

  Debe coincidir con `VITE_RUTA_BASE` de `frontend\.env.production`. Si la
  ruta de publicación es otra, hay que cambiar los dos y recompilar.

### 10.3 La sesión no persiste al recargar

Inicia sesión bien, pero F5 lo devuelve al login. La cookie del refresh
token no está llegando de vuelta.

La causa habitual es que falte `ProxyPassReverseCookiePath` en
`munidata.conf`. El backend emite la cookie con `Path=/auth`, pero el
navegador ve la aplicación bajo `/munipalmares/wp-munidata/`, así que una
cookie con `Path=/auth` no se envía nunca. Compruebe que esté la línea:

```
ProxyPassReverseCookiePath /auth /munipalmares/wp-munidata/api/auth
```

Otras causas:

- `NODE_ENV` no vale `production`, de modo que la cookie sale sin `secure`
  y el navegador la rechaza sobre HTTPS en algunos casos.
- Se está accediendo por HTTP en lugar de HTTPS.

Para verlo en el navegador: F12 → Aplicación → Cookies. Debe existir
`refreshToken` con `Path=/munipalmares/wp-munidata/api/auth`.

### 10.4 Puerto ocupado

```
Get-NetTCPConnection -LocalPort 3100 -State Listen | ForEach-Object { Get-Process -Id $_.OwningProcess }
```

Si es otro sistema de la VM, elija otro puerto. Hay que cambiarlo en tres
sitios a la vez:

1. `PUERTO` en `C:\munidata\config\.env.produccion`
2. El `ProxyPass` de `munidata.conf`
3. El parámetro `-Puerto` de `desplegar.ps1`

### 10.5 Error de certificado

Si el certificado es autofirmado, el navegador avisa. No es un problema del
sistema: es el mismo certificado con el que ya se sirven los otros
sistemas.

`verificar-despliegue.ps1` ignora la validación del certificado a
propósito, solo dentro de su propio proceso, para poder probar la
aplicación sin que la validación lo detenga antes.

### 10.6 El correo no sale

La API responde `200` en recuperación de contraseña **aunque el envío
falle**: la respuesta es genérica por diseño, para que nadie pueda
averiguar qué correos están registrados. Un `200` no confirma nada.

Mire el log del servicio: un envío correcto deja una línea
`Correo enviado a ... : 250 2.0.0 OK`.

```
Get-Content C:\munidata\registros\api-salida.log -Tail 40 | Select-String 'Correo'
```

Para diagnosticar la configuración SMTP, desde la carpeta del repositorio:

```
cd backend
npm run correo:verificar
```

Ese comando autentica de verdad contra el servidor y traduce el código de
respuesta a una causa concreta. Códigos habituales:

- `534-5.7.9` — `SMTP_PASS` es la contraseña de la cuenta, no una
  contraseña de aplicación.
- `535-5.7.8` — la contraseña de aplicación fue revocada o está mal
  copiada.
- `ETIMEDOUT` — el firewall de salida bloquea el puerto 587. Compruébelo
  con:

  ```
  Test-NetConnection -ComputerName smtp.gmail.com -Port 587
  ```

### 10.7 El servicio no arranca

```
Get-Content C:\munidata\registros\api-error.log -Tail 60
```

Causas frecuentes:

- `Access denied for user` — `BD_USUARIO` o `BD_CONTRASENA` incorrectos.
- `ECONNREFUSED 127.0.0.1:3306` — el servicio de MySQL está detenido.
- `Falta la variable de entorno JWT_ACCESS_SECRET` — las variables no
  llegaron al servicio. Vuelva a ejecutar `desplegar.ps1`.

Para comprobar qué variables recibió el servicio (muestra también los
valores, así que hágalo solo si es necesario y no comparta la salida):

```
nssm get MuniData-API AppEnvironmentExtra
```

### 10.8 «La carpeta de destino ya tiene contenido y NO lleva el marcador»

`desplegar.ps1` o `revertir.ps1` se detienen antes de tocar nada. Es una
protección, no un error: la carpeta de publicación tiene archivos y no
lleva `.munidata-despliegue`, así que el script no puede saber si son
nuestros o de otro sistema de este Apache.

**Lo primero es mirar qué hay**, nunca forzar:

```
Get-ChildItem C:\Apache24\htdocs\munipalmares\wp-munidata -Force
```

- Si lo que ve es **WordPress u otro sistema**, se equivocó de ruta.
  Repita con el valor correcto de `-RutaHtdocs` o `-RutaPublicaFrontend`.
  No cree el marcador: lo borraría todo en la siguiente ejecución.
- Si de verdad es **Muni Data** (por ejemplo porque alguien publicó a mano
  antes de usar estos scripts), autorice el reemplazo creando el marcador:

  ```
  Set-Content -LiteralPath C:\Apache24\htdocs\munipalmares\wp-munidata\.munidata-despliegue -Value 'autorizado a mano'
  ```

  Y vuelva a ejecutar el script.

**No borre `.munidata-despliegue`** de una carpeta ya desplegada: sin él,
la siguiente actualización se detendrá igual.

### 10.9 `No se encontro nssm.exe en el PATH`

Pasa en el primer paso de `desplegar.ps1` o `revertir.ps1`, antes de que
toquen nada. En esta VM es lo esperado: NSSM está instalado —lo usan otros
sistemas— pero su carpeta no está en el `PATH`. No hay que instalar nada
ni modificar el `PATH` del servidor: se le pasa la ruta.

Para obtenerla:

```
powershell -ExecutionPolicy Bypass -File .\despliegue\verificar-requisitos.ps1
```

Si lo localiza, imprime el parámetro ya armado. Lo busca en el `PATH`, en
las carpetas habituales y en el `PathName` de los servicios que ya corren
con NSSM, que es lo más fiable aquí. Si aun así no aparece:

```
Get-ChildItem C:\ -Filter nssm.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
```

Y repita el comando agregando `-RutaNssm "C:\ruta\a\nssm.exe"`. Si de
verdad no está instalado, descárguelo de <https://nssm.cc/download> y
descomprímalo en una carpeta fija del servidor (por ejemplo
`C:\herramientas`).

---

## 11. Notas de seguridad

Decisiones de diseño del despliegue, alineadas con ISO/IEC 27001.

**Secretos fuera del repositorio y fuera de `htdocs`** (A.9.4, A.14.2).
`.env.produccion` vive en `C:\munidata\config`, con la herencia de permisos
quitada y acceso solo para administradores y `SYSTEM`. Ninguna
configuración de Apache puede servirlo. El repositorio contiene únicamente
plantillas con valores ficticios, y `.gitignore` cubre `.env` y `.env.*`.

**Mínimo privilegio en la base de datos** (A.9.2). El backend se conecta
como `munidata_app`, con `SELECT, INSERT, UPDATE, DELETE` solo sobre la
base `munidata`. Sin DDL: el esquema lo gobiernan los scripts SQL y TypeORM
corre con `synchronize: false`, así que la aplicación no puede alterar
tablas ni siquiera por error. Nunca se usa `root`.

**Superficie de red mínima** (A.13.1). El backend escucha solo en
`127.0.0.1`. No hay que abrir ningún puerto en el firewall: el único camino
hacia la API es el proxy de Apache, que además impone un límite de 40 MiB
por petición.

**HTTPS y cookies** (A.10.1, A.14.1). TLS lo termina Apache, y el sistema
funciona solo por HTTPS: la API se publica únicamente desde el
`<VirtualHost *:443>`. El puerto 80 sigue sirviendo el frontend y el resto
del sitio, pero no la API, de modo que no existe ninguna ruta en claro
hacia ella. La cookie del refresh token es `httpOnly`, `secure` y
`sameSite=strict`, y el access token nunca se guarda en `localStorage`. La
sesión expira de forma absoluta cuando se cumple `JWT_REFRESH_EXPIRATION`
desde el inicio de sesión (`2h` en la plantilla de producción, `8h` por
defecto en desarrollo), y la rotación del refresh hereda la fecha original en
vez de reiniciar el plazo.

**Documentos fuera del árbol web** (A.9.4). Los PDF se guardan en
`C:\munidata\storage\documentos` con nombre UUID, fuera de `htdocs` y sin
middleware estático. El único acceso es
`GET /documentos/:id/visualizar|descargar`, que verifica el permiso y
registra la descarga en la bitácora.

**Trazabilidad** (A.12.4). Toda acción relevante queda en `bitacora_logs`,
sin contraseñas ni tokens en claro. **La retención es de 3 meses y el
borrado es físico y definitivo:** la purga corre el día 1 de cada mes a las
03:00 y elimina de la tabla todo lo anterior a esa ventana, sin exportar
nada antes. No queda copia en ningún otro sitio.

El supervisor decidió que, cuando se necesite conservar un tramo del
histórico más allá de los 3 meses, él mismo hará el respaldo antes de que
la purga lo elimine. Conviene tenerlo presente al cerrar cada mes.

Los respaldos diarios de la base de datos **no sustituyen** a ese archivo.
Se conservan 14 carpetas, contando las que deja cada despliegue (8.1), así
que durante unas dos semanas después de una purga todavía se puede
recuperar lo borrado restaurando un respaldo en una base aparte (8.3);
pasado ese plazo el último respaldo que lo contenía ya rotó y la pérdida es
definitiva. Un archivo de la bitácora hay que
guardarlo aparte y a propósito.

Para cambiar la ventana, `BITACORA_RETENCION_MESES` en `.env.produccion`;
con el valor `0` la purga queda deshabilitada y la tabla crece sin límite.

**Respaldos** (A.12.3). Diarios y automáticos, con rotación de 14 carpetas
(8.1), cubriendo base de datos y documentos. Un respaldo que nunca se probó
no es un respaldo: pruebe la restauración con el procedimiento de 8.3.

**Credenciales iniciales.** El script
`06-usuario-superadministrador.sql` no se aplica en producción porque su
contraseña está publicada en el repositorio. La primera cuenta se crea con
`crear-administrador.ps1`, que nunca escribe la contraseña en disco ni en la
línea de comandos.

---

## 12. Repositorio privado: credenciales para `git pull`

Mientras el repositorio de GitHub sea público, `git clone` y `git pull`
funcionan sin credenciales. Cuando pase a privado, los dos pedirán
autenticación, y GitHub **no acepta la contraseña de la cuenta** para Git
por HTTPS: hace falta un token.

**Qué token crear.** En GitHub: *Settings → Developer settings → Personal
access tokens → Fine-grained tokens → Generate new token*, con:

- *Repository access*: **solo este repositorio**;
- *Permissions → Repository permissions → Contents*: **Read-only** (y
  nada más);
- una fecha de vencimiento. Anótela: cuando venza, `git pull` dejará de
  funcionar.

Un token de solo lectura no permite publicar cambios desde la VM, que es lo
que se quiere: el servidor solo descarga código.

**Dónde se guarda.** En el Administrador de credenciales de Windows, a
través de Git Credential Manager, que viene con Git para Windows.
Compruebe que está activo:

```
git config --get credential.helper
```

Debe responder `manager` (o `manager-core` en versiones antiguas). Después,
en el primer `git pull` o `git clone`:

1. Si se abre una ventana de inicio de sesión de GitHub, elija la opción de
   token (*Token*) y péguelo.
2. Si lo pide la consola: como usuario, el de GitHub; como contraseña, el
   token.

Queda guardado como `git:https://github.com` y los siguientes `git pull` ya
no preguntan.

**Lo que no se hace:**

- No escriba el token dentro de la URL del remoto
  (`https://<token>@github.com/...`): quedaría en claro en `.git\config`.
- No lo ponga en scripts, en `.env.produccion` ni en ningún archivo del
  repositorio.
- No use un token clásico con permiso `repo`: da escritura sobre todos sus
  repositorios.

**Vencimiento, rotación o sospecha de filtración:**

1. Revoque el token en GitHub (*Fine-grained tokens → Delete*) y cree uno
   nuevo con los mismos permisos.
2. En la VM, borre la credencial guardada: *Panel de control → Administrador
   de credenciales → Credenciales de Windows*, entrada
   `git:https://github.com` → **Quitar**. Desde la consola:

   ```
   cmdkey /list | Select-String github
   cmdkey /delete:git:https://github.com
   ```

3. Repita `git pull` y entregue el token nuevo cuando lo pida.

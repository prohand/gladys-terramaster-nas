# TerraMaster NAS

Supervise su NAS TerraMaster desde Gladys: carga del procesador y de la memoria, temperaturas, ventilador, estado de los discos y ocupación de los volúmenes. La integración habla con el NAS en la red de casa, a través de la misma interfaz web que TOS: sin nube ni cuenta TerraMaster. Retoma la integración «TerraMaster NAS» de Home Assistant.

## Requisitos

- Un NAS TerraMaster con **TOS 6 o TOS 7**, accesible desde Gladys en la red local.
- Una cuenta TOS. Cualquier cuenta lee los sensores; cambiar el modo del ventilador requiere una cuenta de **administrador**.

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **TerraMaster NAS** y haga clic en **Instalar**.
3. Espere a que arranque el contenedor: la integración aparece en la lista.

## Configuración

Abra la pestaña **Configuración** de la integración:

- **Dirección del NAS**: la dirección IP o el nombre de host con el que abre TOS en un navegador (p. ej. `192.168.1.50`).
- **Puerto de la interfaz TOS**: `8181`, salvo que lo haya cambiado en TOS (puerto HTTP).
- **Usuario TOS** y **Contraseña**: una cuenta TOS. La contraseña se queda en Gladys y nunca se escribe en los registros.
- **Intervalo de actualización**: frecuencia de lectura del NAS, en segundos (60 por defecto, 30 como mínimo).
- **Protección contra el sobrecalentamiento** y **Umbral de sobrecalentamiento de discos**: cuando el ventilador está en un modo manual y el disco más caliente alcanza el umbral (55 °C por defecto), la integración vuelve a poner el ventilador en automático, como la integración de Home Assistant.
- **Volumen casi lleno a partir de**: la ocupación (%) que activa el disparador «Volumen casi lleno» (90 % por defecto).

Guarde y luego haga clic en **Probar la conexión**: la integración inicia sesión y muestra el modelo del NAS.

## Dispositivos

Abra la pestaña **Descubrimiento** y añada los dispositivos:

- **El NAS**: uso de CPU, uso de memoria, temperatura de la CPU, temperatura del sistema, temperatura del disco más caliente, velocidad del ventilador (RPM), **modo del ventilador** (automático, bajo, medio, máxima — controlable desde Gladys), tiempo en marcha (días) y versión de TOS.
- **Un dispositivo por disco**: temperatura, problema (activo cuando TOS indica el disco con fallo) y horas de funcionamiento.
- **Un dispositivo por volumen**: ocupación (%), espacio usado y espacio libre (GB).

Un disco se identifica por su número de serie: si se mueve a otra bahía, conserva su historial.

## Escenas y paneles

Disparadores de escena:

- **Problema de disco**: TOS indica un problema en un disco que estaba sano (variables: disco, modelo, código de estado TOS).
- **Disco sobrecalentado**: un disco alcanza el umbral de sobrecalentamiento (variables: disco, temperatura, umbral). Solo vuelve a activarse cuando el disco se ha enfriado 3 °C.
- **Volumen casi lleno**: un volumen supera la ocupación configurada (variables: volumen, ocupación, espacio libre).
- **NAS inaccesible** / **NAS de nuevo accesible**: el NAS deja de responder (dos lecturas fallidas seguidas) y luego vuelve a responder.

Cada disparador puede filtrarse por un dispositivo.

Acciones de escena:

- **Ajustar el ventilador del NAS**: automático, bajo, medio o máxima (cuenta de administrador).
- **Leer el NAS ahora**: actualiza todos los valores y pasa un resumen a las acciones siguientes: NAS accesible, discos con fallo, uso de CPU y memoria, disco más caliente, volumen más lleno, modo del ventilador.

Widget de panel **NAS TerraMaster**: mosaicos en directo para la CPU, la memoria, la temperatura de la CPU y el disco más caliente, una lista de estado (conexión, ventilador, discos, volúmenes, versión de TOS) y botones para actualizar el NAS y poner el ventilador en automático o a máxima velocidad.

## Solución de problemas

- **«El NAS no responde»**: compruebe la dirección y el puerto, y que la interfaz web de TOS se abre desde un ordenador de la misma red.
- **«El NAS rechazó el usuario o la contraseña»**: compruebe la cuenta en TOS.
- **El modo del ventilador no cambia**: la cuenta no es de administrador.
- TOS no tiene API pública: la integración habla el protocolo de la interfaz web de TOS, que una actualización del firmware puede cambiar. Indíquelo en un issue si los valores dejan de actualizarse tras una actualización de TOS.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra un issue en el [repositorio de GitHub](https://github.com/prohand/gladys-terramaster-nas/issues).

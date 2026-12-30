# ADR-0038: Fotos sin ubicación, más livianas y con borrado definitivo

- **Estado:** Aceptada
- **Responsables:** Matías Alvarado

## Decisión

La aplicación rehace cada foto en el navegador antes de subirla: sin datos ocultos, derecha, en JPEG y con el lado mayor de hasta 2048 px. Al eliminar una cuenta, un reporte, una mascota o un anuncio, o al cambiar sus fotos, los archivos que nadie más usa se borran del almacenamiento; la copia de seguridad los conserva 30 días más.

## Motivo

- Privacidad: las fotos de una cuenta eliminada seguían accesibles por su dirección pública, y las de celular pueden llevar la ubicación exacta en sus datos ocultos.
- Costo: el almacenamiento acumulaba archivos que nadie podía volver a usar y fotos de varios MB. En las 146 fotos medidas el peso medio baja de 3,36 MB a 0,49 MB.
- La IA las reconoce igual: detecta al animal en 124 de las 125 fotos en las que lo detectaba y la similitud con la original es de 0,99 en promedio, así que los umbrales de 0,45 y 0,63 se mantienen.
- Los 30 días cubren las cuatro copias semanales de la base: una restauración encuentra las fotos que esa base menciona.

## Alternativas

Lado mayor de 1600 px (pesa menos, pero la similitud mínima baja a 0,35) o de 2560 px (pesa un 47 % más sin una mejora apreciable).

## Consecuencias

- El aviso de foto borrosa de [ADR-0023](0023-aviso-calidad-imagen.md) aparece más seguido cuando el animal ocupa poco lugar en la foto (22 de 124 fotos, contra 11 de 125). No impide publicar.
- La limpieza semanal de archivos sin uso está apagada salvo que se la active, y solo corresponde activarla en producción: con un almacenamiento compartido entre varias bases borraría las fotos de las demás.
- Las fotos subidas antes de este cambio conservan su tamaño y sus datos ocultos.

## Referencias

[Comprobación con el servicio de IA](evidencia/0038-fotos/INFORME.md); [Issue #288](https://github.com/ISI-ProyectoFinal-2026/Grupo1/issues/288); [ADR-0008](0008-cloudflare-r2-urls-prefirmadas.md); [ADR-0026](0026-backup-servicio-node-docker.md); [ADR-0030](0030-baja-voluntaria-y-exportacion-de-datos.md).

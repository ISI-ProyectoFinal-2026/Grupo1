# ADR-0037: Hash de contraseñas con bcrypt nativo

- **Estado:** Pendiente
- **Responsables:** Matías Alvarado

## Decisión

El backend calcula y verifica el hash de las contraseñas con `bcrypt` 6 (nativo), en lugar de `bcryptjs`. El algoritmo y el costo (12) no cambian.

## Motivo

Pendiente de confirmación del equipo. Evidencia medida:

- `bcryptjs` calcula el hash en el hilo principal de Node. Con 200 usuarios simultáneos ocupaba el 92 % del tiempo de ese hilo y demoraba todas las demás solicitudes: el p95 de la creación de reportes era de 11,7 s.
- `bcrypt` lo calcula en el grupo de hilos de libuv. Junto con el paginado de los reportes, el p95 de la creación bajó a 14 ms en la misma prueba.
- Los dos usan el mismo formato, así que las contraseñas guardadas siguen sirviendo sin migración.

## Alternativas

Mantener `bcryptjs` en hilos de trabajo propios (más código para el mismo efecto) y bajar el costo del hash (debilita la protección de las contraseñas).

## Consecuencias

- El backend suma una dependencia con código nativo. El paquete trae binarios para Linux, Windows y macOS, y no hace falta compilarlo en esas plataformas.
- El inicio de sesión sigue costando unos 0,2 s de procesador: ahora el límite lo pone la cantidad de núcleos y no un único hilo.
- Los hashes comparten el grupo de hilos de libuv (4 por defecto) con el resto del proceso.

## Referencias

[Mediciones antes y después](evidencia/0037-bcrypt/INFORME.md); [bcrypt](https://github.com/kelektiv/node.bcrypt.js); [Issue #339](https://github.com/ISI-ProyectoFinal-2026/Grupo1/issues/339).

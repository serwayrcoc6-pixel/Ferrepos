# FerrePOS

## Versión automática
Cada vez que se realice una modificación, mejora o corrección de código en este proyecto, incrementa en +1 el número de versión guardado en `src/version.json` (0002, 0003, 0004...).

- Ejecuta `npm run version:bump` antes de confirmar los cambios. Solo sube una vez por commit.
- El hook pre-commit que instala `npm install` también lo hace automáticamente.
- Incluye `src/version.json` en el mismo commit que el cambio.
- Nunca reinicies ni disminuyas este contador.

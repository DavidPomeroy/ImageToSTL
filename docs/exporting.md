<!-- Part of the Image → 3D Print Toolkit documentation. [← Back to the README](../README.md) -->

# Bambu Studio notes

- Meshes are manifold (boundary-only heightfield meshing) — no non-manifold
  repair prompts.
- On import, the 3MF loads as a **single object with multiple parts** (one
  assembly object referencing one mesh object per color), so the parts stay
  aligned and each takes one extruder. Bambu Studio shows its standard
  color-mapping dialog (the same one used for colored OBJ/3MF imports): it
  lists the part colors and lets you confirm the filament mapping — click OK
  and each part lands on its own extruder. Parts also carry per-part extruder
  metadata (`Metadata/model_settings.config`) so the assignment is pre-set.
- Bambu Studio deliberately ignores project settings
  (`Metadata/project_settings.config`) in files it did not create, so the
  filament colors come from the color-mapping dialog / your own filament
  choices.

// Font upload helper shared by the Text, Badge and Label tools. Loads a
// user-supplied font file into the document and returns the family name for
// `ctx.font`, or reports the problem with a toast and returns null.

import { emitToast } from "./toast";
import { checkFontFile } from "./uploadGuard";

export async function loadUploadedFont(file: File): Promise<string | null> {
  const problem = checkFontFile(file);
  if (problem) {
    emitToast(problem);
    return null;
  }
  const name = file.name.replace(/\.[^.]+$/, "") || "CustomFont";
  try {
    const buf = await file.arrayBuffer();
    const face = new FontFace(name, buf);
    const loaded = await face.load();
    document.fonts.add(loaded);
    return name;
  } catch (e) {
    console.error(e);
    emitToast(
      "Couldn’t read that font file — use a TTF, OTF, WOFF or WOFF2 font."
    );
    return null;
  }
}

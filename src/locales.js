// The editor's own texts, so no plugin repeats them in its manifest: registered with the
// host the first time a plugin asks for them. Keys start with `photo.`.

export const LOCALES = {
  en: {
    'photo.edit': "Edit photo",
    'photo.saveCopy': "Save a copy",
    'photo.reset': "Undo all changes",
    'photo.rotateLeft': "Rotate left",
    'photo.rotateRight': "Rotate right",
    'photo.flipH': "Mirror left–right",
    'photo.flipV': "Mirror top–bottom",
    'photo.crop': "Part to keep (drag, or use the arrow keys)",
    'photo.uncrop': "Whole picture",
    'photo.brightness': "Brightness",
    'photo.contrast': "Contrast",
    'photo.saturation': "Saturation",
    'photo.longest': "Longest side (px)",
    'photo.cancel': "Cancel",
    'photo.loading': "Opening…",
    'photo.leaveTitle': "Leave without saving {name}?",
    'photo.leaveText': "The changes will be lost.",
    'photo.leave': "Leave",
    'photo.error.image_decode': "This picture can't be read by the browser.",
    'photo.error.image_too_big': "This picture is too large to edit.",
    'photo.error.image_encode': "The browser couldn't save this picture.",
  },
  fr: {
    'photo.edit': "Retoucher la photo",
    'photo.saveCopy': "Enregistrer une copie",
    'photo.reset': "Annuler les retouches",
    'photo.rotateLeft': "Pivoter à gauche",
    'photo.rotateRight': "Pivoter à droite",
    'photo.flipH': "Miroir gauche-droite",
    'photo.flipV': "Miroir haut-bas",
    'photo.crop': "Partie à garder (faire glisser, ou flèches)",
    'photo.uncrop': "Image entière",
    'photo.brightness': "Luminosité",
    'photo.contrast': "Contraste",
    'photo.saturation': "Saturation",
    'photo.longest': "Grand côté (px)",
    'photo.cancel': "Annuler",
    'photo.loading': "Ouverture…",
    'photo.leaveTitle': "Quitter sans enregistrer {name} ?",
    'photo.leaveText': "Les retouches seront perdues.",
    'photo.leave': "Quitter",
    'photo.error.image_decode': "Le navigateur ne sait pas lire cette image.",
    'photo.error.image_too_big': "Cette image est trop grande pour être retouchée.",
    'photo.error.image_encode': "Le navigateur n'a pas pu enregistrer cette image.",
  },
  de: {
    'photo.edit': "Foto bearbeiten",
    'photo.saveCopy': "Kopie speichern",
    'photo.reset': "Alle Änderungen verwerfen",
    'photo.rotateLeft': "Nach links drehen",
    'photo.rotateRight': "Nach rechts drehen",
    'photo.flipH': "Links-rechts spiegeln",
    'photo.flipV': "Oben-unten spiegeln",
    'photo.crop': "Ausschnitt (ziehen oder Pfeiltasten)",
    'photo.uncrop': "Ganzes Bild",
    'photo.brightness': "Helligkeit",
    'photo.contrast': "Kontrast",
    'photo.saturation': "Sättigung",
    'photo.longest': "Längste Seite (px)",
    'photo.cancel': "Abbrechen",
    'photo.loading': "Wird geöffnet…",
    'photo.leaveTitle': "Ohne Speichern von {name} verlassen?",
    'photo.leaveText': "Die Änderungen gehen verloren.",
    'photo.leave': "Verlassen",
    'photo.error.image_decode': "Der Browser kann dieses Bild nicht lesen.",
    'photo.error.image_too_big': "Dieses Bild ist zu groß zum Bearbeiten.",
    'photo.error.image_encode': "Der Browser konnte dieses Bild nicht speichern.",
  },
};

const registered = new WeakSet();

/** The host's `t`, with the editor's texts known to it. */
export function photoText(api) {
  if (!registered.has(api.i18n)) {
    for (const [locale, strings] of Object.entries(LOCALES)) api.i18n.addTranslations(locale, strings);
    registered.add(api.i18n);
  }
  return api.i18n.t;
}

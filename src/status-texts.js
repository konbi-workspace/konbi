// The status bar's own texts, registered with the host as the editor's are (locales.js).

import { textsFor } from './texts.js';

export const STATUS_LOCALES = {
  en: {
    'status.label': "Storage",
    'status.used': "{used} of {quota} used",
    'status.usedShort': "{used} of {quota}",
    'status.usedOnly': "{used} used",
    'status.free': "{free} free",
    'status.almost': "Almost full",
    'status.full': "Storage full",
    'status.items': "{count} items",
    'status.items_one': "1 item",
    'status.selected': "{count} selected",
    'status.selected_one': "1 selected",
  },
  fr: {
    'status.label': "Espace de stockage",
    'status.used': "{used} utilisés sur {quota}",
    'status.usedShort': "{used} sur {quota}",
    'status.usedOnly': "{used} utilisés",
    'status.free': "{free} libres",
    'status.almost': "Presque plein",
    'status.full': "Espace plein",
    'status.items': "{count} éléments",
    'status.items_one': "1 élément",
    'status.selected': "Sélection : {count}",
    'status.selected_one': "Sélection : 1",
  },
  de: {
    'status.label': "Speicherplatz",
    'status.used': "{used} von {quota} belegt",
    'status.usedShort': "{used} von {quota}",
    'status.usedOnly': "{used} belegt",
    'status.free': "{free} frei",
    'status.almost': "Fast voll",
    'status.full': "Speicher voll",
    'status.items': "{count} Elemente",
    'status.items_one': "1 Element",
    'status.selected': "{count} ausgewählt",
    'status.selected_one': "1 ausgewählt",
  },
};

/** The host's `t`, with the status bar's texts known to it. */
export const statusText = textsFor(STATUS_LOCALES);

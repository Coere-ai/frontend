import type { Messages } from "../types";

export const goodbye: Messages["goodbye"] = {
  metaTitle: "Merci d'avoir essayé Coere",
  metaDescription: "Coere a été retiré de ce navigateur.",
  heading: "Merci d'avoir essayé Coere",
  lede: "Coere n'est plus dans ce navigateur. Votre compte et la sauvegarde de votre mémoire sur coere.ai restent jusqu'à ce que vous les supprimiez depuis la page de votre compte.",
  question: "Pourquoi l'avez-vous retiré ?",
  reasons: {
    did_not_use: "Je ne l'utilisais pas assez",
    not_working: "Il ne marchait pas avec mon IA",
    privacy: "La confidentialité m'inquiète",
    slow: "Il ralentissait mon navigateur",
    switched: "J'utilise autre chose",
    other: "Autre chose",
  },
  noteLabel: "Autre chose à nous dire ?",
  noteHint: "Facultatif, 300 caractères au plus",
  send: "Envoyer",
  sending: "Envoi",
  pickOne: "Choisissez d'abord une raison.",
  thanks: "Merci. Nous lisons chaque réponse.",
  again: "Vous avez changé d'avis ?",
  againLink: "Réinstallez Coere.",
};

import type { Messages } from "../types";

export const goodbye: Messages["goodbye"] = {
  metaTitle: "Gracias por probar Coere",
  metaDescription: "Coere se ha quitado de este navegador.",
  heading: "Gracias por probar Coere",
  lede: "Coere ya no está en este navegador. Tu cuenta y la copia de tu memoria en coere.ai se quedan hasta que las borres en la página de tu cuenta.",
  question: "¿Por qué lo quitaste?",
  reasons: {
    did_not_use: "No lo usaba lo suficiente",
    not_working: "No funcionaba con mi IA",
    privacy: "Me preocupa la privacidad",
    slow: "Hacía lento mi navegador",
    switched: "Uso otra cosa",
    other: "Otro motivo",
  },
  noteLabel: "¿Algo más que quieras contarnos?",
  noteHint: "Opcional, hasta 300 caracteres",
  send: "Enviar",
  sending: "Enviando",
  pickOne: "Elige primero un motivo.",
  thanks: "Gracias. Leemos todas las respuestas.",
  again: "¿Has cambiado de idea?",
  againLink: "Instala Coere de nuevo.",
};

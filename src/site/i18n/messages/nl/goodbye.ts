import type { Messages } from "../types";

export const goodbye: Messages["goodbye"] = {
  metaTitle: "Bedankt voor het proberen van Coere",
  metaDescription: "Coere is uit deze browser verwijderd.",
  heading: "Bedankt voor het proberen van Coere",
  lede: "Coere staat niet meer in deze browser. Je account en de back-up van je geheugen op coere.ai blijven bestaan tot je ze verwijdert op je accountpagina.",
  question: "Waarom heb je het verwijderd?",
  reasons: {
    did_not_use: "Ik gebruikte het te weinig",
    not_working: "Het werkte niet bij mijn AI",
    privacy: "Ik maak me zorgen over privacy",
    slow: "Het maakte mijn browser traag",
    switched: "Ik gebruik iets anders",
    other: "Iets anders",
  },
  noteLabel: "Wil je ons nog iets vertellen?",
  noteHint: "Optioneel, tot 300 tekens",
  send: "Versturen",
  sending: "Bezig met versturen",
  pickOne: "Kies eerst een reden.",
  thanks: "Dank je. We lezen elk antwoord.",
  again: "Toch van gedachten veranderd?",
  againLink: "Installeer Coere opnieuw.",
};

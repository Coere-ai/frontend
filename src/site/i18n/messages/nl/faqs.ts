import type { Messages } from "../types";

export const faqs: Messages["faqs"] = {
  home: [
    {
      q: "Wat is Coere?",
      a: "Coere is een draagbare AI-geheugenlaag die van jou is. Coere Connect, een Chrome-extensie, bewaart je chats met de AI's die je gebruikt op je computer, bouwt er één geheugengraaf van en voegt de juiste context toe aan elke nieuwe chat terwijl je typt.",
      link: "Wat draagbaar AI-geheugen betekent",
    },
    {
      q: "Met welke AI's werkt Coere?",
      a: "{ais}. Ze voeden allemaal hetzelfde geheugen, dus een nieuwe chat in een van hen begint bij wat je al in de andere zei.",
    },
    {
      q: "Wat is het verschil tussen Coere en het geheugen van ChatGPT of Claude?",
      a: "Het eigen geheugen van elke AI is gebouwd uit wat je die AI vertelde, en het blijft in die AI. Claude en Gemini kunnen nu met de hand een samenvatting uit een andere AI importeren. Coere bouwt één geheugen uit je chats in elke AI, bewaart elke herinnering naast de chats waar ze vandaan komt en toont op een regel boven het chatvak wat er in een chat gaat voordat je verstuurt.",
      link: "Overstappen van ChatGPT naar Claude",
    },
    {
      q: "Waar wordt mijn geheugen bewaard, en wie kan het lezen?",
      a: "Elke chat wordt op je computer bewaard. Coere vraagt waaruit het geheugen gebouwd mag worden, en niets gaat naar een AI voordat je ja zegt. Een app kan je geheugen alleen lezen met een token dat jij toestaat, en dat token kun je op elk moment intrekken.",
    },
    {
      q: "Is Coere ook voor teams en ontwikkelaars?",
      a: "Ja. Coere Solutions bouwt één gedeeld geheugen van een bedrijf en zijn klanten, en een concept over één klant krijgt alleen het geheugen van die klant. Coere Forge geeft apps en AI-agents het geheugen van een persoon via een API, een MCP-server en SDK's voor TypeScript en Python, met toestemming van die persoon.",
      link: "Geheugen voor AI-agents",
    },
    {
      q: "Wie steunt Coere?",
      a: "Not Yet Ventures. In december 2026 haalde Coere zijn eerste investering op bij Not Yet Ventures, tegen een waardering van 2 miljoen dollar. Het geld gaat naar een betere tool, een goede lancering van Coere Connect en Forge openstellen voor ontwikkelaars.",
      link: "Lees het nieuws over de investering",
    },
    {
      q: "Kan ik Coere nu al gebruiken?",
      a: "Nog niet. Coere zit in de prelancering en de wachtlijst is open. Tot de lancering kun je de oprichters mailen over Coere voor jou, je team of je app.",
      link: "Mail de oprichters",
    },
  ],
  titles: {
    pricing: "Vragen over prijzen",
    connect: "Vragen over Coere Connect",
    solutions: "Vragen over Coere Solutions",
    forge: "Vragen over Coere Forge",
  },
  pricing: [
    {
      q: "Is Coere gratis?",
      a: "Ja, voor één persoon. Coere Connect is gratis, met onbeperkt overzetten tussen AI's en onbeperkt extraheren van je chats. Alles staat eerst lokaal, met een back-up op coere.ai.",
    },
    {
      q: "Wat kost Coere voor een team?",
      a: "Het Team-abonnement van Coere Solutions heeft geen vaste prijs. Je krijgt beveiliging op bedrijfsniveau, single sign-on, auditlogs, een gedeeld teamgeheugen en beheer van uitnodigingen, rollen en toegang. Bespreek het met de oprichters.",
    },
    {
      q: "Hoe werken de prijzen voor ontwikkelaars?",
      a: "Coere Forge rekent af op gebruik, per gebruiker van je app. Je krijgt de geheugen-API, een MCP-server voor je agents, SDK's voor TypeScript en Python, en tokens met beperkte rechten die de persoon kan intrekken. Ontwikkelaars op de wachtlijst krijgen bij de lancering 1.000 gratis credits.",
      link: "Op de wachtlijst voor ontwikkelaars",
    },
  ],
  connect: [
    {
      q: "Wat is Coere Connect?",
      a: "Coere Connect is een Chrome-extensie die je chatgeschiedenis uit {ais} op je computer bewaart. Hij bouwt uit die chats één geheugen dat van jou is en geeft elke nieuwe chat de juiste context terwijl je typt.",
    },
    {
      q: "Hoe zet ik mijn ChatGPT-geheugen over naar Claude?",
      a: "Alles extraheren bewaart elke ChatGPT-chat op je computer, en Coere bouwt er geheugen uit zodra jij ja zegt. In een nieuwe Claude-chat toont een regel boven het chatvak wat Coere toevoegt, en je kunt het aanpassen voordat je verstuurt.",
      link: "Van ChatGPT naar Claude",
    },
    {
      q: "Waar worden mijn chats bewaard?",
      a: "Op je computer. Coere vraagt waaruit het geheugen gebouwd mag worden, en er gaat niets naar een AI tot jij ja zegt. De back-up van het geheugen op coere.ai kun je zelf uitzetten.",
    },
    {
      q: "Is Coere Connect gratis?",
      a: "Ja, voor één persoon, met onbeperkt overzetten tussen AI's en onbeperkt extraheren van je chats. Coere Connect komt binnenkort in de Chrome Web Store, en de wachtlijst is open tot de lancering.",
    },
  ],
  solutions: [
    {
      q: "Wat is Coere Solutions?",
      a: "Coere Solutions is AI-geheugen voor teams. Het bouwt één gedeeld geheugen van je bedrijf, zijn mensen en zijn klanten uit de chats die je team al heeft in de AI's die het gebruikt.",
    },
    {
      q: "Hoe houdt Coere het geheugen van elke klant apart?",
      a: "Elke klant heeft een map met contactpersonen, afspraken en beslissingen. Een concept over één klant krijgt alleen het geheugen van die klant, en de regel boven het chatvak noemt de klant voordat je verstuurt.",
    },
    {
      q: "Kunnen we een klant overdragen of verwijderen?",
      a: "Ja. Exporteer één klant naar een bestand dat een collega kan importeren, of verwijder alles over een klant als het werk klaar is. Coere controleert daarna dat er niets over is.",
    },
    {
      q: "Wat kost Coere Solutions?",
      a: "Het Team-abonnement heeft geen vaste prijs. Je krijgt single sign-on, auditlogs, een gedeeld teamgeheugen en beheer van uitnodigingen, rollen en toegang. Praat met de oprichters, dan laten ze je alles zien.",
    },
  ],
  forge: [
    {
      q: "Wat is Coere Forge?",
      a: "Coere Forge is een geheugen-API voor ontwikkelaars, met toestemming van de gebruiker. Een REST-API, een MCP-server en SDK's voor TypeScript en Python laten je apps en AI-agents het geheugen lezen dat iemand al heeft opgebouwd, met een token dat die persoon toestaat.",
    },
    {
      q: "Is er een MCP-server voor geheugen?",
      a: "Ja. Hetzelfde geheugen en hetzelfde token zijn beschikbaar als MCP-tools op /mcp via HTTP, of via stdio met coere-server mcp. Tools zoals get_profile, search_memory en context_for_draft horen bij elk token.",
      link: "Bekijk alle MCP-tools",
    },
    {
      q: "Kan een app iemands geheugen veranderen?",
      a: "Alleen door iets voor te stellen. Een herinnering voorstellen is het enige wat een app mag schrijven, en er verandert niets tot de persoon het accepteert. De persoon kan een token altijd intrekken, en dan werkt het meteen niet meer.",
    },
    {
      q: "Is er een gehoste Coere-API?",
      a: "Nog niet. Vandaag draait de API op coere-server, die de persoon op zijn eigen computer of server draait. Een gehoste dienst op coere.ai staat gepland, en ontwikkelaars op de wachtlijst krijgen bij de lancering 1.000 gratis credits.",
    },
  ],
};

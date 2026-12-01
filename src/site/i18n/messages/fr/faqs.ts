import type { Messages } from "../types";

export const faqs: Messages["faqs"] = {
  home: [
    {
      q: "Qu’est-ce que Coere ?",
      a: "Coere est une couche de mémoire d’IA portable qui vous appartient. Coere Connect, une extension Chrome, enregistre sur votre ordinateur vos conversations avec les IA que vous utilisez, en tire un seul graphe de mémoire et ajoute le bon contexte à chaque nouvelle conversation pendant que vous tapez.",
      link: "Ce que veut dire une mémoire d’IA portable",
    },
    {
      q: "Avec quelles IA Coere fonctionne-t-il ?",
      a: "{ais}. Toutes alimentent la même mémoire, donc une nouvelle conversation sur l’une d’elles part de ce que vous avez déjà dit sur les autres.",
    },
    {
      q: "En quoi Coere diffère-t-il de la mémoire de ChatGPT ou de Claude ?",
      a: "La mémoire propre à chaque IA se construit à partir de ce que vous avez dit à cette IA, et elle y reste. Claude et Gemini peuvent désormais importer à la main un résumé venu d’une autre IA. Coere construit une seule mémoire à partir de vos conversations sur toutes les IA, garde chaque souvenir à côté des conversations dont il vient et vous montre ce qui entre dans une conversation, sur une ligne au-dessus de la zone de saisie, avant l’envoi.",
      link: "Passer de ChatGPT à Claude",
    },
    {
      q: "Où ma mémoire est-elle conservée, et qui peut la lire ?",
      a: "Chaque conversation est enregistrée sur votre ordinateur. Coere vous demande à partir de quoi construire la mémoire, et rien ne part vers une IA sans votre accord. Une app ne peut lire votre mémoire qu’avec un jeton que vous autorisez, et vous pouvez le révoquer à tout moment.",
    },
    {
      q: "Coere s’adresse-t-il aussi aux équipes et aux développeurs ?",
      a: "Oui. Coere Solutions construit une mémoire partagée d’une entreprise et de ses clients, et un brouillon sur un client ne reçoit que la mémoire de ce client. Coere Forge donne aux apps et aux agents d’IA la mémoire d’une personne via une API, un serveur MCP et des SDK TypeScript et Python, avec l’accord de cette personne.",
      link: "La mémoire des agents d’IA",
    },
    {
      q: "Qui soutient Coere ?",
      a: "Not Yet Ventures. En décembre 2026, Coere a levé son premier chèque auprès de Not Yet Ventures, sur une valorisation de 2 millions de dollars. Il sert à améliorer l’outil, à bien lancer Coere Connect et à ouvrir Forge aux développeurs.",
      link: "Lire l’annonce de la levée",
    },
    {
      q: "Puis-je utiliser Coere aujourd’hui ?",
      a: "Pas encore. Coere est en prélancement et la liste d’attente est ouverte. D’ici le lancement, vous pouvez écrire aux fondateurs au sujet de Coere pour vous, votre équipe ou votre app.",
      link: "Écrire aux fondateurs",
    },
  ],
  titles: {
    pricing: "Questions sur les tarifs",
    connect: "Questions sur Coere Connect",
    solutions: "Questions sur Coere Solutions",
    forge: "Questions sur Coere Forge",
  },
  pricing: [
    {
      q: "Coere est-il gratuit ?",
      a: "Oui, pour une personne. Coere Connect est gratuit, avec des transferts illimités entre IA et une extraction illimitée de vos conversations. Tout reste d’abord en local, avec une sauvegarde sur coere.ai.",
    },
    {
      q: "Combien coûte Coere pour une équipe ?",
      a: "L’offre Team de Coere Solutions n’a pas de prix catalogue. Elle comprend une sécurité de niveau entreprise, l’authentification unique, des journaux d’audit, une mémoire d’équipe partagée et des contrôles d’administration. Parlez-en avec les fondateurs.",
    },
    {
      q: "Comment fonctionne la tarification pour les développeurs ?",
      a: "Coere Forge est facturé à l’usage, par utilisateur de votre app. Il comprend l’API de mémoire, un serveur MCP pour vos agents, des SDK TypeScript et Python, et des jetons à portée limitée que la personne peut révoquer. Les développeurs inscrits sur la liste d’attente reçoivent 1 000 crédits gratuits au lancement.",
      link: "Rejoindre la liste d’attente des développeurs",
    },
  ],
  connect: [
    {
      q: "Qu’est-ce que Coere Connect ?",
      a: "Coere Connect est une extension Chrome qui enregistre sur votre ordinateur l’historique de vos conversations avec {ais}. Il en tire une mémoire qui vous appartient et ajoute le bon contexte à chaque nouvelle conversation pendant que vous tapez.",
    },
    {
      q: "Comment transférer ma mémoire ChatGPT vers Claude ?",
      a: "Tout extraire enregistre chaque conversation ChatGPT sur votre ordinateur, et Coere en tire une mémoire dès que vous dites oui. Dans une nouvelle conversation Claude, une ligne au-dessus de la zone de saisie montre ce que Coere va ajouter, et vous pouvez le modifier avant d’envoyer.",
      link: "Passer de ChatGPT à Claude",
    },
    {
      q: "Où sont gardées mes conversations ?",
      a: "Sur votre ordinateur. Coere vous demande à partir de quoi construire la mémoire, et rien ne part vers une IA tant que vous n’avez pas dit oui. La sauvegarde de la mémoire sur coere.ai peut être désactivée quand vous voulez.",
    },
    {
      q: "Coere Connect est-il gratuit ?",
      a: "Oui, pour une personne, avec des transferts illimités entre IA et une extraction illimitée de vos conversations. Coere Connect arrive bientôt sur le Chrome Web Store, et la liste d’attente reste ouverte jusqu’au lancement.",
    },
  ],
  solutions: [
    {
      q: "Qu’est-ce que Coere Solutions ?",
      a: "Coere Solutions est une mémoire d’IA pour les équipes. Il construit une mémoire partagée de votre entreprise, de ses collaborateurs et de ses clients à partir des conversations que votre équipe a déjà avec ses IA.",
    },
    {
      q: "Comment Coere garde-t-il la mémoire de chaque client à part ?",
      a: "Chaque client a un dossier avec ses contacts, ses engagements et ses décisions. Un brouillon sur un client ne reçoit que la mémoire de ce client, et la ligne au-dessus de la zone de saisie nomme le client avant l’envoi.",
    },
    {
      q: "Peut-on transmettre ou supprimer un client ?",
      a: "Oui. Exportez un client dans un fichier qu’un collègue peut importer, ou supprimez tout ce qui concerne un client à la fin d’une mission. Coere vérifie ensuite qu’il ne reste rien.",
    },
    {
      q: "Combien coûte Coere Solutions ?",
      a: "L’offre Team n’a pas de prix catalogue. Elle comprend l’authentification unique, des journaux d’audit, une mémoire d’équipe partagée et des contrôles d’administration. Parlez aux fondateurs, ils vous feront faire le tour.",
    },
  ],
  forge: [
    {
      q: "Qu’est-ce que Coere Forge ?",
      a: "Coere Forge est une API de mémoire pour les développeurs, soumise à l’accord de l’utilisateur. Une API REST, un serveur MCP et des SDK TypeScript et Python permettent à vos apps et à vos agents d’IA de lire la mémoire qu’une personne a déjà construite, avec un jeton qu’elle autorise.",
    },
    {
      q: "Existe-t-il un serveur MCP de mémoire ?",
      a: "Oui. La même mémoire et le même jeton sont servis comme outils MCP sur /mcp en HTTP, ou en stdio avec coere-server mcp. Des outils comme get_profile, search_memory et context_for_draft viennent avec chaque jeton.",
      link: "Voir tous les outils MCP",
    },
    {
      q: "Une app peut-elle modifier la mémoire d’une personne ?",
      a: "Seulement en suggérant. Suggérer un souvenir est la seule écriture dont dispose une app, et rien ne change tant que la personne ne l’a pas accepté. La personne peut révoquer un jeton à tout moment, et il cesse aussitôt de fonctionner.",
    },
    {
      q: "Existe-t-il une API Coere hébergée ?",
      a: "Pas encore. Aujourd’hui, l’API est servie par coere-server, que la personne fait tourner sur son propre ordinateur ou serveur. Un service hébergé sur coere.ai est prévu, et les développeurs inscrits sur la liste d’attente reçoivent 1 000 crédits gratuits au lancement.",
    },
  ],
};

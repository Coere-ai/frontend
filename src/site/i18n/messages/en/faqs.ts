/**
 * The questions on the home page, the pricing page and the product pages,
 * each answered in a few plain sentences that stand on their own. {ais} is every AI Coere saves chats from, as a
 * list in the page's language. A `link` is the label of the link under
 * the answer; where it goes stays in src/site/content/faqs.ts.
 */
export const faqs = {
  home: [
    {
      q: "What is Coere?",
      a: "Coere is a portable AI memory layer you own. Coere Connect, a Chrome extension, saves your chats from the AIs you use on your computer, builds one memory graph from them, and adds the right context to each new chat as you type.",
      link: "What portable AI memory means",
    },
    {
      q: "Which AIs does Coere work with?",
      a: "{ais}. They all feed the same memory, so a new chat on any of them starts from what you already said on the others.",
    },
    {
      q: "How is Coere different from ChatGPT or Claude memory?",
      a: "Each AI's own memory is built from what you told that AI, and it stays inside that AI. Claude and Gemini can now import a summary from another AI by hand. Coere builds one memory from your chats on every AI, keeps each memory beside the chats it came from, and shows what goes into a chat on a line above the chat box before you send.",
      link: "Moving from ChatGPT to Claude",
    },
    {
      q: "Where is my memory kept, and who can read it?",
      a: "Every chat is saved on your computer. Coere asks what to build memory from, and nothing goes to an AI until you say yes. An app can read your memory only with a token you allow, and you can revoke that token at any time.",
    },
    {
      q: "Is Coere for teams and developers too?",
      a: "Yes. Coere Solutions builds one shared memory of a company and its clients, and a draft about one client only gets that client's memory. Coere Forge gives apps and AI agents a person's memory through an API, an MCP server and TypeScript and Python SDKs, with that person's permission.",
      link: "Memory for AI agents",
    },
    {
      q: "Who backs Coere?",
      a: "Not Yet Ventures. In December 2026 Coere raised its first check from Not Yet Ventures, at a $2 million valuation. It goes to making the tool better, launching Coere Connect well and opening Forge to developers.",
      link: "Read the funding news",
    },
    {
      q: "Can I use Coere today?",
      a: "Not yet. Coere is in pre-launch and the waitlist is open. Until launch, you can email the founders about Coere for you, your team or your app.",
      link: "Email the founders",
    },
  ],
  /** The heading over each page's own questions. */
  titles: {
    pricing: "Questions about pricing",
    connect: "Questions about Coere Connect",
    solutions: "Questions about Coere Solutions",
    forge: "Questions about Coere Forge",
  },
  /** The pricing page's questions. "Can I use Coere today?" from the home list closes it. */
  pricing: [
    {
      q: "Is Coere free?",
      a: "Yes, for one person. Coere Connect is free, with unlimited transfers between AIs and unlimited extraction of your chats. It is local first, with a backup on coere.ai.",
    },
    {
      q: "What does Coere cost for a team?",
      a: "The Team plan for Coere Solutions has no list price. It includes enterprise security, single sign on, audit logs, a shared team memory and admin controls. Talk it through with the founders.",
    },
    {
      q: "How does developer pricing work?",
      a: "Coere Forge is usage based, priced per user of your app. It covers the memory API, an MCP server for your agents, TypeScript and Python SDKs, and scoped tokens the person can revoke. Developers on the waitlist get 1,000 free credits at launch.",
      link: "Join the developer waitlist",
    },
  ],
  /** Coere Connect's page. {ais} is every AI it saves chats from. */
  connect: [
    {
      q: "What is Coere Connect?",
      a: "Coere Connect is a Chrome extension that saves your chat history from {ais} on your computer. It builds one memory you own from those chats and adds the right context to each new chat as you type.",
    },
    {
      q: "How do I move my ChatGPT memory to Claude?",
      a: "Extract all saves every ChatGPT chat on your computer, and Coere builds memory from them once you say yes. In a new Claude chat, a line above the chat box shows what Coere will add, and you can change it before you send.",
      link: "Moving from ChatGPT to Claude",
    },
    {
      q: "Where are my chats kept?",
      a: "On your computer. Coere asks what to build memory from, and nothing goes to an AI until you say yes. The memory backup on coere.ai is yours to turn off.",
    },
    {
      q: "Is Coere Connect free?",
      a: "Yes, for one person, with unlimited transfers between AIs and unlimited extraction of your chats. Coere Connect is close to the Chrome Web Store, and the waitlist is open until it launches.",
    },
  ],
  /** Coere Solutions' page. */
  solutions: [
    {
      q: "What is Coere Solutions?",
      a: "Coere Solutions is team AI memory. It builds one shared memory of your company, its people and its clients from the chats your team already has on the AIs it uses.",
    },
    {
      q: "How does Coere keep each client's memory apart?",
      a: "Each client has a folder with its contacts, promises and decisions. A draft about one client only gets that client's memory, and the line above the chat box names the client before you send.",
    },
    {
      q: "Can we hand off or delete a client?",
      a: "Yes. Export one client to a file a teammate can import, or delete everything about a client when the work ends. Coere then checks that nothing is left.",
    },
    {
      q: "How much does Coere Solutions cost?",
      a: "The Team plan has no list price. It includes single sign on, audit logs, a shared team memory and admin controls. Talk to the founders, and they will show you around.",
    },
  ],
  /** Coere Forge's page. */
  forge: [
    {
      q: "What is Coere Forge?",
      a: "Coere Forge is a user-permissioned memory API for developers. A REST API, an MCP server and TypeScript and Python SDKs let your apps and AI agents read the memory a person already built, with a token that person allows.",
    },
    {
      q: "Is there an MCP memory server?",
      a: "Yes. The same memory and the same token are served as MCP tools at /mcp over HTTP, or over stdio with coere-server mcp. Tools such as get_profile, search_memory and context_for_draft come with every token.",
      link: "See every MCP tool",
    },
    {
      q: "Can an app change a person's memory?",
      a: "Only by suggesting. Suggest a memory is the one write an app has, and nothing changes until the person accepts it. The person can revoke a token at any time, and it stops working at once.",
    },
    {
      q: "Is there a hosted Coere API?",
      a: "Not yet. Today the API is served by coere-server, which the person runs on their own computer or host. A hosted service at coere.ai is planned, and developers on the waitlist get 1,000 free credits at launch.",
    },
  ],
} as const;

import type { Messages } from "../types";

export const faqs: Messages["faqs"] = {
  home: [
    {
      q: "¿Qué es Coere?",
      a: "Coere es una capa de memoria de IA portátil que te pertenece. Coere Connect, una extensión de Chrome, guarda en tu ordenador tus chats con las IA que usas, construye con ellos un único grafo de memoria y añade el contexto adecuado a cada chat nuevo mientras escribes.",
      link: "Qué significa una memoria de IA portátil",
    },
    {
      q: "¿Con qué IA funciona Coere?",
      a: "{ais}. Todas alimentan la misma memoria, así que un chat nuevo en cualquiera de ellas parte de lo que ya dijiste en las demás.",
    },
    {
      q: "¿En qué se diferencia Coere de la memoria de ChatGPT o Claude?",
      a: "La memoria propia de cada IA se construye con lo que le contaste a esa IA y se queda dentro de ella. Claude y Gemini ya pueden importar a mano un resumen de otra IA. Coere construye una sola memoria con tus chats en todas las IA, guarda cada recuerdo junto a los chats de los que salió y te muestra lo que entra en un chat, en una línea sobre el cuadro de chat, antes de enviarlo.",
      link: "Pasar de ChatGPT a Claude",
    },
    {
      q: "¿Dónde se guarda mi memoria y quién puede leerla?",
      a: "Cada chat se guarda en tu ordenador. Coere te pregunta con qué construir la memoria, y nada llega a una IA hasta que dices que sí. Una app solo puede leer tu memoria con un token que tú autorices, y puedes revocarlo en cualquier momento.",
    },
    {
      q: "¿Coere también es para equipos y desarrolladores?",
      a: "Sí. Coere Solutions construye una memoria compartida de una empresa y sus clientes, y un borrador sobre un cliente solo recibe la memoria de ese cliente. Coere Forge da a las apps y a los agentes de IA la memoria de una persona a través de una API, un servidor MCP y SDK para TypeScript y Python, con el permiso de esa persona.",
      link: "Memoria para agentes de IA",
    },
    {
      q: "¿Quién respalda a Coere?",
      a: "Not Yet Ventures. En diciembre de 2026, Coere recibió su primera inversión de Not Yet Ventures, con una valoración de 2 millones de dólares. Sirve para mejorar la herramienta, lanzar bien Coere Connect y abrir Forge a los desarrolladores.",
      link: "Lee la noticia de la inversión",
    },
    {
      q: "¿Puedo usar Coere hoy?",
      a: "Todavía no. Coere está en prelanzamiento y la lista de espera está abierta. Hasta el lanzamiento, puedes escribir a los fundadores sobre Coere para ti, tu equipo o tu app.",
      link: "Escribe a los fundadores",
    },
  ],
  titles: {
    pricing: "Preguntas sobre los precios",
    connect: "Preguntas sobre Coere Connect",
    solutions: "Preguntas sobre Coere Solutions",
    forge: "Preguntas sobre Coere Forge",
  },
  pricing: [
    {
      q: "¿Coere es gratis?",
      a: "Sí, para una persona. Coere Connect es gratis, con transferencias ilimitadas entre IA y extracción ilimitada de tus chats. Funciona primero en local, con una copia de seguridad en coere.ai.",
    },
    {
      q: "¿Cuánto cuesta Coere para un equipo?",
      a: "El plan Team de Coere Solutions no tiene precio de lista. Incluye seguridad empresarial, inicio de sesión único, registros de auditoría, una memoria compartida del equipo y controles de administración. Habla con los fundadores para verlo juntos.",
    },
    {
      q: "¿Cómo funcionan los precios para desarrolladores?",
      a: "Coere Forge se paga según el uso, por usuario de tu app. Incluye la API de memoria, un servidor MCP para tus agentes, SDK para TypeScript y Python, y tokens con permisos que la persona puede revocar. Los desarrolladores de la lista de espera reciben 1.000 créditos gratis en el lanzamiento.",
      link: "Únete a la lista de espera para desarrolladores",
    },
  ],
  connect: [
    {
      q: "¿Qué es Coere Connect?",
      a: "Coere Connect es una extensión de Chrome que guarda en tu ordenador tu historial de chats de {ais}. Construye con esos chats una memoria que es tuya y añade el contexto adecuado a cada chat nuevo mientras escribes.",
    },
    {
      q: "¿Cómo paso mi memoria de ChatGPT a Claude?",
      a: "Extraer todo guarda en tu ordenador cada chat de ChatGPT, y Coere construye memoria con ellos cuando dices que sí. En un chat nuevo de Claude, una línea sobre el cuadro de chat muestra lo que Coere añadirá, y puedes cambiarlo antes de enviar.",
      link: "Pasar de ChatGPT a Claude",
    },
    {
      q: "¿Dónde se guardan mis chats?",
      a: "En tu ordenador. Coere te pregunta con qué construir la memoria, y nada va a una IA hasta que dices que sí. La copia de seguridad de la memoria en coere.ai la puedes desactivar cuando quieras.",
    },
    {
      q: "¿Coere Connect es gratis?",
      a: "Sí, para una persona, con transferencias ilimitadas entre IA y extracción ilimitada de tus chats. Coere Connect está a punto de llegar a la Chrome Web Store, y la lista de espera está abierta hasta el lanzamiento.",
    },
  ],
  solutions: [
    {
      q: "¿Qué es Coere Solutions?",
      a: "Coere Solutions es memoria de IA para equipos. Construye una memoria compartida de tu empresa, su gente y sus clientes con los chats que tu equipo ya tiene en las IA que usa.",
    },
    {
      q: "¿Cómo mantiene Coere separada la memoria de cada cliente?",
      a: "Cada cliente tiene una carpeta con sus contactos, compromisos y decisiones. Un borrador sobre un cliente solo recibe la memoria de ese cliente, y la línea sobre el cuadro de chat nombra al cliente antes de enviar.",
    },
    {
      q: "¿Podemos traspasar o borrar un cliente?",
      a: "Sí. Exporta un cliente a un archivo que un compañero puede importar, o borra todo lo relativo a un cliente cuando termina el trabajo. Después, Coere comprueba que no queda nada.",
    },
    {
      q: "¿Cuánto cuesta Coere Solutions?",
      a: "El plan Team no tiene precio de lista. Incluye inicio de sesión único, registros de auditoría, una memoria compartida del equipo y controles de administración. Habla con los fundadores y te lo enseñarán.",
    },
  ],
  forge: [
    {
      q: "¿Qué es Coere Forge?",
      a: "Coere Forge es una API de memoria para desarrolladores que funciona con el permiso del usuario. Una API REST, un servidor MCP y SDK para TypeScript y Python permiten a tus apps y agentes de IA leer la memoria que una persona ya construyó, con un token que esa persona autoriza.",
    },
    {
      q: "¿Hay un servidor MCP de memoria?",
      a: "Sí. La misma memoria y el mismo token se ofrecen como herramientas MCP en /mcp por HTTP, o por stdio con coere-server mcp. Herramientas como get_profile, search_memory y context_for_draft vienen con cada token.",
      link: "Ver todas las herramientas MCP",
    },
    {
      q: "¿Puede una app cambiar la memoria de una persona?",
      a: "Solo sugiriendo. Sugerir un recuerdo es la única escritura que tiene una app, y nada cambia hasta que la persona lo acepta. La persona puede revocar un token cuando quiera, y deja de funcionar al instante.",
    },
    {
      q: "¿Hay una API de Coere alojada?",
      a: "Todavía no. Hoy la API la sirve coere-server, que la persona ejecuta en su propio ordenador o servidor. Hay prevista una versión alojada en coere.ai, y los desarrolladores de la lista de espera reciben 1.000 créditos gratis en el lanzamiento.",
    },
  ],
};

import type { AppEvent, AppEventKind } from "@/lib/v1/events";

/**
 * The privacy policy's words, shown at /privacy. Every line is taken from
 * docs/accounts.md and the code it describes. The owner (and a lawyer if
 * possible) must review this text before launch, and must give the
 * controller's legal name and postal address, which it leaves out until
 * then. When a fact changes in the product, change it here in the same
 * commit, and move PRIVACY_EFFECTIVE.
 */

/** The day this text took effect, as a date and as the page says it. */
export const PRIVACY_EFFECTIVE = "2026-12-06";
export const PRIVACY_EFFECTIVE_LABEL = "December 6, 2026";

/**
 * What each field of a usage statistics entry holds, as POST
 * /api/v1/events takes it (src/lib/v1/events.ts). privacy.test.ts holds
 * the keys to the fields the route keeps, so a new field cannot ship unnamed.
 */
export const USAGE_FIELDS: Record<keyof AppEvent, string> = {
  kind: "which feature you used, from the fixed list below",
  count: "how many times",
  tokensSaved: "for memory sent into a chat, how many tokens Coere estimates it saved you",
  tokensSent: "for memory sent into a chat, how many tokens it put into the chat",
  ai: "which AI the use was about, such as ChatGPT or Claude: where a saved chat came from, or where memory went",
  hour: "the hour it happened in, in UTC",
};

/** Each feature a count can name, in the words the policy uses (held to APP_EVENT_KINDS by privacy.test.ts). */
export const USAGE_KINDS: Record<AppEventKind, string> = {
  extract_chat: "a chat saved into Coere",
  extract_all: "an Extract all run",
  transfer: "a chat transferred to another AI",
  context_import: "memory added to a chat by Add my context",
  memory_search: "a memory search",
  cori_chat: "a chat with Cori",
  action_run: "a Coere Action",
  rewrite: "a Rewrite",
  voice: "a use of voice mode",
  file_upload: "a file added to a chat",
  memory_built: "a finished memory build",
  onboarding_done: "the end of setup",
};

/** One part of the policy: a heading, its paragraphs, and an optional list after them. */
export type PrivacySection = { id: string; title: string; paragraphs: string[]; list?: string[]; after?: string[] };

/** The AI sites the extension works on, as siteConfig.summary names them. */
const AI_SITES = "ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Grok, Copilot, Meta AI and Kimi";

export const privacySummary: string[] = [
  "Coere saves the AI chats you choose to your coere.ai account, and builds your memory from them on coere.ai using Anthropic's Claude. coere.ai's proxy keeps no request and no answer to Claude, only counts.",
  "When you type in a chat, Coere sends the last words of your draft to coere.ai to pick the memories that fit. coere.ai never keeps your draft.",
  "Your chats and memory are stored encrypted at rest, kept only for your account until you delete them, and never used to train a model.",
  "You can see, download and delete what coere.ai keeps on your account page, turn usage statistics off, and change your cookie choice at any time.",
  "Coere does not sell your data and does not train any model on it.",
];

export const privacySections: PrivacySection[] = [
  {
    id: "who",
    title: "Who runs Coere",
    paragraphs: [
      "Coere AI runs the website coere.ai and the Coere extension for Chrome, called Coere Connect, and decides how the data this policy describes is used. This policy covers both. It says what each one reads, what it keeps, where it goes, why, and how you control it.",
      "Questions, requests and complaints go to {email}. That address reaches the person who runs Coere.",
    ],
  },
  {
    id: "extension",
    title: "What the extension reads on AI sites",
    paragraphs: [
      `Coere works on ${AI_SITES}. It reads a chat there only when you ask it to: Extract chat, Extract all, Transfer chat, or a request to Cori, Coere's agent. It saves what it reads to your coere.ai account, and in a folder on your computer if you choose one.`,
      "If you turn on Save new chats as they happen for an AI, Coere saves each new exchange there once the reply has finished. It never saves a temporary chat.",
      "Coere reads the text in an AI's chat box only for features that need it:",
    ],
    list: [
      "With Search as I type on, it reads the box after each pause and sends what you typed to coere.ai, which searches your saved chats and memory. With it off, it reads the box only while the search sheet is open, and sends what you type in the sheet.",
      "With Add my context to chats on, it sends the last words of your draft, up to 200, to coere.ai as you type, and coere.ai picks the memories that fit. When you send, it puts them in front of your message, so the AI site receives them as part of your message.",
      "Until your memory has enough in it, Add my context to chats picks from your saved chats instead. In Auto, when you send, it puts short excerpts of the closest chats in front of your message, each with its chat's title, the AI site it came from and its date, so the AI site receives them as part of your message. API keys, card numbers and passwords are taken out of the excerpts. In Suggest, it only shows them. It never takes them from a temporary chat, the chat you are in, a chat outside what Coere builds memory from, or a sensitive chat unless Include sensitive memories in Add my context is on.",
    ],
    after: [
      "coere.ai never keeps your draft and never logs its words. What it keeps of an answer, for 10 minutes so the send can be recorded, is the ids and hashes of the memories it offered. Your draft is never sent to a model.",
      "Browser Use is off until you turn it on. When you then ask Cori to act on a page, Coere reads that page and sends a short text view of it to Claude, and the names of its buttons and fields to Jev (below). When a page can only be read as a picture, it sends a screenshot of that tab for that step and keeps no copy. To write an email it sends your request, your writing style, related memories and up to three of your past emails it found in Gmail, and for a reply the email you are answering. For a task that uses workers, Chrome asks for access to all sites while it runs; the workers send the text of every page they read to Claude, and Coere gives the access back when the task ends. It never sends passwords, card numbers or one time codes.",
      "Coere Actions send Claude what each one needs. Rewrite sends the text you selected, in Google Docs or any text box, with your writing style and related memories. Coere Forms and Apply send a form's field names to Jev to match them to your memories, and send Claude only the questions that need a written answer, with the memories that may answer them, such as your name, contact details, schooling and past jobs. Apply also sends the job's text from its page. You review every answer before anything is sent to the form.",
      "With Add memory on any website turned on, Coere reads the text of the box you are in only when you press its shortcut or the toolbar button. It sends those words to coere.ai to choose memories, and coere.ai keeps no copy. Nothing goes to the site until you press Add, and then only the memories you left ticked. Sensitive memories are always left out.",
      "Voice mode turns your speech into text on your computer. The audio never leaves it and is never stored. The words then go to Cori like a typed line. The speech models download once from Hugging Face.",
    ],
  },
  {
    id: "browser",
    title: "What stays in your browser",
    paragraphs: [
      "The extension keeps your coere.ai sign in in your browser's storage: a device token, your username and your account's email (below). A chat it saved waits there until it reaches your coere.ai account, which is at once while you are online, and the titles of chats still waiting show in your dashboard.",
      "Your saved chats and your memory are kept on coere.ai, as the next sections say.",
    ],
  },
  {
    id: "chats",
    title: "Your saved chats on coere.ai",
    paragraphs: [
      "Each chat Coere saves goes to your coere.ai account right after it is saved, or when your browser is next online: its messages, its title, the AI it came from, the chat's id on that site, its project's name and its times. Coere saves only chats from the AIs you chose, never a temporary chat, and never a chat from an AI or project you left out.",
      "For ChatGPT, Claude and Gemini, Coere sends the site's own data for the chat. coere.ai reads it at once and keeps it 7 days, so a fix to how it is read can read it again, then deletes it. Data that could not be read is kept until it can be, for 30 days at most.",
      "coere.ai keeps your saved chats until you delete them or your account. Your account sees them in every browser it signs in to. Deleting a chat in your Library removes it, its text pieces and the memory only it backed, and Coere does not save that chat again unless you save it by hand. Each plan has a limit on how much chat it stores.",
      "Your chats sit in coere.ai's database and in a private storage bucket, encrypted at rest. Only coere.ai's server reads them, for your account alone. The admin panel never shows chat text.",
    ],
  },
  {
    id: "requests",
    title: "What goes to coere.ai and on to Anthropic",
    paragraphs: [
      "Coere builds your memory with Claude, Anthropic's model, on coere.ai, from the chats you saved there. For each chat it sends its new messages, a few earlier messages for context, and the memories they may update. Before sending, it removes API keys, card numbers and passwords it finds. A build goes on with your browser closed. A question you ask Cori, the page text Browser Use and its workers read, and what Rewrite, Coere Forms and Apply send go the same way.",
      "These requests go to coere.ai's proxy, which checks your account, adds Coere's own key and forwards them to Anthropic's API. Anthropic's terms for API data apply to them. Large reads can go as a batch, which Anthropic keeps for 29 days.",
      "Some text also goes through coere.ai to Jev, a classifier run by TypeSafe: short pieces of your saved chats, which it sorts into categories; each line you type to Cori that its own rules do not understand, so Jev can tell what you are asking before Claude sees it; for Ask for more, your request with the names and first lines of the memories it may add; for Ask Cori, the names of the memories your draft matched, never the draft; and the names of a page's buttons and fields for Browser Use. When coere.ai has no Jev key, the chat pieces and Cori's lines go to Claude instead.",
      "coere.ai's proxy keeps no request and no answer. For each one it records only the account, the device, the model, the token numbers, the cost, the status, how long it took and Anthropic's id for the request.",
      "Coere's admins can ask an assistant in the admin panel about the site, which also uses Claude. Their question and what the assistant reads to answer it go through coere.ai to Anthropic. That is mostly totals, such as sign ups or spend. When the question is about a person, it can include their username, display name, plan, dates, device count and last network address, and their email only when the question is about an email address. It never includes your chats, memories, codes, keys or passwords. coere.ai keeps no question and no answer, only the same usage record, with no account on it.",
      "One exception keeps you from paying twice. Each memory request carries two codes kept with your memory, which name no chat. If a build stops while a request runs, coere.ai lets it finish and keeps its answer for 24 hours, locked with one of the codes, which the proxy does not keep. When the build asks again, it gets that answer back and nothing is charged again. The kept answer is deleted after 24 hours.",
    ],
  },
  {
    id: "backup",
    title: "Your memory on coere.ai",
    paragraphs: [
      "Coere keeps your memory on coere.ai, in a private file for your account that only coere.ai's server opens: your memories with their quotes, the documents Coere writes from them (such as a project's notes or plan), where each build stands, and your memory choices, such as forgotten facts and blocked topics. Add my context, Search chats and your dashboard read it there. You can download it at any time with Download memory file on your account page at coere.ai/account.",
      "If you are in an organization, your memories in its shared sections also go into its shared memory, as the Coere for Teams part below says.",
      "The Memory backup part of your account page, and Back up memory to coere.ai, Include sensitive memories in the backup and Delete memory copy in Coere's Settings, are for a separate memory copy that earlier test builds of Coere uploaded. Such a copy holds your memories with their quotes and the titles of the chats they come from. It never holds the chats themselves, their links or the projects they sit in, or a document Coere keeps word for word from a chat, such as a resume, offer or contract you pasted, your own draft or code you used. It keeps each chat's id on its AI's site, which is part of the chat's link. With Include sensitive memories in the backup off, the Health, Money, and Beliefs and values sections are left out whole, and a memory Coere holds for you to confirm is never in the copy. Turning the backup off or Delete memory copy deletes that copy. Neither changes your memory on coere.ai.",
      "If a memory build breaks and you cannot start it again, the person who runs Coere can reset your memory when you ask. coere.ai then stops the build, deletes your memory, where its build stood, any memory copy and your part of your organization's shared memory, and gives you the free first build again. Coere in your browser asks you to start again. Your account, saved chats, settings and usage records stay.",
    ],
  },
  {
    id: "settings",
    title: "Synced settings",
    paragraphs: [
      "Your Coere settings sync through your account, so each browser you connect gets the same ones. coere.ai stores them with your account:",
    ],
    list: [
      "which AIs Coere works on, and which AIs and projects you left out of memory",
      "memory and context choices, such as Add my context, core memory in each AI and the sensitive memories switch for Add my context",
      "for Browser Use, its level, its model and the list of sites you told it never to open, kept as each site's address without a path",
      "voice, display, file and similar preferences",
    ],
    after: [
      "Whether Browser Use is turned on never syncs; you turn it on in each browser yourself. You can see when your settings last changed under Your data on your account page.",
    ],
  },
  {
    id: "usage",
    title: "Usage statistics",
    paragraphs: [
      "Every 10 minutes the extension sends coere.ai counts of how you use Coere. They are numbers and fixed names only. They never hold chat text, titles, memory text, what you searched for, a chat's link, a site's address, a key or a memory's section. Each entry holds:",
    ],
    list: [
      ...Object.entries(USAGE_FIELDS).map(([field, words]) => `${field}: ${words}`),
      `The features counted are ${Object.values(USAGE_KINDS).join(", ")}.`,
    ],
    after: [
      "coere.ai adds them into totals for you, for your organization and for the whole product, by hour and by day, so the person who runs Coere can see how much it is used, which AIs people use it with and at what times. The admin panel shows each account's totals with its username.",
      "Usage statistics are on when you make an account, and the sign up page says so. If your browser sends Global Privacy Control when you sign up, they start off. You can turn them off at any time with Share usage statistics on your account page. While they are off, the extension stops sending them and coere.ai stores and adds nothing it receives. Delete my usage statistics, beside it, removes the totals kept for you and cuts your account off the counts already stored, which then name nobody.",
      "While you share usage statistics, Coere also sends how long saving a chat, an Extract all run and a memory build took, how many chats, characters, memories and failures they had, and for a context import the tokens of the chats behind the memories and of the block that went. These are numbers only, added into totals for the whole product by day and AI, with no row for any person. While usage statistics are off, Coere sends none and coere.ai stores none.",
      "A few counts stay with usage statistics off, because Coere needs them to run or to bill: the end of your first memory build, which ends the free first build; each model request, as the next sections say; and how many accounts were active in each hour, day, week and month, which is a number with no row for any person, taken from when Coere last reached coere.ai. With usage statistics off, your tokens saved stop counting toward your organization's totals.",
    ],
  },
  {
    id: "account",
    title: "Your account",
    paragraphs: [
      "Your account is a username, your email and a password. Your account holds your username, your email, a display name if you set one, your plan and limits, your backup and usage statistics choices, when you joined and when you were last seen. Sign in runs through Supabase Auth: coere.ai passes your password to it, and it keeps the password hashed. The extension never sees your password. An account made before coere.ai asked for an email has a made up address at users.coere.ai that receives no mail, until you add your own at your next sign in.",
      "Google sign in shares your name, email and profile picture with Coere. coere.ai keeps your picture's address on your account and shows the picture on your account page, in your dashboard and to Coere's admins.",
      "coere.ai uses your email to send you a 6 digit code: when you sign up, when you sign in on a device your account has not used in the last 30 days, when you set a new password, and when you add an email. Beyond these it sends only the emails under Emails from Coere below. Each email is sent through Resend. coere.ai keeps a short record of each one it sends (the address, the kind of email, when and whether it was delivered) for 90 days, never the code itself, and stores only a keyed hash of each code, deleted a day later. A browser you confirm with a code is remembered as trusted for 30 days of use, by a random id in a cookie; a new password forgets every trusted browser. Each browser may make one account, and one network may make 3 accounts a day; this keeps one person from making many accounts, and the person who runs Coere can make an exception.",
      "For each browser you connect, coere.ai keeps a name such as Chrome on macOS, the extension's id and version, and when it was last used.",
      "For security, coere.ai records sign ins, failed tries, connected and revoked browsers, requests it refused and similar events, each with your network address, a keyed hash of it, your country and the page asked for. The address itself is kept 30 days so abuse can be seen and blocked, then deleted; the keyed hash stays with the record. If an address is blocked, or let past a limit by the person who runs Coere, that address is kept while the block or exception lasts and 30 days after. It does not record every request, only these events.",
      "coere.ai sets these cookies without asking, because the site needs them. The list under Cookies and storage, at the end of this page, gives each one's purpose and how long it lasts:",
    ],
    list: [
      "coere_consent remembers your cookie choice for 180 days.",
      "The sign in cookies, sb-<project>-auth-token, keep your session for up to 400 days, until you sign out. Scripts cannot read them.",
      "coere_signed_in holds only the value 1, so the menu shows Dashboard instead of Sign in.",
      "coere_device holds a random id for this browser, signed by coere.ai, for the limit of accounts per browser and trusted devices. It lasts 400 days.",
      "coere_pending holds a sign up, sign in or password reset for up to 15 minutes while you type the code from your email, sealed so only coere.ai can read it.",
      "coere_connect holds the random state of a connect request for up to 15 minutes after you sign in or sign up from the page Coere opens to connect, so that page can connect Coere without a press. Scripts cannot read it.",
      "coere_google holds where to go next for up to 10 minutes while you continue with Google, sealed so only coere.ai can read it.",
      "coere_growth holds an invite or a friend's referral code for up to 30 days, until you make your account, sealed so only coere.ai can read it.",
      "coere_ext holds the id of your Coere extension, so the dashboard can talk to it. Signing out clears it.",
      "coere_stats keeps the person who runs Coere signed in to the admin pages. Visitors never get it.",
    ],
    after: [
      "The site also keeps a few things in your browser's storage that hold no id: coere.dashboard.reloaded, so the dashboard reloads at most once; coere.connect.auto, so the connect page connects Coere on its own at most once a tab; coere-invite-opening, so a personal invite page plays its opening once a tab; and for the product previews on our pages, coere-console, coere.memory.view and coere.solution.scope. The person who runs Coere also keeps coere.admin.dbmap.positions.v1, where they dragged the tables on the admin database map, and coere.admin.navWidth and coere.admin.assistantWidth, how wide they made the admin sidebar and assistant.",
    ],
  },
  {
    id: "growth",
    title: "Installs, invites and referrals",
    paragraphs: [
      "When you install Coere, it makes a random install id and sends coere.ai one message with that id, the extension's version and your browser's language. It carries no account, chat or address of a page. coere.ai stores the id, the version, the language and when it arrived, and no network address. Coere puts the same id in the address it opens to make your account, and tells it to the coere.ai sign up page when that page asks; if the first message never arrived, coere.ai stores the id and the version the same way then. coere.ai links the install to the account you make or connect there. Making an account needs an installed Coere; this only guides people to install first, and the limits on making accounts are the ones described above.",
      "When you remove Coere, Chrome opens a coere.ai page with the install id, which marks that install as removed. The page asks why, if you want to say: one choice and a short note. The note is shown only to the person who runs Coere and is deleted after 12 months. An install's record is kept while Coere is installed and deleted 25 months after it was removed.",
      "Every account has a referral link. When a friend opens it, coere.ai counts the open for you, keeps the code in the coere_growth cookie in your friend's browser, and records the referral when they make an account. It never shows you their name. When your friend has connected Coere and built their first memory within 30 days, your account gets $5 of credit, kept in a ledger with your account. To keep this fair, coere.ai compares the new account's browser, install and network with yours, using the trusted browsers, installs and 30 day security records it already keeps, and stores no new data for it. The person who runs Coere can see, void and restore referrals.",
      "The team may send a personal invite link. An invite holds what the team typed: a name, an optional note and company line, the plan it gives and for how long, and when it was opened and used. It is kept until the team deletes it. The free plan it gives is kept with your account.",
      "coere.ai keeps a record of each open, sign up, redeemed invite and referral step for 25 months, with the account it concerns where there is one.",
    ],
  },
  {
    id: "organizations",
    title: "Organizations",
    paragraphs: [
      "Coere for Teams lets a company's people read one shared memory. Only the Coere operator creates an organization, and a person is in at most one.",
      "A member's memories in the organization's shared sections (Work, unless an admin picks others) go into the shared memory, with the titles of the chats they come from. Sensitive memories, and the Health, Money, and Beliefs and values sections, never go in. Every member sees who brought each shared memory, the list of members with their roles and join dates, how many tokens each saved and memories each shared, and the organization's totals, including its AI cost this month. Your memory outside the shared sections stays yours.",
      "Admins also invite coworkers, remove members, change roles and the shared sections, and decide what each member may read and whether their memory goes in. You can turn off Share my memory or leave at any time, though an organization's only admin must name another admin before leaving. Either removes your part of the shared memory.",
      "The person who runs Coere can open an account's or an organization's memory in Coere's admin panel, for support. It is never opened on its own, and every view is logged. The admin panel also shows each account's username, plan, devices and usage.",
    ],
  },
  {
    id: "analytics",
    title: "Site analytics",
    paragraphs: [
      "coere.ai counts its own visits with its own code, and only after you allow site statistics in the cookie banner or in Cookie settings. Until you choose, and if you say no, it sends and stores nothing. Global Privacy Control and Do Not Track count as a no. It does not run on the account pages: sign in, sign up, password reset, sign out, connect, your account, the dashboard and the welcome page. For each page view it records:",
    ],
    list: [
      "the page, and the site you came from",
      "the device, browser and operating system, worked out from your browser's user agent when the visit arrives; the user agent itself is not stored",
      "your approximate location (country, region, city, and coordinates rounded to about 11 km) as Vercel reports it from your network address, which is not stored",
      "how long you read, how far you scrolled and which parts of the page you read",
      "the buttons you press that are marked for counting, and links that leave the site",
    ],
    after: [
      "To tell a returning visit from a new one, your browser keeps a random id, site.vid, in its local storage, and a new one after 395 days. Visits are tied to that id, so they are about one browser, but the id is never joined to your account. Turning site statistics off deletes it at once. An older form of it, coere_vid, is moved into site.vid if you say yes and deleted if you say no. You can change your choice at any time with Cookie settings, at the foot of every page, on this page and on your account page.",
    ],
  },
  {
    id: "errors",
    title: "Error reports",
    paragraphs: [
      "When something on coere.ai or in Coere's own pages goes wrong in your browser, such as a script error or a warning the browser prints, a short report goes to coere.ai so the faults can be found and fixed. This happens whether you are signed in or not, and needs no cookie. It never comes from a chat site, so it never holds your chats, your memory, chat titles, codes or keys. Each report is cleaned in your browser and again on coere.ai: web addresses lose everything after the page's path, and emails, long numbers and anything that looks like a key or a token are taken out. A report holds:",
    ],
    list: [
      "whether it was an error or a warning, its message and where in the code it happened, cut short",
      "the page of coere.ai, or which Coere page, it came from",
      "the browser and operating system, such as Chrome on macOS, worked out from your browser's user agent; the user agent itself is not stored",
      "the version of the site or of Coere",
      "your account, if you were signed in; nothing that identifies you if you were not",
    ],
    after: [
      "No network address is stored with a report. Only the Coere team reads them, in the admin panel. They are deleted after 30 days.",
    ],
  },
  {
    id: "lists",
    title: "The waitlist and interest emails",
    paragraphs: [
      "If you join the developer waitlist, or say you are interested in Coere Connect or Coere for Teams, coere.ai stores your email, which list you joined, the page, the time and a keyed hash of your network address. Coere uses your email to tell you about that product: when it opens, and news about it, as the next section says. To be taken off a list, use the unsubscribe link in any of those emails, or write to {email}.",
    ],
  },
  {
    id: "campaign-email",
    title: "Emails from Coere",
    paragraphs: [
      "Now and then the person who runs Coere sends an email to people on the waitlist or the interest lists, to people who have an account, or to people who used a personal invite: news about Coere, an invite to try it, or a product update. Each is sent through Resend, from Coere's own address.",
      "Every one of these emails has an unsubscribe link at its foot, and mail apps that support it show an Unsubscribe button beside it. The link opens a page with one button, Confirm unsubscribe, so a mail scanner that opens links cannot unsubscribe you by mistake; the Unsubscribe button in your mail app works in one click. Either way coere.ai records your address as unsubscribed and never sends you this kind of email again. Emails about your account, such as sign in codes, still come, since the account needs them. An address that bounces for good, or that marks one of these emails as spam, gets none again either.",
      "For each of these emails coere.ai keeps the address, your first name and username when you have an account, which email it was, and when it was sent, delivered, opened and clicked, so the person who runs Coere can see whether it arrived and how many people read it. Resend learns of an open from a small image in the email and of a click from a link that passes through it first; coere.ai keeps only the time and the count, never which link you clicked. Opens are approximate: some mail apps load every image, and others load none. The record of each email is kept 90 days. The list of who got a campaign is kept 400 days, then deleted. The list of unsubscribed addresses is kept for as long as Coere sends email, so the choice holds.",
    ],
  },
  {
    id: "forms",
    title: "The contact form, Request access and job applications",
    paragraphs: [
      "Each of these forms stores what you type, the time, and a keyed hash of your network address, which helps stop spam. Only the Coere team reads them, in the admin panel. Nothing is shared or sold, and none of it is used for advertising.",
    ],
    list: [
      "Contact: your name, email, company if you give one, the topic and your message, so we can read it and reply by email. Kept 12 months after it arrives.",
      "Request access: your name, email, company and what you will use Coere for, if you give them, so we can decide and send you an invite. We email you once to say it arrived, and again with your personal invite if it is approved. Kept 12 months after the decision, or 12 months after it arrives while it waits.",
      "Job applications: the role, your name, email, the link you give, why Coere, your resume and the time you agreed we may keep it, so the team can consider you. The resume is kept in a private storage bucket that only coere.ai's server can reach, under a random name; the team downloads it through a link that works for 60 seconds. We email you once to say it arrived. The application and the resume are deleted 12 months after it arrives, or sooner if you ask.",
      "If a notice address is set, the team also gets a short email when a form arrives.",
    ],
    after: ["To have any of these deleted sooner, write to {email}."],
  },
  {
    id: "where",
    title: "Who else handles your data, and where",
    paragraphs: ["coere.ai uses these services to run. Each handles your data only to provide its service to Coere:"],
    list: [
      "Supabase holds the database, sign in and file storage. Memory copies sit in a private storage bucket, each person's in their own folder.",
      "Vercel hosts coere.ai and runs its server, including the step that forwards model requests. It reads your network address to place a visit and to deliver each page.",
      "Anthropic answers the model requests, and TypeSafe answers the Jev requests, as described above.",
      "Resend sends the emails with your codes and the emails from Coere. It receives your email address and the email itself, and tells coere.ai whether each email was delivered, opened or clicked.",
      "Cal.com runs the booking calendar, only after you allow it or press Load Cal.com. It then sets its own cookies and receives your network address.",
      "Hugging Face serves the speech models voice mode downloads once. It sees your network address, as any download does, and receives no audio.",
    ],
    after: [
      "These services may handle data outside your country, including in the United States. Where the law where you live requires a safeguard for such a transfer, Coere relies on the safeguards in each service's data processing terms, such as the European Commission's standard contractual clauses. Write to {email} to ask which applies.",
    ],
  },
  {
    id: "bases",
    title: "Why Coere may use your data",
    paragraphs: ["Where the law asks for a reason, Coere relies on these:"],
    list: [
      "To give you what you signed up for: your account, the model requests that build your memory and run Cori, the memory backup, synced settings, your organization's shared memory, and the usage records that bill and limit your use.",
      "Coere's legitimate interest in keeping accounts safe: the security records, the email codes, trusted devices, and the limits on sign in and sign up.",
      "Coere's legitimate interest in keeping coere.ai and Coere working: error reports, which hold no network address and are kept 30 days.",
      "Coere's legitimate interest in knowing how Coere is used, so it can be made better: usage statistics. They are counts only, the sign up page says they are on, and you can turn them off in one click.",
      "Your consent: site statistics and the Cal.com booking calendar, which run only after you allow them and stop when you withdraw.",
      "Your request: the waitlist and interest lists, the emails about them, the contact form, Request access, and anything you write to us about.",
      "Coere's legitimate interest in telling the people who have an account about Coere: the emails from Coere to account holders, each with a one click unsubscribe.",
      "Your consent, given on the form, and the steps toward a job you ask for: a job application and its resume.",
    ],
  },
  {
    id: "deletion",
    title: "How long Coere keeps your data, and deleting it",
    paragraphs: [
      "Your account and what it holds stay until you delete them. Your saved chats stay until you delete them, and your memory until it is reset at your request or you delete your account. You can download your memory as a .coere file at any time with Download memory file on your account page.",
      "To delete your account, sign in at coere.ai/account, choose Delete account and type your username. coere.ai then removes your part of your organization's shared memory, your saved chats, your memory, any memory copy and every other file in your folder, revokes your browsers, and deletes your profile, settings, devices, totals and the usage statistics kept for you. If you are your organization's only admin, make another member an admin first.",
      "Some records stay after you delete your account, with your account removed from them: the usage records of each model request (model, tokens, cost, status, duration and Anthropic's id for the request), the feature counts and the security records. They no longer carry your account, but they are pseudonymous, not anonymous: a security record keeps the keyed hash of a network address, and a usage record keeps Anthropic's request id, so someone with access to coere.ai's systems could in some cases link them back to you. The product's totals and your organization's past totals keep your numbers too, in sums that name nobody. The record of emails sent to you keeps your address until it is 90 days old, then it is deleted. The list of who got a campaign keeps your address for 400 days. If you unsubscribed, your address stays on the unsubscribed list, so no campaign email reaches you again.",
    ],
    list: [
      "Site statistics, feature counts and security records are deleted 25 months after they were made. The network address in a security record is deleted after 30 days. A blocked or excepted address is deleted 30 days after the block or exception ends.",
      "The usage statistics kept for you, by day and by hour, and the days you used Coere, are deleted after 25 months, with your account, or when you press Delete my usage statistics.",
      "Install records are deleted 25 months after Coere was removed, and a removal note after 12 months. Growth records (opens, sign ups and referral steps) are deleted after 25 months. Referrals, credit and free plans stay with your account.",
      "Error reports are deleted after 30 days. Deleting your account removes your account from them.",
      "The usage records of model requests are kept as billing records.",
      "The waitlist and interest lists are kept until you ask to be taken off.",
      "Contact requests are deleted 12 months after they arrive, access requests 12 months after the decision, and job applications with their resumes 12 months after they arrive.",
      "Anthropic keeps a batch of model requests for 29 days.",
      "Each cookie lasts as the list under Cookies and storage says.",
    ],
    after: [
      "Removing the extension from Chrome removes what it keeps in your browser, chats still waiting to upload among them. Your chats and memory on coere.ai stay with your account until you delete them. Files it saved to a folder you chose stay there until you delete them.",
    ],
  },
  {
    id: "rights",
    title: "Your rights",
    paragraphs: ["Depending on where you live, you have these rights over the data coere.ai keeps about you, and Coere gives them to everyone:"],
    list: [
      "To see it and get a copy: Your data on your account page shows what coere.ai keeps, Download my data gives all of it as one JSON file, and Download memory file gives your memory.",
      "To correct it: change your name, username and password on your account page.",
      "To delete it: Delete in your Library for a saved chat, and Delete account, Memory backup and Delete my usage statistics on your account page.",
      "To object to or limit a use: turn usage statistics off on your account page, and say no to site statistics in Cookie settings.",
      "To withdraw consent at any time, with Cookie settings. It does not undo what was done before.",
      "To take your data elsewhere: the JSON file and the .coere file are open formats.",
    ],
    after: [
      "For anything the account page does not do, write to {email}. Coere answers within one month, and asks only what it needs to know the request is yours.",
      "Coere honours Global Privacy Control and Do Not Track: with either, coere.ai runs no site statistics and no booking calendar and shows no cookie banner, and an account made with Global Privacy Control starts with usage statistics off.",
      "If you think Coere handles your data wrongly, you can complain to the data protection authority where you live or work. Please write to {email} first, so Coere can try to put it right.",
    ],
  },
  {
    id: "security",
    title: "Security",
    paragraphs: ["coere.ai protects what it holds like this:"],
    list: [
      "Device tokens and connect codes are stored only as SHA-256 hashes, never as the plain value.",
      "Network addresses are kept only in security records, for 30 days, and after that only as a keyed hash, except a blocked or excepted address, which is kept while the block or exception lasts and 30 days after.",
      "Every database table has row level security on, so a signed in person can read only their own rows.",
      "Saved chats, memory files and memory copies sit in private storage, encrypted at rest. Only coere.ai's server reads them, for your account alone, and an organization's shared memory is read through the server after it checks you are a member.",
      "Coere's secret keys for Anthropic, TypeSafe and Supabase live only on coere.ai's server, never in the extension.",
    ],
  },
  {
    id: "sell",
    title: "No selling, no training",
    paragraphs: [
      "Coere does not sell your data. It does not share it with anyone beyond the services named on this page, which run Coere for you. Coere does not train any model on your data.",
    ],
  },
  {
    id: "chrome",
    title: "Chrome Web Store",
    paragraphs: [
      "The use of information that the Coere extension receives follows the Chrome Web Store User Data Policy, including the Limited Use requirements. The extension uses that information only to give you Coere's features as this page describes.",
    ],
  },
  {
    id: "children",
    title: "Children",
    paragraphs: [
      "Coere is not for children under 13, and Coere does not knowingly collect data from them. If you believe a child under 13 has an account, write to {email}.",
    ],
  },
  {
    id: "changes",
    title: "Changes to this policy",
    paragraphs: [
      "When this policy changes, this page shows the new text and a new effective date.",
      `This policy is effective from ${PRIVACY_EFFECTIVE_LABEL}.`,
    ],
  },
];

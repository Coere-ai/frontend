# The admin panel

Every page of `/admin`, signed in with the `USER` and `PASSWORD` the run was
started with, over a made up world: 312 accounts, six organizations, two
months of AI use by model, a month of site visits, the security log and the
email log. The panel is near black, with a sidebar on the left that groups
its pages under Overview, People, Money, Trust and Site. Taken by
`scripts/screenshots/run.mjs`; the full pages are linked.

<p align="center">
  <img src="statistics.webp" width="100%" alt="Statistics for December 2026: accounts, active today, in 7 days and in 30 days, confirmed sign ups, chats saved, memory sent, tokens moved, AI tokens and AI spend, each against the 30 days before, then the last year as a grid of days and the peak times" />
  <br />
  <sub>Statistics: the running totals against the month before, the last year day by day, and the peak times.</sub>
</p>

| | |
|---|---|
| <img src="analytics.webp" alt="Site analytics: views, visitors, time and conversion, traffic by day, what people read, every page, a world map, countries, regions, cities, devices and where they came from" /><br /><sub>Analytics: the site's visits, pages and sources</sub> | <img src="users.webp" alt="Users: accounts, suspended, live devices and cost this month, confirmed sign ups by day, and the list of accounts with their chats, tokens, AI spend, last active, plan, status and devices" /><br /><sub>Users: every account (the first screens of the list)</sub> |
| <img src="user.webp" alt="One account, maya_collins: plan, admin of Fernhill Creative, cost, tokens saved, memories, chats, requests and more, her last year, dollar limits, access, Set a new password, Set the username, AI limits, devices and the knowledge graph button" /><br /><sub>One account</sub> | <img src="user-graph.webp" alt="The same account with its knowledge graph opened" /><br /><sub>Its knowledge graph, opened by a click and logged</sub> |
| <img src="organizations.webp" alt="Organizations: totals, Create an organization, and every organization with members, plan, tokens saved, memories, chats and cost" /><br /><sub>Organizations, and the only place one is made</sub> | <img src="organization.webp" alt="Fernhill Creative: members with roles, access and sharing, add a member, settings with the shared sections, open invites and the graph button" /><br /><sub>One organization</sub> |
| <img src="organization-graph.webp" alt="Fernhill Creative's shared knowledge graph opened: the Work section with each memory and the member who brought it" /><br /><sub>Its shared graph, with who brought each memory</sub> | <img src="interested.webp" alt="Interested: the developer waitlist, Coere Connect and Coere for Teams, each joined by day with the newest, with Download CSV and Export all" /><br /><sub>Interested: the waitlist and both interest lists</sub> |
| <img src="spending.webp" alt="Spending for December 2026: spent this month, today, the batch share and storage, cost per day by model, cost per model and per kind of call, each model in full, and the top spending accounts with their limits" /><br /><sub>Spending: what the AI and storage cost, by day, by model and by account</sub> | <img src="limits.webp" alt="Limits: the monthly ceiling for every account, a daily limit for everyone, and the accounts with their own limits" /><br /><sub>Limits</sub> |
| <img src="security.webp" alt="Security: sign ins, failures, rate limits, scanner probes, blocked addresses and more over 30 days, the blocked addresses with Block an address, the addresses seen, recent events, lifts, ended blocks, sign ins by day, and the operator's own memory views" /><br /><sub>Security: the log, blocks and lifts, and who opened whose memory</sub> | <img src="email.webp" alt="Email: emails sent, delivered, on the way, bounced, not sent and the delivered share over 30 days, emails by day, each kind of code with its count, and the messages with their address, kind, status and time" /><br /><sub>Email: every code and note the site sent, and what became of it. In a local run the emails go to a folder and the page says so</sub> |
| <img src="launch.webp" alt="Launch countdown: Coere Connect and Coere for Teams, each saying where it shows, with a small preview of what the page says now, the launch moment and Show the countdown" /><br /><sub>Launch: the countdowns on /install and /try-teams</sub> | <img src="database.webp" alt="Database: size, tables, estimated rows and storage, each table with Row Level Security and policies, and the storage buckets and largest folders" /><br /><sub>Database</sub> |
| <img src="sign-in.webp" alt="The admin sign in on near black: username and password" /><br /><sub>The panel's own sign in</sub> | |

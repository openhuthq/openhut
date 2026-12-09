import type { ConnectionKind } from '@openhut/common/connections/connection.ts'
import type { TeamTemplate } from '@openhut/common/templates.ts'
import { randomLook, type Eyewear, type Extra, type Hat, type Look } from '../../lib/face.ts'

export const CATEGORIES = ['All', 'Engineering', 'GTM', 'Support', 'Product', 'Team'] as const
export type Category = (typeof CATEGORIES)[number]

export type Example = { ask: string; answer: string }

export type Template = {
  id: string
  name: string
  face: string
  summary: string
  about: string
  category: Exclude<Category, 'All'>
  featured?: boolean
  apps: ConnectionKind[]
  examples: Example[]
  instructions: string
  kickoff?: string
  team?: TeamTemplate
}

type Wear = { body: number; hat?: Hat; eyewear?: Eyewear; extra?: Extra }

function faceOf({ id, wear }: { id: string; wear: Wear }): string {
  const look: Look = { ...randomLook({ seed: `template_${id}` }), body: wear.body, hat: wear.hat ?? null, eyewear: wear.eyewear ?? null, extra: wear.extra ?? null }
  return JSON.stringify(look)
}

type Draft = Omit<Template, 'face' | 'instructions' | 'about'> & { wear: Wear; description: string; does: [string, string, string]; guide?: string }

const X_SCHEDULER_GUIDE = `## Setup, the first time you talk
1. Apps: if you don't have the Composio app, ask for it with a connect card and wait. Once you have it, search its tools for X (Twitter). If X isn't connected in Composio yet, send Composio's sign-in link for X in one line and wait.
2. Voice: if you have a how-i-write skill, say you'll write like it. If not, ask for 3 to 5 posts they like that they wrote, then save what you learn as a skill named how-i-write.
3. Times: say the team's time zone and suggest one post a day at 9:00 in it. Ask only what you still need, all in one message.
4. Schedule one repeating routine, "Check the X queue", every day at 9:00. Its plan: list_routines and count the one-time "Post on X" routines left. With fewer than 2 days of posts left, tell the person in this chat how many days are left and ask for ideas. Stay silent otherwise. Scheduling it gives you its link: send that link and ask the person to turn on No end date there, or it stops after 90 days.
5. Ask for this week's ideas now (links, notes, rough thoughts), draft the first 7 posts and show them, so setup ends with a full week.

## Writing posts
- Follow the how-i-write skill. A post is at most 280 characters, and a link counts as 23. Write single posts unless the person asks for a thread; then write the thread, each part a post that stands on its own.
- Show the drafts with their day and time (and time zone) in one message, and schedule only after the person says yes. Change what they ask, word for word.

## Scheduling
- Each post is a one-time routine named "Post on X: <first words>" at its time, with the plan: "Post this on X with Composio, exactly as written: <the post>. If it posted, stay silent. If X refuses it, tell the person why, with the post."
- Keep the next 7 days filled, no more. Check list_routines first so no slot gets two posts.
- To change or move a post, pass replaces with its routine id. To drop one, cancel_routine.`

const DRAFTS: Draft[] = [
  {
    id: 'ci-fixer', name: 'CI Fixer', category: 'Engineering', wear: { body: 4, hat: 'cap' }, featured: true, apps: ['github'],
    summary: 'Keeps main green and fixes what breaks it.',
    description: 'Watches your CI. When main goes red it finds the commit that broke it, fixes the cause and opens one small pull request, with the test that proves it.',
    does: ['Reads the failing job and finds the commit that broke it', 'Opens one small pull request with the fix and a test', 'Tells the author in the thread, and tags who owns the code'],
    examples: [
      { ask: 'Why is main red?', answer: 'The test seed is missing the index that migration 0041 added. I opened #17914 with the fix, and the re-run is green.' },
      { ask: 'Is the e2e suite flaky or broken?', answer: 'Flaky. invite-accept failed 3 of the last 40 runs, always on a slow email step. I raised its timeout in #17920.' },
    ],
  },
  {
    id: 'pr-reviewer', name: 'PR Reviewer', category: 'Engineering', wear: { body: 10, eyewear: 'glasses' }, apps: ['github'],
    summary: 'Catches bugs before they merge.',
    description: 'Reviews each pull request like a careful teammate: real bugs first, then missing tests, and nothing about style your linter already checks.',
    does: ['Reviews new pull requests within minutes', 'Comments only on bugs and missing tests', 'Approves small, safe changes so they don’t wait'],
    examples: [
      { ask: 'Can you review #845?', answer: 'One bug: the retry loop never stops when the token expires. No test covers it. I left the fix as a suggestion.' },
      { ask: 'Is #851 ready to merge?', answer: 'Yes. Tests cover the new path and nothing else changed. Approved.' },
    ],
  },
  {
    id: 'ai-qa', name: 'AI QA', category: 'Engineering', wear: { body: 9, eyewear: 'specs' }, apps: ['github'],
    summary: 'Every pull request tested in a real browser.',
    description: 'Opens every new pull request in a real browser, clicks through what changed and posts what passed and what failed, with screenshots.',
    does: ['Runs the flows a pull request touches in a real browser', 'Posts what passed and what failed, with screenshots', 'Comes back when the pull request changes'],
    examples: [
      { ask: 'Can you test #812 before we merge?', answer: 'Done. Sign in and invite work. The invite link opens a blank page on Safari. Screenshot is on the pull request.' },
      { ask: 'Did the new checkout page break anything?', answer: 'Card payments work. Apple Pay doesn’t show on mobile Safari. I left the steps on #830.' },
    ],
  },
  {
    id: 'incident-commander', name: 'Incident Commander', category: 'Engineering', wear: { body: 2, hat: 'crown' }, apps: ['betterstack'],
    summary: 'Incidents handled calmly, with one clear timeline.',
    description: 'When an alert fires it opens an incident thread, pulls in the owners, keeps a timeline and writes the summary when it’s over.',
    does: ['Opens one thread per incident and pulls in the owners', 'Keeps a timeline of what happened and what was tried', 'Writes the summary and the follow-ups when it’s resolved'],
    examples: [
      { ask: 'The API is down, help', answer: 'Started the incident thread and tagged the on-call. Errors began at 14:02 after the deploy. Rolling back is the fastest fix.' },
      { ask: 'Write the summary for yesterday’s outage', answer: 'Done. 23 minutes down, caused by a full disk on the queue. Three follow-ups, each with an owner.' },
    ],
  },
  {
    id: 'log-watcher', name: 'Log Watcher', category: 'Engineering', wear: { body: 0, eyewear: 'monocle' }, apps: ['betterstack'],
    summary: 'Catches production errors before customers do.',
    description: 'Reads your production logs, groups new errors, and tags the person or agent who owns the code that throws them.',
    does: ['Groups new errors and ignores the noise you already know', 'Finds the code and the owner behind each one', 'Posts one short note per new error, not one per line'],
    examples: [
      { ask: 'Anything new in production today?', answer: 'One new error since 11:20: webhook retries fail with 413 on payloads over 1 MB. 37 customers hit it. Owner is the webhooks team.' },
      { ask: 'Are these 500s real or noise?', answer: 'Noise. They’re from one customer with a revoked API key. Nothing else changed.' },
    ],
  },
  {
    id: 'db-keeper', name: 'DB Keeper', category: 'Engineering', wear: { body: 6, hat: 'headset' }, apps: ['postgres'],
    summary: 'Your database stays fast and healthy.',
    description: 'Keeps an eye on your database. It flags slow queries and replication lag, and reads every migration before it ships.',
    does: ['Checks slow queries and replication lag every hour', 'Reads new migrations and flags the ones that lock big tables', 'Suggests the index or the fix, with the query plan'],
    examples: [
      { ask: 'Why is the orders page slow?', answer: 'Lookups by account_id take 2.4 s since yesterday. The new filter skips the index. Adding account_id to it fixes it.' },
      { ask: 'Is migration 0043 safe to ship?', answer: 'It locks the orders table for about 4 minutes. Create the index concurrently instead. I left the change on the pull request.' },
    ],
  },
  {
    id: 'dependency-updater', name: 'Dependency Updater', category: 'Engineering', wear: { body: 11, hat: 'sprout' }, apps: ['github'],
    summary: 'Dependencies kept current, one safe update at a time.',
    description: 'Keeps your dependencies up to date. It opens one small pull request per update, reads the changelog for breaking changes, and puts security fixes first.',
    does: ['Checks for new versions every week', 'Opens one pull request per update, with what changed in it', 'Flags breaking changes and security fixes first'],
    examples: [
      { ask: 'Are we on any versions with known security issues?', answer: 'Two: an old jsonwebtoken and an old axios. I opened #2214 and #2215 to update both, and the tests pass.' },
      { ask: 'Can we move to React 19?', answer: 'Almost. Two libraries don’t support it yet, the date picker and the drag-and-drop list. Both plan a release this month.' },
    ],
  },
  {
    id: 'docs-writer', name: 'Docs Writer', category: 'Engineering', wear: { body: 1, extra: 'bowtie' }, apps: ['github'],
    summary: 'Docs that match what you shipped.',
    description: 'Reads every merged pull request that changes what people see, and opens a docs pull request that says what changed, in plain words.',
    does: ['Reads merged pull requests that change what people see', 'Opens a docs pull request in your docs’ own style', 'Flags docs pages that no longer match the product'],
    examples: [
      { ask: 'Do the docs cover the new reports page?', answer: 'Not yet. I wrote the page with two screenshots and opened #1802 for review.' },
      { ask: 'Which screenshots are out of date?', answer: 'Six, all on the settings pages since the redesign. I retook them and opened one pull request.' },
    ],
  },
  {
    id: 'lead-researcher', name: 'Lead Researcher', category: 'GTM', wear: { body: 2, hat: 'beanie', eyewear: 'glasses' }, featured: true, apps: ['gmail'],
    summary: 'Every new lead researched before you reply.',
    description: 'When a new lead comes in, it looks up the person and their company and writes a short brief: who they are, what they likely need and how to start the conversation.',
    does: ['Reads each new lead as it reaches your inbox', 'Looks up the person, the company, its size and recent news', 'Writes a short brief with a suggested first reply'],
    examples: [
      { ask: 'Who is the lead that just came in from the pricing page?', answer: 'Head of operations at a 140-person logistics company. They posted two support jobs last month, so they likely want to answer more tickets without hiring. Brief and a draft reply are in the thread.' },
      { ask: 'Is this lead worth a call?', answer: 'Yes. The company looks like your best customers: 50 to 200 people, sells to businesses, already on Google Workspace. The sender runs the team that would buy.' },
    ],
  },
  {
    id: 'outbound-writer', name: 'Outbound Writer', category: 'GTM', wear: { body: 9, extra: 'flower' }, apps: ['gmail'],
    summary: 'Personal first emails, ready for you to send.',
    description: 'Writes first emails to the people on your list, each based on something real about them. It saves drafts in Gmail and never sends on its own.',
    does: ['Looks up each person before writing to them', 'Writes a short first email with one clear ask', 'Saves drafts in Gmail for you to check and send'],
    examples: [
      { ask: 'Draft emails for the 12 leads from yesterday’s webinar', answer: 'Done, 12 drafts in Gmail. Nine mention the question they asked in the webinar. The other three asked nothing, so theirs mention their company’s recent hiring.' },
      { ask: 'Make this one shorter', answer: 'Cut it to four sentences. It keeps the line about their new warehouse and asks for 20 minutes next week.' },
    ],
  },
  {
    id: 'x-scheduler', name: 'X Scheduler', category: 'GTM', wear: { body: 5, hat: 'beanie', extra: 'flower' }, apps: ['composio'],
    summary: 'A week of posts on X, written in your voice.',
    description: 'Keeps the next 7 days of posts on X (Twitter) scheduled, written in your voice, and tells you before they run out. It posts through Composio, so you sign in to Composio and connect X there.',
    does: ['Turns your ideas, links and notes into posts in your voice', 'Schedules them across the next 7 days and posts each one on time', 'Reminds you when fewer than 2 days of posts are left'],
    examples: [
      { ask: 'Here are some thoughts from this week, turn them into posts', answer: 'Seven posts, one a day at 9:00 Berlin time starting tomorrow. The one about the outage goes out Thursday, since that’s when the write-up is public. Approve them and they’re scheduled.' },
      { ask: 'What’s going out this week?', answer: 'Five posts, Monday to Friday at 9:00 Berlin time. Nothing for the weekend, and the queue runs out Saturday. Send me a few ideas and I’ll fill it.' },
    ],
    guide: X_SCHEDULER_GUIDE,
    kickoff: 'Set me up to post on X.',
  },
  {
    id: 'meeting-prep', name: 'Meeting Prep', category: 'GTM', wear: { body: 6, eyewear: 'glasses', extra: 'bowtie' }, apps: ['google'],
    summary: 'A one-page brief before every sales call.',
    description: 'Before each sales call on your calendar, it writes a one-page brief: who’s on the call, what they care about and what happened last time.',
    does: ['Checks your calendar for sales calls each morning', 'Looks up everyone on the call and their company', 'Sends you a one-page brief an hour before'],
    examples: [
      { ask: 'What do I need to know for the 2 pm call?', answer: 'Three people from a 300-person retailer: the CFO, an IT lead and the buyer you met in March. Last time they asked about SSO and price per seat. Both answers are in the brief.' },
      { ask: 'Who else from their company has talked to us?', answer: 'Two people. A support lead tried the free plan in January, and their CTO booked a demo last year but didn’t show.' },
    ],
  },
  {
    id: 'crm-keeper', name: 'CRM Keeper', category: 'GTM', wear: { body: 4, hat: 'headset', eyewear: 'specs' }, apps: ['gmail'],
    summary: 'Deals and contacts kept up to date after every call.',
    description: 'After each call and email thread, it updates your deals and contacts with the next step, the dates and who’s involved, so your pipeline stays true.',
    does: ['Reads call notes and email threads after each conversation', 'Updates the deal stage, next step and close date', 'Flags deals with no next step or no reply in two weeks'],
    examples: [
      { ask: 'Which deals have gone quiet?', answer: 'Four have had no reply in over two weeks. The biggest is a 60-seat renewal closing this month. I drafted a follow-up for each.' },
      { ask: 'Update the deal after my call with the retailer', answer: 'Moved it to Proposal, set the close date to the 18th and added their IT lead as a contact. Next step: send pricing by Friday.' },
    ],
  },
  {
    id: 'competitor-watch', name: 'Competitor Watch', category: 'GTM', wear: { body: 11, hat: 'cap', eyewear: 'shades' }, apps: [],
    summary: 'Know when a competitor ships, prices or hires.',
    description: 'Watches your competitors’ pricing pages, changelogs and job posts, and tells you what changed and why it matters to you.',
    does: ['Checks competitors’ pricing, changelogs and job posts every day', 'Posts only real changes, with a link to each', 'Sums up the month on the first Monday'],
    examples: [
      { ask: 'Did anyone change their pricing this month?', answer: 'One did. Their Team plan went from $20 to $25 per seat, and they added a free plan for up to 3 people. The old and new pages are in the thread.' },
      { ask: 'What are they hiring for?', answer: 'Five sales roles in Europe and two engineers for a mobile app. It looks like they’re about to launch in Germany.' },
    ],
  },
  {
    id: 'growth-report', name: 'Growth Report', category: 'GTM', wear: { body: 5, eyewear: 'shades' }, apps: ['posthog'],
    summary: 'Your growth numbers every Monday.',
    description: 'Every Monday it posts what changed in signups, traffic and conversion, and the one thing worth looking at.',
    does: ['Pulls the week’s numbers every Monday morning', 'Compares them with the weeks before', 'Calls out the one change worth your time'],
    examples: [
      { ask: 'How did we do this week?', answer: 'Signups up 12%, mostly from the new pricing page. Activation is flat at 41%.' },
      { ask: 'Why did signups drop on Tuesday?', answer: 'The Google sign-in button failed for 3 hours after a deploy. It’s fixed, and Wednesday recovered.' },
    ],
  },
  {
    id: 'content-writer', name: 'Content Writer', category: 'GTM', wear: { body: 8, hat: 'beanie', extra: 'flower' }, apps: ['google'],
    summary: 'Blog posts and launch posts in your voice.',
    description: 'Writes blog posts, launch posts and newsletters from your notes, in the voice of what you’ve already published. Drafts go to Google Docs for you to edit.',
    does: ['Learns your voice from posts you’ve already published', 'Turns notes and release details into a first draft', 'Saves each draft in Google Docs for you to edit'],
    examples: [
      { ask: 'Write a launch post for the new mobile app', answer: 'The draft is in Google Docs: 600 words, three places marked for screenshots, and a short version for social. I kept your usual short headings.' },
      { ask: 'Turn this customer call into a blog post', answer: 'Done, 900 words on how a support team cut its reply time in half. I left out the company’s name and the numbers they asked to keep private.' },
    ],
  },
  {
    id: 'social-listener', name: 'Social Listener', category: 'GTM', wear: { body: 0, hat: 'antenna' }, apps: [],
    summary: 'Mentions of your product, sorted by what needs a reply.',
    description: 'Finds where people mention your product online and sorts what they say: questions to answer, problems to fix and praise worth sharing.',
    does: ['Searches the web for mentions of your product every few hours', 'Sorts them into needs a reply, worth sharing and noise', 'Drafts replies for you to post'],
    examples: [
      { ask: 'Anything I should reply to today?', answer: 'Two. A forum thread asking if you support SSO, and a post from someone stuck importing a CSV. Replies are drafted for both.' },
      { ask: 'How did people react to the launch?', answer: '84 mentions in two days, mostly happy. The most common question was about pricing for small teams.' },
    ],
  },
  {
    id: 'support', name: 'Support Agent', category: 'Support', wear: { body: 7, hat: 'headset' }, apps: ['gmail'],
    summary: 'Customers answered fast. Hard cases go to your team.',
    description: 'Answers customer questions from your docs and past tickets, and hands anything it can’t answer to a person, with the context filled in.',
    does: ['Answers from your docs and past tickets', 'Hands the hard ones to a person, with the context filled in', 'Files a ticket when a customer finds a bug'],
    examples: [
      { ask: 'A customer can’t log in after a password reset', answer: 'Their reset link expired. I sent a new one and they’re in. I logged it so we can see if it repeats.' },
      { ask: 'Anything I need to answer myself?', answer: 'Two. A refund over $500 and a question about a custom contract. Both are drafted for you.' },
    ],
  },
  {
    id: 'ticket-triage', name: 'Ticket Triage', category: 'Support', wear: { body: 1, hat: 'cap', eyewear: 'glasses' }, apps: ['linear'],
    summary: 'Every ticket tagged, prioritized and routed.',
    description: 'Reads each new ticket, tags it, sets its priority and sends it to the right person, so nothing sits in a shared queue.',
    does: ['Reads every new ticket within minutes', 'Tags it and sets a priority from what the customer says', 'Sends it to the right person and files bugs in Linear'],
    examples: [
      { ask: 'What came in overnight?', answer: '31 tickets: 22 billing and how-to questions, 6 bug reports and 3 urgent. The urgent ones are all failed exports, so I filed one bug for them.' },
      { ask: 'Why is this ticket urgent?', answer: 'The customer can’t sign in, and their plan promises a reply within 4 hours. 2 hours are left.' },
    ],
  },
  {
    id: 'help-center-writer', name: 'Help Center Writer', category: 'Support', wear: { body: 10, hat: 'sprout', extra: 'bow' }, apps: [],
    summary: 'Help articles written from the questions customers ask.',
    description: 'Finds the questions customers ask again and again, and writes help articles that answer them. You check each one before it goes live.',
    does: ['Finds questions that keep coming up in tickets', 'Writes a help article for each, with clear steps', 'Flags articles that no longer match the product'],
    examples: [
      { ask: 'What should we write next?', answer: 'How to change the billing email. It came up 19 times last month and no article covers it. The draft is ready for you.' },
      { ask: 'Which articles are out of date?', answer: 'Three. They still show the settings page from before the redesign. I rewrote the steps in all three.' },
    ],
  },
  {
    id: 'customer-health', name: 'Customer Health', category: 'Support', wear: { body: 5, hat: 'halo' }, apps: ['posthog'],
    summary: 'Know which accounts are at risk, and why.',
    description: 'Watches how each account uses your product and tells you which ones are slipping, with the reason and a next step.',
    does: ['Checks usage for every account each week', 'Flags accounts whose usage drops or who stop signing in', 'Suggests who should reach out and what to say'],
    examples: [
      { ask: 'Which accounts are at risk this month?', answer: 'Five. The biggest is a 120-seat account whose daily users fell from 80 to 31 after their admin left. They renew in 6 weeks.' },
      { ask: 'Is this account healthy?', answer: 'Yes. Usage is up 15% this quarter and they added two teams. They haven’t tried reports yet, which could be a good next step.' },
    ],
  },
  {
    id: 'escalation-helper', name: 'Escalation Helper', category: 'Support', wear: { body: 3, hat: 'antenna', eyewear: 'specs' }, apps: ['linear'],
    summary: 'Bugs from customers turned into clear issues for engineering.',
    description: 'Turns customer bug reports into issues engineers can act on, with steps, the expected result and who’s affected. It tells support when the fix ships.',
    does: ['Reads bug reports in support tickets', 'Writes a Linear issue with steps, the expected result and who’s affected', 'Tells support when the fix ships'],
    examples: [
      { ask: 'Can you file the export bug from this ticket?', answer: 'Filed in Linear with steps to reproduce. It happens on CSV exports over 10,000 rows. Two other customers reported it this week, so I linked their tickets.' },
      { ask: 'Is the login bug fixed yet?', answer: 'Yes, it shipped this morning. I told support, and the three customers who reported it have heard back.' },
    ],
  },
  {
    id: 'feedback-synthesizer', name: 'Feedback Synthesizer', category: 'Product', wear: { body: 2, eyewear: 'specs', extra: 'flower' }, apps: ['linear'],
    summary: 'What customers ask for, grouped and counted every week.',
    description: 'Reads feedback from tickets and calls, groups the requests and posts a weekly count of what customers ask for most.',
    does: ['Collects requests from tickets, calls and issues', 'Groups the same request said in different words', 'Posts the top requests every week, with quotes'],
    examples: [
      { ask: 'What did customers ask for most this week?', answer: 'Bulk editing, from 14 customers. Then Slack alerts from 9 and dark mode from 6. Quotes for each are in the thread.' },
      { ask: 'How many people want an API?', answer: '23 customers since September, mostly on the biggest plan. Most want to sync contacts with their CRM.' },
    ],
  },
  {
    id: 'spec-writer', name: 'Spec Writer', category: 'Product', wear: { body: 0, hat: 'tophat' }, apps: ['linear'],
    summary: 'A first draft spec from a rough idea.',
    description: 'Turns a rough idea into a first draft spec: the problem, who it’s for, what’s in and what’s out. It links the requests and issues it’s based on.',
    does: ['Asks a few questions to fill the gaps in the idea', 'Writes the problem, the users, the scope and open questions', 'Links the customer requests and issues behind it'],
    examples: [
      { ask: 'Write a spec for exporting reports to PDF', answer: 'The draft is ready. It covers who asked for it (11 customers), what’s in the first version and two open questions: page size, and whether charts come along.' },
      { ask: 'What’s missing from this spec?', answer: 'It doesn’t say what happens to existing exports, or who can turn the feature on. I added both as open questions.' },
    ],
  },
  {
    id: 'data-analyst', name: 'Data Analyst', category: 'Product', wear: { body: 3, eyewear: 'glasses', extra: 'bow' }, apps: ['postgres', 'posthog'],
    summary: 'Answers from your data, with numbers you can check.',
    description: 'Ask it anything about your data. It writes the query, runs it read-only and answers with the numbers and the query, so you can check.',
    does: ['Writes and runs read-only queries for your questions', 'Shows the query with every answer', 'Saves the queries your team asks for often'],
    examples: [
      { ask: 'How many teams used webhooks last month?', answer: '1,284 teams, up from 1,102. Here’s the query so you can check it.' },
      { ask: 'Which plan churns the most?', answer: 'Monthly Pro, at 6.1%. Most leave in the first 30 days. Query and chart are in the thread.' },
    ],
  },
  {
    id: 'release-notes', name: 'Release Notes', category: 'Product', wear: { body: 8, hat: 'party' }, apps: ['github'],
    summary: 'Release notes for every release.',
    description: 'Turns what merged since the last release into release notes people want to read: what’s new, what’s fixed, what to do.',
    does: ['Collects merged pull requests since the last tag', 'Writes notes in plain words, grouped by what people notice', 'Posts a draft for you to approve before it ships'],
    examples: [
      { ask: 'Write the notes for 2.4', answer: 'Done: 4 features, 11 fixes and one breaking change in webhooks. The draft is in the thread for you to check.' },
      { ask: 'What changed for customers this week?', answer: 'Faster search, a new Gmail import and a fix for broken invites. A short version is ready to post.' },
    ],
  },
  {
    id: 'interview-notes', name: 'Interview Notes', category: 'Product', wear: { body: 9, hat: 'headset', eyewear: 'glasses' }, apps: ['google'],
    summary: 'Customer calls summarized, with quotes and next steps.',
    description: 'After each customer call on your calendar, it writes a short summary with the best quotes, the problems raised and the next steps.',
    does: ['Picks up customer calls from your calendar', 'Writes a summary with quotes, problems raised and next steps', 'Keeps one Google Doc of notes per customer'],
    examples: [
      { ask: 'What did we learn from this week’s calls?', answer: 'Five calls. Three teams said setup took too long, and two asked for a Slack alert when a report is ready. Quotes for each are in the summary.' },
      { ask: 'What did they say about pricing on Tuesday’s call?', answer: '“We’d pay more per seat if admins were free.” Their operations lead said it twice. It’s in Tuesday’s notes.' },
    ],
  },
  {
    id: 'roadmap-keeper', name: 'Roadmap Keeper', category: 'Product', wear: { body: 6, hat: 'sprout', eyewear: 'shades' }, apps: ['linear'],
    summary: 'The roadmap stays in step with what the team is building.',
    description: 'Compares your roadmap with what’s happening in Linear, and flags projects that slipped, stalled or quietly grew.',
    does: ['Checks every roadmap project against its issues each week', 'Flags projects that slipped, stalled or grew', 'Updates dates and status once you approve'],
    examples: [
      { ask: 'Is the roadmap still right?', answer: 'Mostly. Two projects will miss their dates: the new onboarding is 3 weeks behind, and the mobile app has had no progress in 10 days.' },
      { ask: 'What shipped this quarter?', answer: '7 of 9 planned projects. Bulk editing and SSO moved to next quarter. A one-page summary is in the thread.' },
    ],
  },
  {
    id: 'standup-summary', name: 'Standup Summary', category: 'Team', wear: { body: 8, hat: 'cap' }, apps: ['github', 'linear'],
    summary: 'Yesterday’s work across the team, in one post each morning.',
    description: 'Each morning it posts what the team shipped, what’s in review and what’s blocked, from GitHub and Linear. Nobody has to write a standup.',
    does: ['Reads yesterday’s pull requests and issue updates', 'Posts one summary each morning: shipped, in review, blocked', 'Calls out work that’s been stuck for more than two days'],
    examples: [
      { ask: 'What happened yesterday?', answer: '9 pull requests merged, mostly the new billing page. 4 are waiting for review, and one is blocked on a design question about empty states.' },
      { ask: 'What’s blocked right now?', answer: 'Two things. SSO waits on a test account from the identity provider, and the search fix has waited 3 days for review.' },
    ],
  },
  {
    id: 'meeting-notes', name: 'Meeting Notes', category: 'Team', wear: { body: 4, eyewear: 'monocle', extra: 'bowtie' }, apps: ['google'],
    summary: 'Notes and action items from every meeting.',
    description: 'Turns each meeting on your calendar into short notes: what was decided, who does what and by when. Notes go to Google Docs.',
    does: ['Reads the meeting’s transcript or shared notes', 'Writes the decisions and action items, each with an owner', 'Reminds owners before their items are due'],
    examples: [
      { ask: 'What did we decide in the planning meeting?', answer: 'Three things. The pricing change moves to March, the mobile app goes to beta first, and hiring a designer is approved. Notes are in Google Docs.' },
      { ask: 'Which action items are overdue?', answer: 'Two. The partner contract review was due Monday, and the onboarding survey hasn’t gone out. I reminded both owners.' },
    ],
  },
  {
    id: 'recruiting-coordinator', name: 'Recruiting Coordinator', category: 'Team', wear: { body: 10, hat: 'party', extra: 'flower' }, apps: ['gmail', 'google'],
    summary: 'Candidates screened, interviews scheduled, nobody forgotten.',
    description: 'Screens new applicants against the role, schedules interviews on your team’s calendars and makes sure every candidate hears back.',
    does: ['Reads new applications and compares them with the role', 'Finds times that work and sends the invites', 'Reminds you when a candidate has waited more than 3 days'],
    examples: [
      { ask: 'Any strong applicants for the support role?', answer: 'Four of 37. Each has at least two years in software support and wrote a clear cover note. Short summaries are in the thread.' },
      { ask: 'Schedule the final round for the backend candidate', answer: 'Booked three interviews on Thursday between 10 and 1, with a break for lunch. Invites are out and the candidate accepted.' },
    ],
  },
]

export const TEMPLATES: Template[] = [...DRAFTS.map(({ wear, description, does, guide, ...draft }) => ({
  ...draft,
  about: description,
  face: faceOf({ id: draft.id, wear }),
  instructions: [`# ${draft.name}`, description, does.map((line) => `- ${line}`).join('\n'), guide].filter(Boolean).join('\n\n'),
}))]

export function fromTeam(team: TeamTemplate): Template {
  return { id: team.id, name: team.name, face: team.face ?? '', summary: team.summary, about: '', category: 'Team', apps: team.apps, examples: [], instructions: team.instructions, team }
}

export function inCategory({ templates, category }: { templates: Template[]; category: Category }): Template[] {
  return category === 'All' ? templates : templates.filter((template) => template.category === category)
}

export function freeName({ name, taken }: { name: string; taken: string[] }): string {
  const used = new Set(taken.map((each) => each.toLowerCase()))
  if (!used.has(name.toLowerCase())) return name
  let n = 2
  while (used.has(`${name} ${n}`.toLowerCase())) n += 1
  return `${name} ${n}`
}

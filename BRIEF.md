THE PROBLEM
Riya is one of three engineers at a small online store. Stripe tells
her app when someone pays, Shopify when an order changes and GitHub
when code ships. Each one does it by sending an HTTP request to her
server. Last night her server was down for 20 minutes. This morning a
customer wrote in: they paid, but their order never arrived. Riya
doesn't know which events she missed, how many customers are affected
or how to get those events back. She is searching through logs, and
the services that sent the events each behave differently when a
delivery fails. It will happen again, and next month she'll add two
more services and a second app that needs the same events. Build the
product that means Riya never has a morning like this again.

WHAT TO BUILD
How it works is up to you. With the deployed version, Riya must be able to:
- Trust that nothing goes missing, even when her own server is down.
- Recover from short outages without doing anything.
- Know when something needs her, because it couldn't fix itself.
- See exactly what happened to any event: what arrived, where it went,
and what came back each time.
- Get missed events back, whether it's one or hundreds.
- Send the same event to more than one app, without one app's problems
affecting another.

We also need to try all this without setting up a server. Include a
simple way to send sample events and to make the receiving app
succeed, fail or respond slowly. Then add one thing we didn't ask for
that you think would matter most to Riya. Tell us how you chose it.
Research is part of the work. Look at how people handle this today,
including existing products, and form your own view of what they get
wrong. You can skip billing, teams, roles and a marketing site.


IT MUST NOT LOOK LIKE AI SLOP
AI can produce an average-looking dashboard in minutes, and that is
the starting point, not the finish.
- Marked down: an untouched component library or template with a
default theme; purple gradients, glowing cards, emoji as icons and
other decoration with no purpose; vague copy such as "Supercharge your
workflow"; charts, stats or buttons that are fake or do nothing;
screens where everything has the same visual weight.
- Rewarded: a look you chose on purpose (type, color, spacing and
motion that suit this product); screens that show the most important
thing first; plain, specific words, especially in errors and empty
states; real detail with messy data (long payloads, hundreds of
events, nothing at all); care on a phone, with a keyboard and while
things load.

TWO SHORT DOCUMENTS (about one page each, in your own words)
PRODUCT.md:
- What is real problem, and what is the most important thing
we need to solve?
- How do people solve this today, and what do you do differently?
- What did you add that we didn't ask for, and which ideas did you reject?
- What look and feel were you going for, and what did you change from
the AI's first version?
- What would you build next, and how would you know it worked?

ARCHITECTURE.md:
- A diagram of an event's path from arrival to delivery
- Your data model
- What happens if your app crashes in the middle of a delivery?
- Can an app receive the same event twice? What should its developer
do about that?
- How do you stop one slow app from delaying the others?
- What breaks first at 100 times the traffic, and what would you change?

HOW WE WILL TEST IT
- Send 100 events within 10 seconds and check that every accepted one
is recorded
- Make the receiving app fail, watch what happens, then bring it back
and recover the events
- Send one event to a healthy app and a failing one
- Use the product without instructions, on a laptop and on a phone

Before you choose a host, check its limits on background jobs and
scheduled work. The web app and the delivery worker do not have to run
in the same place.

WHAT WE NEED
Reply to the message this came in with your links. Check each one in a
private browser window first.
- Live URL on Vercel or any other host, with a demo login if it needs
one. Keep it running for 14 days
- GitHub repo with your real commit history, not one final commit
- README.md with setup steps, environment variables and known problems
- PRODUCT.md and ARCHITECTURE.md
- /ai folder with your sessions, Paxel report and PROMPTS.md
- Demo video, 5 minutes at most: send an event, make it fail, recover
it, then explain one decision you're proud of
- Hours spent, roughly (won't affect your score)

RULES
- Work alone. AI, open-source libraries and public docs are all fine.
- Build the core yourself. Don't put a new interface on an existing
product that already solves this. General queues, databases and job
runners are fine.
- Learn from other products, but don't copy their design or branding.
- Use only made-up data.
- Your code stays yours. We will use it only to assess your application.
# Security

Lamplit puts strangers in one room, so reports about anything that could
hurt the people in it are welcome and taken seriously.

## Reporting a problem

Please report it privately: open the repository's **Security** tab and choose
**Report a vulnerability**. Don't open a public issue for it.

It helps to include what someone could do, the steps to show it against your
own copy (`npm start` is enough for most things), and the version or commit
you tested. You'll get an answer within a week. Once a fix is out, the report
can be made public, with credit if you'd like it.

## What counts

- Learning anything about a person beyond what the room shows everyone (their
  name, look, subject, timer and the flag they chose to show): an IP address,
  an account, a ticket's player id, or which rooms someone was in.
- Taking or keeping someone else's desk, acting as another person (changing
  their state, sending cheers as them), or sitting down without a valid
  ticket on a deployment that requires one.
- Getting a blocked name shown, or any way to put text in front of other
  people beyond the name field.
- Cross-site scripting, or loading anything into the page from another origin.
- Slipping past a room's limits (message size, rate, cheers, watchers) in a
  way that degrades a room for the people in it.

Running out a deployment's free Cloudflare allowance on purpose is a known
limit of the free plan rather than a vulnerability (the daily cap is there
for it), but ideas to make it harder are welcome as ordinary issues.

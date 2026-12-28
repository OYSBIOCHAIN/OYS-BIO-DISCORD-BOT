# Security policy

## Reporting a vulnerability

Please report security issues privately, in one of these ways:

- Email: [security@oys.bio](mailto:security@oys.bio)
- GitHub's private vulnerability reporting for this repository (**Security** tab, **Report a vulnerability**)

Do not open a public issue about it, and never send a bot token. You do not have to give your name. The full rules are on
[oys.bio/security](https://oys.bio/security#report).

## Your token was seen by somebody

Treat it as stolen, also when it was visible only for a moment. Editing or deleting the message, the issue or the commit is not
enough, because others may have copied it.

1. Open the [Discord Developer Portal](https://discord.com/developers/applications), your application, page **Bot**, and choose
   **Reset Token**. The old token stops working at once.
2. Put the new token in the token file and start the bot again.
3. Look at the audit log of your Discord server for anything that the bot did and you did not expect.

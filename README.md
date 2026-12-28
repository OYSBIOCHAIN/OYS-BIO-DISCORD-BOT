# OysBio social bot for Discord

A small bot that posts your new **Medium** articles, your new posts on **X** and new **GitHub** releases in one Discord
channel. It does nothing else: it reads no commands, manages no members and changes no settings of your server.

- **No administrator.** It needs four permissions in one channel. If somebody gives it Administrator, it refuses to post.
- **No paid API.** Medium has a public feed, and GitHub shows public releases without a token. Posts on X are listed by [FxTwitter](https://github.com/FxEmbed/FxEmbed), a free
  service of a third party, and X itself is asked who wrote a post before its link goes out.
- **No dependencies.** Node.js 22 or newer, nothing to install from npm, no open port.
- **No double posts.** A link that somebody already pasted by hand is not posted again, also not after a restart.

A message is one line and the link; Discord makes the preview:

```text
New on X
https://x.com/yourname/status/1234567890123456789
```

## Be careful

Read this before you start.

> [!CAUTION]
> **The bot token is a password.** Whoever has it controls the bot. Never put it in `config.json`, in a commit, an issue, a
> chat message or a screenshot. If it was seen by anybody, open the Discord Developer Portal, choose **Bot > Reset Token**, and
> put the new one in the token file. Deleting the message or the commit is not enough.

> [!WARNING]
> **Never give the bot Administrator.** With it, a stolen token could delete channels and ban members. This bot never needs it.

- Use a **bot account** from the Developer Portal. Never use the token of your own Discord account: Discord forbids that and
  can close the account.
- Try it in a **private channel** first, and open the channel when you like what you see.
- Post only **your own accounts**, or ask their owner first. Do not present your bot as an OysBio bot.
- FxTwitter is run by other people. It can be slow, wrong or gone. The bot then waits and says so in its log; Medium goes on.
- Keep Node.js and the server up to date, and do not run the bot as root.

## Set it up

**1. Make the bot.** In the [Discord Developer Portal](https://discord.com/developers/applications) choose **New Application**,
then on the page **Bot**:

- turn **Public Bot** off, so that nobody else can add it (if Discord refuses, set **Installation > Install Link** to *None* first);
- turn **Message Content Intent** on. The bot uses it only to see links that were already posted in its channel. Leave the
  other two intents off;
- choose **Reset Token** and keep the page open for step 4.

**2. Add it to your server.** Put your application id into this address and open it. It asks for no permission at all:

```text
https://discord.com/oauth2/authorize?client_id=YOUR_APPLICATION_ID&scope=bot&permissions=0
```

**3. Open one channel for it.** In the settings of the channel, under **Permissions**, add the bot and allow exactly these four:
**View Channel, Send Messages, Embed Links, Read Message History**.

**4. Save the token and the settings.**

```bash
git clone https://github.com/OYSBIOCHAIN/OYS-BIO-DISCORD-BOT.git && cd OYS-BIO-DISCORD-BOT
install -m 600 /dev/null ~/discord-bot.token
nano ~/discord-bot.token            # paste the token, save; it never appears in the shell history
cp config.example.json config.json
nano config.json
```

| Setting | Meaning |
|---|---|
| `channelId` | The channel. In Discord turn on **Advanced > Developer Mode**, right-click the channel, **Copy Channel ID** |
| `medium` | `"@yourname"`, the name of a publication, or `null` for no Medium |
| `x.name`, `x.id` | The account name without @, and its number; or `"x": null` for no X |
| `github` | A list of 1 to 10 public repositories, `["owner/name"]`, or `null` for no GitHub |
| `everyMinutes` | How often it looks, 15 to 1440. 60 is a good value and polite to the free services |

The number of an X account stays the same when its name changes hands, so the bot checks both. This shows it as `"id"`:

```bash
curl -s https://api.fxtwitter.com/2/profile/yourname
```

**5. Look, test, run.**

```bash
export DISCORD_TOKEN_FILE=~/discord-bot.token
node bot.mjs check      # changes nothing: permissions, settings, what is online now
node bot.mjs test       # posts the newest link once
node bot.mjs            # runs until Ctrl+C
```

At its first start the bot posts nothing: everything that is online already counts as seen.

## Run it as a service

On Linux with systemd, [oysbio-social-bot.service](oysbio-social-bot.service) starts the bot after a reboot, without root rights
and without access to the rest of the server.

```bash
sudo mkdir -p /opt/oysbio-social-bot /etc/oysbio-social-bot
sudo cp -r bot.mjs lib package.json config.json /opt/oysbio-social-bot/
sudo install -m 600 -o root -g root ~/discord-bot.token /etc/oysbio-social-bot/token && rm ~/discord-bot.token
sudo cp oysbio-social-bot.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now oysbio-social-bot
journalctl -u oysbio-social-bot -f
```

## What it posts, and what it leaves out

| | |
|---|---|
| Posted | New articles with at least one topic, new original posts of the account, and new releases of the repositories |
| Left out | Drafts and pre-releases, replies, reposts, answers to other people's stories, anything older than 7 days, posts that X names as somebody else's |
| Limits | At most 3 messages at a time and 10 in 24 hours for each source |
| Pings | Nobody. The bot switches all mentions off |
| Kept on disk | Ids, times and links of your public posts and releases. No messages, no members, no token |

## When something is wrong

`node bot.mjs check` names most problems. The log has one line for each.

| The log says | Do this |
|---|---|
| `the bot holds Administrator` | Take Administrator away from the bot's roles. The waiting posts then go out by themselves |
| `the bot still needs in the channel: …` | Allow the named permissions in the settings of the channel |
| `the token is not accepted` | Reset the token in the Developer Portal and save the new one in the token file |
| `X: an error (404)` or `(500)` | FxTwitter has a problem. The bot tries again by itself, at least every two hours |
| `GitHub …: an error (404)` | The repository is private, or its name in `config.json` is wrong |
| `GitHub …: too many requests` | GitHub answers 60 questions an hour for one address. The bot waits; a larger `everyMinutes` helps |
| `Message Content Intent is off` | Turn it on in the Developer Portal, page **Bot** |

## Tests

```bash
npm test
```

They use a made-up Medium, X, GitHub and Discord on your own machine, no token and no network.

## Security and license

Found a security problem? Please report it privately: [SECURITY.md](SECURITY.md).

The code is under the [MIT License](LICENSE): use it, change it, share it, and keep the license text with it. It comes without any
warranty. The OYS BIO CHAIN name and logo are trademarks of OysBio and are not part of that license. This project is not
affiliated with Discord, X, Medium, GitHub or FxTwitter.

Made by [OysBio](https://oys.bio).

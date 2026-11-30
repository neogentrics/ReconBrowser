# Claude link

Claude link lets Claude (Claude Code or Claude Desktop) and your own terminal **read the tabs you share** from Recon Browser. It is **off by default** and **read-only**: it can't click, type, open pages, or send anything.

In the code it is called *local control*, so other programs can use the same interface.

## Before you turn it on

- **Recon Browser sends nothing itself, but what Claude reads goes to Claude**, as text or pictures in your conversation. Claude's apps may also keep copies on your disk.
- A web page can contain text written to steer Claude. Claude link marks page content as web text, but that can't stop a page from trying. The protection is that the link offers nothing secret and changes nothing. What Claude's *other* tools can do is outside the browser's control.
- The key keeps out other accounts and programs you didn't give it to. It doesn't stop software already running under your account, which can read the same files you can.

## Turn it on

1. **Settings → Claude link → Turn on Claude link.**
2. Type a name such as *Claude Code* and choose **Add connection**. Each program gets its own key.
3. Settings shows the key **once**, with the exact commands for this computer. Copy them from there.

**For now the commands need [Node.js](https://nodejs.org) installed** (tested with versions 24 and 26). How an installed copy should start the adapter without it is still to be decided. The Windows portable copy and the Linux AppImage aren't supported yet, because their folder changes each time they start.

### The commands

`<cli>` is `reconbrowser.js` in the app's `resources/cli` folder. Settings fills in the real path.

Save the key first. The command asks for it, so the key never appears in your shell history or in a Claude config file:

```
node "<cli>" link --connection claude-code
```

**Claude Code:**

```
claude mcp add --scope user --transport stdio recon-browser -- node "<cli>" mcp --connection claude-code
```

Check it with `claude mcp list`. Remove it with `claude mcp remove --scope user recon-browser`.

**Claude Desktop:** add this to `claude_desktop_config.json`, then quit Claude Desktop completely and reopen it.

```json
{
  "mcpServers": {
    "recon-browser": {
      "command": "node",
      "args": ["<cli>", "mcp", "--connection", "claude-desktop"]
    }
  }
}
```

The file is at `%APPDATA%\Claude\` on Windows, `~/Library/Application Support/Claude/` on macOS and `~/.config/Claude/` on Linux. In JSON, write each `\` in a Windows path as `\\` (Settings does this for you). If Claude Desktop can't find `node`, use its full path.

**Terminal:**

```
node "<cli>" tabs
node "<cli>" read <tab> [--offset N] [--json]
node "<cli>" screenshot <tab> -o shot.png
node "<cli>" status
```

Exit codes: 0 done, 1 failed, 2 wrong usage, 3 browser not running, 4 feature off or key refused, 6 not permitted (not shared, sharing paused, or a refused address).

## What connected programs can see

Only two kinds of tab. They see nothing about any other tab, not even how many there are.

- **Tabs you share.** Open a web page and choose **Share tab** at the right end of the tab bar (or *File → Share This Tab with Claude Link*). The browser asks you to confirm; Enter means Cancel. Sharing is for every connection you have made.
  - It is **tied to the site**. If the tab goes to another site, sharing **pauses** until you share it again. Going back doesn't resume it.
  - It ends when you stop it, close the tab or window, quit, turn Claude link off, or revoke your last connection.
  - A tab put to sleep by the memory saver can't be read until you open it. It is never woken for a program.
- **Claude tabs** (*File → New Claude Tab*). Their container starts **signed in to nothing**, is kept in memory only, and is **emptied when you quit**. Their visits aren't saved to history. They are visible without sharing, so **anything you sign in to in a Claude tab can be read.**

**Never available:** private (ephemeral) tabs, the browser's own pages, files and saved archives, and addresses on **this computer or your local network**. Also not available: passwords, cookies, history, bookmarks, settings, downloads, files, and the activity log.

### Limits of what you get

- **Text** is the page's visible text, without form values. A page can still hide text in ways this misses (tiny, off-screen, or the same colour as the background). Text inside embedded frames and some web components isn't included.
- **Pictures** work only for the tab on screen in its window. A picture includes embedded frames, so it is refused if one comes from a local address.
- **Local addresses** are refused by name and by the server address the browser actually connected to. For a tab that uses a proxy, only the name can be checked: the proxy finds the server, and looking the name up here would go around the proxy.
- The Claude container refuses requests to local addresses that the browser's request filter sees. Connections that don't pass through it, such as WebRTC, aren't covered by this check. A public name that suddenly changes to point at your network could still get one request sent there; its answer is refused.

## Activity log

**Settings → Claude link → Activity** shows each call and refusal: time, connection, action, and site or page (without the part after `?` or `#`). It never holds page text, pictures, or keys. It keeps 30 days, up to 2,000 entries, and **Clear log** empties it. Programs can't read or clear it.

## How it works

- **Transport:** a unix socket (macOS, Linux; only your account can open it) or a named pipe (Windows). **No network port.** A small file, `local-control/endpoint.json`, says where to connect. Both exist only while Claude link is on.
- **Sign-in:** the key is never sent. The browser sends a random number; the program proves it holds the key; the browser then proves it too, before the program sends anything else. Five failed sign-ins lock sign-in for 30 seconds.
- **Keys** are saved by the browser only through the system's safe storage. Without one (some Linux setups) they last until you quit. The terminal tool keeps its copy in a file only your account can read: `Recon Browser CLI/connections.json` (on Linux, `reconbrowser-cli/connections.json`).
- **Protocol:** one JSON object per line. The only methods are `status`, `tabs.list`, `tab.read` (`tab`, `offset`, `limit`) and `tab.screenshot` (`tab`). Everything that comes from a page is inside `untrusted_web_content`.
- **MCP tools:** `browser_status`, `list_shared_tabs`, `read_tab` (up to 40,000 characters at a time), `screenshot_tab`.

### Windows

Node creates named pipes that don't refuse other computers, with Windows' default access list. So after creating its pipe, Recon Browser uses Windows PowerShell to deny network logons and to allow only your account and the system, then reads the list back. **If that fails, Claude link stays off.**

To test it on a Windows computer, from a copy of this repository:

```
node tests/windows/pipe-access.mjs                          # checks a pipe made by this code
node tests/windows/pipe-access.mjs --second-user            # also as a second account (administrator)
node tests/windows/pipe-access.mjs --live --second-user     # checks the running app's pipe
```

`--second-user` makes a temporary local account and removes it again. The first two put that account on a **test** pipe's access list for a moment, to check that the rule against network sign-ins keeps it out by itself. `--live` never changes the running app's pipe.

**The test with a second computer** is the one that settles whether another computer can reach the pipe. Sign in from the second computer to the first with the same account. Then:

```
# on the first computer, with Claude link on: note the pipe name that --live prints
node tests/windows/pipe-access.mjs --live
node tests/windows/pipe-access.mjs --comparison-pipe        # leave it running

# on the second computer
node tests/windows/pipe-access.mjs --remote COMPUTER PIPE-NAME COMPARISON-NAME
```

It passes only if the ordinary comparison pipe opens from there and Claude link's pipe is denied.

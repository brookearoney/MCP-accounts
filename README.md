# MMCP

MMCP is a local-first macOS utility for connecting more than one identity to the same MCP service. It creates one explicit, isolated profile for every personal, work, client, project, or workspace connection.

The MVP includes:

- A native-feeling Electron interface for connection profiles.
- A left-panel “How to connect” guide that walks through imported and new account setup.
- Presets for Supabase, GitHub, Gmail, Vercel, Higgsfield, PostHog, Neon, Notion, Railway, Parlay Org MCP, HubSpot, Slack, Shopify guidance, Framer, Linear, Sentry, Stripe, Cloudflare, Atlassian, and custom servers.
- Profile-specific OAuth storage via `MCP_REMOTE_CONFIG_DIR`.
- Encrypted local storage for PATs and API tokens through Electron `safeStorage` on macOS.
- A bridge mode that keeps credentials out of generated MCP client configuration.
- Automatic post-auth installation into detected Claude Desktop, Codex, Cursor, and Windsurf clients, with backups.
- A generated “agent routing” block that maps current MMCP profile labels to their exact MCP server IDs without exposing credentials.
- Read-only discovery of configured MCP servers in Claude Desktop, Claude Code, Codex, Cursor, Windsurf, VS Code, and Zed.
- Metadata-only import for existing remote servers, with managed profiles recognized automatically.
- Timestamped backups before existing host configuration is changed.
- Redacted connection diagnostics.

## Run it

Requirements: macOS, Node.js 20 or newer, and npm.

```bash
npm install
npm run dev
```

Run checks:

```bash
npm test
npm run build
```

Create an unpacked Mac application:

```bash
npm run package:mac
```

Create a DMG:

```bash
npm run dist:mac
```

Unsigned development builds may show the normal macOS security warning. Public distribution requires an Apple Developer signing identity and notarization configuration.

## How the bridge works

OAuth profiles are installed with a lightweight Node command like:

```json
{
  "mcpServers": {
    "supabase_work_ab12": {
      "command": "/opt/homebrew/bin/node",
      "args": [
        "/Users/you/Library/Application Support/MMCP/bridge-runtime/bridge-runner.cjs",
        "--data-dir",
        "/Users/you/Library/Application Support/MMCP",
        "--mcp-profile",
        "ab12…"
      ]
    }
  }
}
```

OAuth profiles use a small Node.js launcher outside the MMCP application bundle. It reads only the selected profile's endpoint and starts an isolated `mcp-remote` process, so a host starts one lightweight bridge instead of a full Electron app for each connection. Profiles with encrypted static credentials use MMCP's Electron bridge so those values can be decrypted through macOS Keychain. OAuth state lives in a directory unique to each profile.

Static credentials are supplied to the bridge through the child process environment and referenced symbolically by the MCP proxy argument. They are not written into host configuration.

On macOS, closing the MMCP window hides it instead of quitting it; click its Dock icon or relaunch MMCP to show the window again. Electron bridges run without Dock tiles. If OAuth is required or the service returns HTTP 429, the launcher pauses automatic retries instead of repeatedly opening browsers or hammering the service. Use **Connect** in MMCP to explicitly retry. Saved profile metadata and isolated OAuth storage remain on disk when MMCP is quit, although an MCP host can still end its own bridge process when it exits.

After a connection check succeeds, MMCP installs it into every supported AI client it finds locally and tells the user which clients need a restart. The generated agent-routing block should be pasted into a personal `AGENTS.md` or `CLAUDE.md`; it makes the profile selection policy explicit, but the live MCP tool list remains authoritative.

## Current boundaries

- The MVP targets remote Streamable HTTP MCP endpoints.
- Discovery reads known local configuration files. It can identify a provider, endpoint, project scope, and whether credential fields are configured, but it does not copy credential values.
- Third-party clients commonly keep OAuth account identity and tokens in private stores. MMCP therefore cannot safely infer an email address or reuse that authorization; imported metadata must be authenticated as a new isolated profile.
- It uses the pinned `mcp-remote@0.15.2` package, so Node/npm and network access are required on first bridge launch.
- Codex uses its `codex mcp` CLI when available, with a path fallback for the Codex CLI bundled inside the ChatGPT desktop app. MMCP sets `startup_timeout_sec = 120` for its Codex servers because first-time OAuth and package startup can exceed Codex's 10-second default. Codex stores MCP entries in `~/.codex/config.toml`, shared with the Codex CLI and desktop app; restart Codex after connecting or after MMCP refreshes existing entries.
- Higgsfield uses its official OAuth MCP endpoint at `https://mcp.higgsfield.ai/mcp`; no API key is required. MCP generations consume Higgsfield credits.
- PostHog, Neon, and Notion use their official hosted OAuth MCP endpoints with a separate local OAuth directory for each profile.
- Railway uses its official hosted MCP at `https://mcp.railway.com` with profile-isolated browser OAuth. Use Railway's CLI separately for local-repository commands such as deploys, `railway up`, and `railway run`.
- Parlay Org MCP uses `https://app.goparlay.io/api/mcp` with browser OAuth and profile-isolated authorization. This is the organization MCP endpoint, separate from Parlay's partner MCP.
- HubSpot and Slack require a user-created provider OAuth app. MMCP encrypts the client secret locally and gives it only to `mcp-remote` through a mode-`0600` local client-info file when a bridge runs. HubSpot uses the fixed local callback `http://localhost:7260/oauth/callback`; Slack uses `http://localhost:48125/oauth/callback`.
- Gmail uses Google's hosted MCP at `https://gmailmcp.googleapis.com/mcp/v1self`. Create a Google Cloud OAuth client of type **Desktop app** with **Use this client for an AI-powered agent** enabled, and enable the Gmail API and Gmail MCP API in that project. Add one MMCP profile per Google account: enter its email address, optionally name it, and click **Connect** to sign in. For additional accounts, MMCP can copy the encrypted OAuth client credentials from an existing Gmail profile while keeping each profile's OAuth tokens and callback port separate. Reuse works only when the Google Cloud OAuth app allows those accounts; Google's personal-mode setup is limited to its owner, while multiple users require the custom setup. The preset uses Google's limited `/mcp/v1self` endpoint because the current `mcp-remote` bridge does not handle form elicitation. Some calls on that endpoint can still require approval and fail in clients without form elicitation; the full `/mcp/v1` toolset is not exposed by this preset. See [Google's setup guide](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server) and [approval guidance](https://developers.google.com/workspace/guides/mcp-elicitation).
- Shopify is included as guided UCP integration rather than a standard profile. Shopify’s current catalog/cart/checkout MCP requires an agent profile and per-tool capability metadata, which MMCP does not yet inject. Use Shopify’s AI Toolkit until MMCP adds native UCP-profile support.
- Framer remains an adapter slot until a compatible MCP endpoint is supplied.
- Vercel only accepts reviewed MCP clients, so its behavior through the bridge must be validated.
- GitHub PAT authentication is the most predictable personal-MVP path. OAuth through the remote GitHub server may require a registered GitHub App or OAuth App.
- Deleting a profile removes its local encrypted credential and OAuth directory, plus matching MMCP entries in Claude Desktop, Codex, Cursor, and Windsurf (with backups). It does not remove manually exported configuration or revoke provider-side grants.

See [docs/ROADMAP.md](docs/ROADMAP.md) for the public-beta work.

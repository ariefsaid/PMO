# Assistant catalog MCP (local)

Start the local Supabase stack using the existing environment runbook, then serve the function with `supabase functions serve mcp-catalog`. Use the function URL printed by the local stack as `<endpoint>` below. Sign in through the PMO CLI and obtain your own session access token; use it as `<access-token>`. A token expires, so replace it when needed. The endpoint uses the signed-in user's permissions.

## Claude Code

Add the HTTP server to your local configuration, replacing both placeholders:

```sh
claude mcp add --transport http pmo-catalog '<endpoint>' --header 'Authorization: Bearer <access-token>'
```

Run `claude mcp list`, then ask the assistant to search the catalog. Remove or update the entry when the token expires.

## Claude Desktop

In Settings → Developer → Edit Config, add a local stdio-to-HTTP bridge to the `mcpServers` object. Install and use a reviewed version of `mcp-remote`:

```json
{
  "mcpServers": {
    "pmo-catalog": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "<endpoint>", "--header", "Authorization: Bearer <access-token>"]
    }
  }
}
```

Restart Desktop and start a new conversation. Desktop custom web connectors connect from the provider's infrastructure and cannot reach a local endpoint; the local bridge runs on your machine. Keep the configuration private and remove the token when finished.

`act` prepares a summary. Confirm only after reviewing it; `confirm_act` uses the proposal reference and is valid for five minutes. Some actions are available through the app.

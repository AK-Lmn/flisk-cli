import type { BackendFrameworkProvider } from "./types.js";
/** The icon's base64 body. Kept as a data URL above so registry scanners recognise it as an image, not a hidden payload. */
export declare const MCP_ICON_512_PNG_BASE64: string;
/**
 * The generated MCP server's src/index.ts: a stateless Streamable HTTP endpoint at /mcp with a sample tool and prompt, a
 * /health route and the icon at /icon-512.png, advertised in serverInfo.icons. It listens only when run as the entry point.
 */
export declare function getMcpIndexTemplate(name: string, _durability?: string, options?: {
    port?: number;
}): string;
/**
 * The generated project's protocol test: it starts the server on a port from the OS and speaks JSON-RPC to /mcp the way a
 * client does (initialize, tools/list, prompts/list, one tools/call), then checks the 405 on GET /mcp and the icon.
 */
export declare function getMcpTestTemplate(name: string): string;
/**
 * A policy example for a generated MCP server: a plain check that runs before a `pay` tool does anything, and refuses an
 * amount above a limit. It is the whole of the idea: decide first, in code you can read and test, then call. Nothing in the
 * scaffold imports it; docs/recipes/mcp-tool-policy.md shows it (a test keeps the two the same) and wires it to a tool.
 */
export declare function getMcpPolicyExampleTemplate(): string;
/**
 * The scaffold for \`--type mcp\`. It is not in BACKEND_FRAMEWORKS: \`mcp\` is a resource type of its own, not a \`--framework\`
 * choice for a backend.
 */
export declare const mcpBackendProvider: BackendFrameworkProvider;

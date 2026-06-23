#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "node:http";
import { recognizeSpeechSchema, handleRecognizeSpeech } from "./tools/recognize.js";
import { synthesizeSpeechSchema, handleSynthesizeSpeech } from "./tools/synthesize.js";
import { listModelsSchema, handleListModels } from "./tools/list-models.js";
import { getTaskStatusSchema, handleGetTaskStatus } from "./tools/get-task-status.js";
import { recognizeFileSchema, handleRecognizeFile } from "./tools/recognize-file.js";

const VERSION = "1.2.0";

// Wrap a string-returning handler into an MCP tool callback, turning thrown errors
// into a readable tool result (isError) instead of an opaque protocol error.
function safeTool<T>(handler: (params: T) => Promise<string>) {
  return async (params: T) => {
    try {
      return { content: [{ type: "text" as const, text: await handler(params) }] };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { isError: true, content: [{ type: "text" as const, text: `Error: ${message}` }] };
    }
  };
}

function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "salutespeech-mcp",
    version: VERSION,
  });

  server.tool(
    "recognize_speech",
    "Speech recognition via SaluteSpeech. Accepts Base64 audio, returns text transcription.",
    recognizeSpeechSchema.shape,
    safeTool(handleRecognizeSpeech),
  );

  server.tool(
    "synthesize_speech",
    "Text-to-speech via SaluteSpeech. Accepts text, returns Base64-encoded audio.",
    synthesizeSpeechSchema.shape,
    safeTool(handleSynthesizeSpeech),
  );

  server.tool(
    "list_models",
    "List available SaluteSpeech models and voices for recognition and synthesis.",
    listModelsSchema.shape,
    safeTool(handleListModels),
  );

  server.tool(
    "get_task_status",
    "Check status of an async SaluteSpeech recognition task by ID.",
    getTaskStatusSchema.shape,
    safeTool(handleGetTaskStatus),
  );

  server.tool(
    "recognize_file",
    "Recognize speech from a local audio file. Auto-detects format from extension.",
    recognizeFileSchema.shape,
    safeTool(handleRecognizeFile),
  );

  return server;
}

async function main() {
  const args = process.argv.slice(2);
  const useHttp = args.includes("--http");
  const port = parseInt(args.find(a => a.startsWith("--port="))?.split("=")[1] || "3000", 10);

  const server = createMcpServer();

  if (useHttp) {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => crypto.randomUUID() });
    const httpServer = createServer(async (req, res) => {
      const url = new URL(req.url || "/", `http://localhost:${port}`);
      if (url.pathname === "/mcp") {
        await transport.handleRequest(req, res);
      } else if (url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok", version: VERSION, tools: 5 }));
      } else {
        res.writeHead(404);
        res.end("Not Found");
      }
    });
    await server.connect(transport);
    httpServer.listen(port, () => {
      console.error(`[salutespeech-mcp] HTTP server on port ${port}. 5 tools. POST /mcp`);
    });
  } else {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error(`[salutespeech-mcp] Server started (stdio). 5 tools. v${VERSION}`);
  }
}

main().catch((error) => {
  console.error("[salutespeech-mcp] Error:", error);
  process.exit(1);
});

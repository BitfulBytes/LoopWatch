// Minimal stdio MCP server with one tool, so MCP calls can be captured without a real service.
for await (const line of console) {
  // biome-ignore lint/suspicious/noExplicitAny: JSON-RPC message
  let m: any;
  try {
    m = JSON.parse(line);
  } catch {
    continue;
  }
  const reply = (result: unknown) =>
    console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }));
  if (m.method === "initialize")
    reply({
      protocolVersion: m.params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "echo", version: "1.0.0" },
    });
  else if (m.method === "tools/list")
    reply({
      tools: [
        {
          name: "echo",
          description: "Echo the text back",
          inputSchema: {
            type: "object",
            properties: { text: { type: "string" } },
            required: ["text"],
          },
        },
      ],
    });
  else if (m.method === "tools/call")
    reply({ content: [{ type: "text", text: `echo: ${m.params.arguments.text}` }] });
  else if (m.id !== undefined) reply({});
}

export {};

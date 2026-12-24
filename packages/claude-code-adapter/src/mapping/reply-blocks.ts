/** Blocks of a reply that request a tool call. The last two run on the model's server, not in Claude Code. */
export const CALL_BLOCKS = ["tool_use", "server_tool_use", "mcp_tool_use"];

/**
 * Blocks of a reply that hold the result of a call that ran on the server. Only `tool_result` and
 * `advisor_tool_result` were seen in transcripts. The others are in the types of Anthropic's API.
 */
export const SERVER_RESULT_BLOCKS = [
  "tool_result",
  "advisor_tool_result",
  "bash_code_execution_tool_result",
  "code_execution_tool_result",
  "mcp_tool_result",
  "text_editor_code_execution_tool_result",
  "tool_search_tool_result",
  "web_fetch_tool_result",
  "web_search_tool_result",
];

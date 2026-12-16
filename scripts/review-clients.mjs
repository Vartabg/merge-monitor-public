import { reviewerModel, geminiReviewer } from "./review-config.mjs";

const antigravitySettings = {
  toolPermission: "request-review",
  allowNonWorkspaceAccess: false,
  useG1Credits: false,
  permissions: {
    deny: [
      "read_file(*)",
      "write_file(*)",
      "command(*)",
      "read_url(*)",
      "execute_url(*)",
      "download_url(*)",
      "mcp(*)",
    ],
  },
};

export function signedInSpec(agent, command, pool) {
  const model = reviewerModel(pool, agent);
  if (agent === "auto-claude")
    return command(".local/bin/claude", [
      "--model",
      model,
      "--safe-mode",
      "--no-session-persistence",
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--tools",
      "",
      "--output-format",
      "json",
      "--max-turns",
      "1",
      "-p",
    ]);
  if (agent === "auto-grok") {
    // The CLI accepts the selector and reports the resolved build in modelUsage.
    const spec = command(".local/bin/grok", [
      "--verbatim",
      "--model",
      "grok-4.7",
      "--tools",
      "",
      "--deny",
      "*",
      "--disable-web-search",
      "--no-subagents",
      "--max-turns",
      "1",
      "--permission-mode",
      "plan",
      "--output-format",
      "json",
      "--prompt-file",
      "brief.txt",
    ]);
    Object.assign(spec.env, {
      GROK_MEMORY: "0",
      GROK_MANAGED_MCPS_ENABLED: "false",
      GROK_MANAGED_MCP_GATEWAY_TOOLS_ENABLED: "false",
      GROK_CLAUDE_HOOKS_ENABLED: "false",
      GROK_CURSOR_HOOKS_ENABLED: "false",
      GROK_CLAUDE_MCPS_ENABLED: "false",
      GROK_CURSOR_MCPS_ENABLED: "false",
    });
    return spec;
  }
  if (geminiReviewer(agent))
    return command(".local/bin/agy", [
      "--model",
      model,
      "--mode",
      "plan",
      "--sandbox",
      "--settings",
      JSON.stringify(antigravitySettings),
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--print-timeout",
      "2m",
    ]);
  throw new Error("Unsupported reviewer.");
}

export function singleReply(agent, output) {
  const value = JSON.parse(output);
  const models = Object.keys(value.modelUsage ?? {});
  if (
    value.error ||
    value.is_error ||
    value.num_turns !== 1 ||
    models.length !== 1 ||
    models[0] !== reviewerModel({}, agent)
  )
    throw new Error("Unexpected review result.");
  if (
    agent === "auto-claude" &&
    value.type === "result" &&
    value.is_error === false &&
    value.stop_reason === "end_turn" &&
    Array.isArray(value.permission_denials) &&
    !value.permission_denials.length
  )
    return value.result;
  if (agent === "auto-grok" && value.stopReason === "end_turn") return value.text;
  throw new Error("Incomplete review.");
}

export function geminiReply(agent, events) {
  const first = events[0];
  const last = events.at(-1);
  const result = last.result;
  if (
    first.event !== "init" ||
    first.init?.model !== reviewerModel({}, agent) ||
    last.event !== "result" ||
    result?.status !== "SUCCESS" ||
    result.num_turns !== 1 ||
    !first.conversation_id ||
    result.conversation_id !== first.conversation_id
  )
    throw new Error("Unexpected review result.");
  // The client can report overall SUCCESS after it has denied a tool call.
  let responded = false;
  for (const event of events.slice(1, -1)) {
    const step = event.step_update;
    if (
      event.event !== "step_update" ||
      !["user_input", "agent_response"].includes(step?.step_type) ||
      !["ACTIVE", "DONE"].includes(step.state) ||
      (event.conversation_id && event.conversation_id !== first.conversation_id)
    )
      throw new Error("Unexpected review action.");
    if (step.step_type === "agent_response" && step.state === "DONE") responded = true;
  }
  if (!responded) throw new Error("Incomplete review.");
  return result.response;
}

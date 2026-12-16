import {
  roundtableCommands,
  roundtableSchemas,
} from "./roundtable-contract.mjs";
const text = (maxLength, minLength = 0) => ({
  type: "string",
  minLength,
  maxLength,
});
const object = (properties, optional = {}) => ({
  type: "object",
  additionalProperties: false,
  properties: { ...properties, ...optional },
  required: Object.keys(properties),
});
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const list = (items, maxItems) => ({ type: "array", items, maxItems });
const id = { type: "string", pattern: "^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$" };
const uuid = {
  type: "string",
  pattern: "^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$",
};
const sequence = { type: "integer", minimum: 0 };
const kind = {
  type: "string",
  enum: ["update", "decision", "question", "blocker", "handoff"],
};
const state = { type: "string", enum: ["working", "blocked", "idle", "done"] };
const severity = { type: "string", enum: ["blocking", "non-blocking"] };
const finding = object({
  claim: text(400, 1),
  evidence: text(1200),
  expected: text(600),
  actual: text(600),
  severity,
  scope: text(400),
  doneCheck: text(600),
});
// "action" needs a decision or work from the recipient; "fyi" reports done work.
const attention = { type: "string", enum: ["action", "fyi"] };
const who = { project: id, agent: id };
const checkin = { ...who, task: text(300, 1), scope: text(800), state };
const post = {
  ...who,
  to: text(80),
  kind,
  text: text(4000, 1),
  replyTo: text(36),
  requestId: uuid,
};
const action = { ...who, messageId: uuid };
export const boardSchemas = {
  BoardRead: object(who),
  BoardCheckIn: object(checkin),
  BoardPost: object(post, { attention, finding }),
  BoardAction: object(action),
  BoardResolveFyi: object(
    {
      ...who,
      messageIds: { ...list(uuid, 1000), minItems: 1 },
      note: text(300, 1),
    },
    // Set only after the owner confirmed old handoffs need no action.
    { includeOldHandoffs: { type: "boolean" } },
  ),
  BoardGoal: object({ ...who, goal: text(1200, 1), revision: sequence }),
  BoardPruneMembers: object(who, { includeStale: { type: "boolean" } }),
  BoardMember: object({
    agent: id,
    task: text(300, 1),
    scope: text(800),
    state,
    checkedInAt: text(40, 1),
    lastReadAt: text(40),
    lastReadSequence: sequence,
  }),
  BoardMessage: object(
    {
      ...post,
      id: uuid,
      sequence,
      at: text(40, 1),
      acknowledgedAt: text(40),
      resolvedAt: text(40),
      resolvedBy: text(80),
    },
    { attention, resolutionNote: text(300), finding, roundtableId: uuid },
  ),
  BoardRoom: object(
    {
      project: id,
      goal: text(1200),
      goalBy: text(80),
      goalAt: text(40),
      revision: sequence,
      members: list(ref("BoardMember"), 100),
      messages: list(ref("BoardMessage"), 1000),
    },
    { roundtables: list(ref("Roundtable"), 1000) },
  ),
  BoardState: object({
    version: { const: 1, type: "integer" },
    rooms: list(ref("BoardRoom"), 100),
  }),
  Board: object({
    room: ref("BoardRoom"),
    asOf: text(40, 1),
    unreadIds: list(uuid, 1000),
    pendingIds: list(uuid, 1000),
    staleAfterHours: { type: "number", exclusiveMinimum: 0 },
    staleAgents: list(id, 100),
  }, {
    automaticReviewers: list(id, 99),
    automaticModels: list(object({ agent: id, model: text(100, 1) }),99),
    interactiveAliases: list(id, 100),
  }),
  ...roundtableSchemas({ object, text, id, uuid, list, ref }),
};
const response = (name) => ({
  description: name,
  content: { "application/json": { schema: ref(name) } },
});
const operation = (input) => ({
  ...(input
    ? {
        security: [{ sessionToken: [] }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: ref(input) } },
        },
      }
    : {}),
  responses: {
    200: response("Board"),
    400: response("Error"),
    403: response("Error"),
    404: response("Error"),
    405: response("Error"),
    409: response("Error"),
    413: response("Error"),
    415: response("Error"),
    500: response("Error"),
  },
});
export const boardPaths = {
  "/api/board": {
    get: {
      ...operation(),
      parameters: [
        { name: "project", in: "query", required: true, schema: id },
      ],
    },
  },
  ...Object.fromEntries(
    Object.entries({
      read: "BoardRead",
      "check-in": "BoardCheckIn",
      post: "BoardPost",
      ack: "BoardAction",
      resolve: "BoardAction",
      "resolve-fyi": "BoardResolveFyi",
      goal: "BoardGoal",
      "prune-members": "BoardPruneMembers",
      ...roundtableCommands,
    }).map(([path, schema]) => [
      `/api/board/${path}`,
      { post: operation(schema) },
    ]),
  ),
};
